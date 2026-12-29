"""Shared upload slots and validated checkpoints for the converter processes."""
import hashlib
import json
import os
import sqlite3
import sys
import time
import urllib.error
import urllib.request
from contextlib import closing
from email.utils import parsedate_to_datetime
from pathlib import Path
from urllib.parse import urlsplit


class Throttled(Exception):
    pass


def retry_seconds(value):
    try:
        seconds = int(value)
    except (TypeError, ValueError):
        try:
            seconds = int(parsedate_to_datetime(value).timestamp() - time.time()) + 1
        except (TypeError, ValueError, OverflowError):
            seconds = 60
    return max(1, seconds)


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def available(base, url):
    # Never follow a cached URL to a different host, or send credentials on HEAD.
    target = urlsplit(url)
    if target.netloc != urlsplit(base).netloc or target.scheme != urlsplit(base).scheme:
        return False
    try:
        with urllib.request.build_opener(NoRedirect).open(
            urllib.request.Request(url, method="HEAD"), timeout=8
        ) as response:
            return response.headers.get_content_type().startswith("image/")
    except urllib.error.HTTPError as exc:
        if exc.code in (404, 410):
            return False
        if exc.code == 429:
            raise Throttled(retry_seconds(exc.headers.get("Retry-After"))) from exc
        raise


def report(done, total, reused, wait=0):
    print("UPLOAD " + json.dumps(dict(done=done, total=total, reused=reused, wait=wait)),
          file=sys.stderr, flush=True)


def transfer(client, parts, assets, filename, error):
    urls = {}
    known = {}
    reused = 0
    total = len(parts)
    report(0, total, 0)
    for index, part in enumerate(parts, 1):
        asset = assets.get(part)
        if asset is None:
            raise error("IMAGE_RELATIONSHIP_INVALID", f"图片资源不存在：{part}")
        digest = hashlib.sha256(asset.data).hexdigest()
        if digest in known:
            url, hit = known[digest], True
        else:
            name = filename(index, Path(asset.source_name).suffix.lower() or ".bin")
            if hasattr(type(client), "queued_upload"):
                def notify(seconds):
                    report(index - 1, total, reused, seconds)
                try:
                    url, hit = client.queued_upload(asset, name, digest, notify)
                except error as exc:
                    raise error(exc.code, f"第 {index}/{total} 张图片上传失败。{exc}" + (" 重新提交时会复用仍有效的图片。" if index > 1 else "")) from exc
                except (OSError, sqlite3.Error, Throttled) as exc:
                    reason = "图床持续限流，已自动重试 5 次。" if isinstance(exc, Throttled) else "暂时无法核验图片，请检查图床服务。"
                    raise error("IMAGE_UPLOAD_FAILED", f"第 {index}/{total} 张图片处理暂停。{reason} 请稍后重新提交，仍有效的图片会自动复用。") from exc
            else:
                url, hit = client.upload(asset, name), False
            known[digest] = url
        urls[part] = url
        reused += int(hit)
        report(index, total, reused)
    return urls


def queued_upload(client, asset, name, digest, notify):
    root = Path(os.environ.get("LSKY_CACHE_ROOT") or os.environ.get("CONVERSION_TASK_ROOT", "var/tasks"))
    root.mkdir(parents=True, exist_ok=True)
    scope = hashlib.sha256((client.base_url + "\n" + client.token).encode()).hexdigest()
    interval = 60 / max(1, int(os.environ.get("LSKY_UPLOADS_PER_MINUTE", "18")))
    with closing(sqlite3.connect(root / "uploads.sqlite", timeout=90, isolation_level=None)) as db:
        db.execute("CREATE TABLE IF NOT EXISTS cache (scope TEXT, digest TEXT, url TEXT, PRIMARY KEY(scope,digest))")
        db.execute("CREATE TABLE IF NOT EXISTS slots (scope TEXT PRIMARY KEY, ready REAL)")
        attempts = 0
        while True:
            # One writer across all Python processes. SIGKILL releases the lock.
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT url FROM cache WHERE scope=? AND digest=?", (scope, digest)).fetchone()
            slot = db.execute("SELECT ready FROM slots WHERE scope=?", (scope,)).fetchone()
            delay = max(0, slot[0] - time.time()) if slot else 0
            try:
                if row and available(client.base_url, row[0]):
                    db.commit()
                    return row[0], True
                if row:
                    db.execute("DELETE FROM cache WHERE scope=? AND digest=?", (scope, digest))
                if not delay:
                    try:
                        url = client.upload(asset, name)
                    finally:
                        db.execute("INSERT OR REPLACE INTO slots VALUES (?,?)", (scope, time.time()+interval))
                    db.execute("INSERT OR REPLACE INTO cache VALUES (?,?,?)", (scope, digest, url))
                    db.commit()
                    return url, False
            except Throttled as exc:
                attempts += 1
                delay = max(delay, int(exc.args[0]), min(60, 2 ** attempts))
                db.execute("INSERT OR REPLACE INTO slots VALUES (?,?)", (scope, time.time()+delay))
                if attempts >= 6:
                    raise Throttled("图床持续限流，请稍后重试") from exc
            finally:
                db.commit()
            until = time.monotonic() + delay
            while (left := until - time.monotonic()) > 0:
                notify(int(left)+1)
                time.sleep(min(left, 1))
