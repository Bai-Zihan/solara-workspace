import os
from pathlib import Path
import re
import socket
import stat
import sys
import threading


def main(options):
    path = options.get("socket", "")
    if not isinstance(path, str) or not re.fullmatch(r"/tmp/solara-display-[A-Za-z0-9_-]+/display\.sock", path):
        raise ValueError("Invalid private display socket")
    parent = Path(path).parent.lstat()
    target = Path(path).lstat()
    if not stat.S_ISDIR(parent.st_mode) or parent.st_uid != os.getuid() or parent.st_mode & 0o077 or not stat.S_ISSOCK(target.st_mode) or target.st_uid != os.getuid():
        raise ValueError("Untrusted private display socket")
    with socket.socket(socket.AF_UNIX) as connection:
        connection.connect(path)

        def forward_input():
            try:
                while True:
                    data = sys.stdin.buffer.read1(65536)
                    if not data:
                        break
                    connection.sendall(data)
            except OSError:
                pass
            finally:
                try:
                    connection.shutdown(socket.SHUT_RDWR)
                except OSError:
                    pass

        threading.Thread(target=forward_input, daemon=True).start()
        try:
            while True:
                data = connection.recv(65536)
                if not data:
                    break
                sys.stdout.buffer.write(data)
                sys.stdout.buffer.flush()
        except (OSError, BrokenPipeError):
            pass


if __name__ == "__main__":
    main(SOLARA_BOOTSTRAP.get("options", {}))
