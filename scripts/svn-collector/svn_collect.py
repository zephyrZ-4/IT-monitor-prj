#!/usr/bin/env python3
"""Read-only SVN inventory. Python 3.6+, standard library only."""
import argparse
import configparser
import hashlib
import hmac
import json
import sys
import time
import urllib.request
from pathlib import Path
from urllib.error import HTTPError
from urllib.parse import urlsplit


class ConfigError(Exception):
    pass


def regular_file(folder, filename):
    # Never follow links or retrieve shared/external files from a repository config.
    path = folder / filename
    if (not filename or filename in ('.', '..') or '/' in filename or '\\' in filename
            or path.is_symlink() or not path.is_file()):
        raise ConfigError()
    return path


def read_ini(path):
    parser = configparser.ConfigParser(interpolation=None, delimiters=('=',),
                                       empty_lines_in_values=False, default_section='__defaults__')
    parser.optionxform = str
    with path.open(encoding='utf-8-sig') as stream:
        parser.read_file(stream)
    if parser.defaults():
        raise ConfigError()
    return parser


def usernames(path):
    # Keep only names from [users]. Never serialize file contents or parser exceptions.
    active = False
    found = False
    result = []
    with path.open('rb') as stream:
        for index, line in enumerate(stream):
            if index == 0 and line.startswith(b'\xef\xbb\xbf'):
                line = line[3:]
            line = line.strip()
            if not line or line.startswith((b'#', b';')):
                continue
            if line.startswith(b'[') and line.endswith(b']'):
                active = line == b'[users]'
                found = found or active
            elif active:
                key, sep, _ = line.partition(b'=')
                if not sep or not key.strip():
                    raise ConfigError()
                result.append(key.strip().decode('utf-8'))
    if not found:
        raise ConfigError()
    return result


def read_repo(directory):
    folder = directory / 'conf'
    if directory.is_symlink() or folder.is_symlink():
        raise ConfigError()
    ini = read_ini(regular_file(folder, 'svnserve.conf'))
    general = ini['general']
    if ini.getboolean('sasl', 'use-sasl', fallback=False) or general.get('groups-db'):
        raise ConfigError()
    pwd = general['password-db']
    authz = general.get('authz-db', '')
    if not pwd or pwd == authz:
        raise ConfigError()
    result = dict(name=directory.name, users=usernames(regular_file(folder, pwd)),
                  anon=general.get('anon-access', 'read'), auth=general.get('auth-access', 'write'),
                  restricted=bool(authz), groups=[], aliases=[], paths=[])
    if not authz:
        return result
    rules = read_ini(regular_file(folder, authz))
    for section in rules.sections():
        values = list(rules[section].items())
        if section == 'groups':
            result['groups'] = [[key, [v.strip() for v in value.split(',') if v.strip()]]
                                for key, value in values]
        elif section == 'aliases':
            result['aliases'] = values
        elif section.startswith('/') or ':/' in section:
            if any(value not in ('', 'r', 'rw', 'wr') for key, value in values):
                raise ConfigError()
            result['paths'].append([section, values])
        else:
            raise ConfigError()
    return result


def collect(root):
    repos = []
    for directory in sorted(Path(root).iterdir()):
        if not directory.is_dir() and not directory.is_symlink():
            continue
        try:
            repos.append(read_repo(directory))
        except (OSError, UnicodeError, KeyError, ValueError, configparser.Error, ConfigError):
            repos.append(dict(name=directory.name, error='config'))
    if not repos:
        raise ConfigError()
    return repos


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def send(config, repos):
    url = config['endpoint']
    endpoint = urlsplit(url)
    secret = config['secret']
    if (endpoint.scheme not in ('http', 'https') or not endpoint.hostname or endpoint.username
            or len(secret) != 64 or len(bytes.fromhex(secret)) != 32):
        raise ConfigError()
    payload = json.dumps(dict(version=1, repositories=repos), ensure_ascii=False,
                         separators=(',', ':')).encode('utf-8')
    timestamp = str(int(time.time() * 1000))
    signature = hmac.new(secret.encode('ascii'), timestamp.encode('ascii') + b'.' + payload,
                         hashlib.sha256).hexdigest()
    request = urllib.request.Request(url, data=payload, headers={
        'Content-Type': 'application/json', 'X-SVN-Time': timestamp, 'X-SVN-Signature': signature})
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    with opener.open(request, timeout=60) as response:
        result = json.load(response)
        print('SVN: accepted={}, failed={}, errors={}'.format(
            result['accepted'], result['failed'], json.dumps(result.get('errors', []))))
        return 1 if result['failed'] else 0


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument('--config', default=str(Path(__file__).resolve().with_name('config.json')))
    cli.add_argument('--check', action='store_true', help='read locally without sending')
    args = cli.parse_args()
    try:
        with open(args.config, encoding='utf-8-sig') as stream:
            config = json.load(stream)
        repos = collect(config['root'])
        failed = [r['name'] for r in repos if 'error' in r]
        print(time.strftime('%Y-%m-%d %H:%M:%S'), 'repositories:', len(repos),
              'unreadable:', json.dumps(failed))
        if args.check:
            return 1 if failed else 0
        return send(config, repos)
    except HTTPError as error:
        hint = {401: 'check secret and server clocks', 409: 'duplicate or older report',
                400: 'invalid inventory', 500: 'check platform database and settings key'}
        print('SVN push failed: HTTP {} {}'.format(error.code, hint.get(error.code, 'check endpoint')),
              file=sys.stderr)
    except Exception as error:
        print('SVN collection failed: ' + type(error).__name__, file=sys.stderr)
    return 2


if __name__ == '__main__':
    sys.exit(main())
