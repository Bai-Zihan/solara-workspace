#!/usr/bin/python3
import json
import os
from pathlib import Path
import re
import socket
import sys
from urllib.parse import urlsplit


def main():
    if len(sys.argv) != 2:
        raise ValueError()
    value = sys.argv[1]
    url = urlsplit(value)
    if url.scheme in ("http", "https", "vscode"):
        if len(value) > 8192 or re.search(r"[\x00-\x20]", value) or not url.hostname or url.username or url.password:
            raise ValueError()
        path = os.environ.get("SOLARA_BROWSER_SOCKET", "")
        if not re.fullmatch(r"/tmp/solara-display-[\w-]+/browser\.sock", path):
            raise ValueError()
        with socket.socket(socket.AF_UNIX) as connection:
            connection.settimeout(5)
            connection.connect(path)
            connection.sendall((json.dumps({"url": value}) + "\n").encode())
        return
    if (not url.scheme and Path(value).is_absolute()) or url.scheme == "file":
        if os.environ.get("SOLARA_ORIGINAL_BROWSER"):
            os.environ["BROWSER"] = os.environ["SOLARA_ORIGINAL_BROWSER"]
        else:
            os.environ.pop("BROWSER", None)
        private_bin = str(Path(__file__).parent)
        os.environ["PATH"] = os.pathsep.join(part for part in os.environ.get("PATH", "").split(os.pathsep) if part != private_bin)
        os.execv("/usr/bin/xdg-open", ["xdg-open", value])
    raise ValueError()


if __name__ == "__main__":
    try:
        main()
    except Exception:
        sys.exit(1)
