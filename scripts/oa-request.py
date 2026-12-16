import json
import sys

import requests
from requests.cookies import create_cookie


def request(data):
    session = requests.Session()
    session.trust_env = False
    for cookie in data["cookies"]:
        session.cookies.set_cookie(create_cookie(**cookie))

    try:
        with session.request(data["method"], data["url"], params=data["query"], data=data.get("form"),
                             timeout=data["timeout"], allow_redirects=False) as response:
            payload = None
            if response.ok and response.status_code < 300:
                try:
                    payload = response.json()
                except ValueError:
                    pass
            fields = ("name", "value", "domain", "path", "secure", "expires")
            return {"status": response.status_code, "payload": payload,
                    "cookies": [{name: getattr(cookie, name) for name in fields} for cookie in session.cookies]}
    except requests.RequestException:
        return {"connectionError": True}
    finally:
        session.close()


if __name__ == "__main__":
    data = json.loads(sys.stdin.buffer.read())
    sys.stdout.write(json.dumps(request(data)))
