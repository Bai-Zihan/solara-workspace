import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import signal
import socket
import socketserver
import subprocess
import sys
import threading
import uuid
import base64

boot = SOLARA_BOOTSTRAP
options = boot.get("options", {})
provider = options.get("provider", "account")
if provider not in ("account", "openai", "deepseek"):
    raise ValueError("Unsupported AI provider")
state = Path(options.get("stateDirectory") or Path.home() / ".local/state/solara/codex")
profile = state / provider


def owned_directory(path):
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    if path.is_symlink() or path.stat().st_uid != os.getuid():
        raise ValueError("Unsafe Codex state directory")
    path.chmod(0o700)


def workspace(value):
    home = Path(options.get("testHome") or Path.home()).resolve()
    path = home if not value or value == "~" else home / value[2:] if value.startswith("~/") else Path(value)
    if not path.is_absolute():
        raise ValueError("Choose an absolute Linux project path or ~/project")
    path = path.resolve(strict=True)
    source = Path(options["solaraPath"]).resolve() if options.get("solaraPath") else None
    if not path.is_dir() or not (path == home or home in path.parents or source and (path == source or source in path.parents)):
        raise ValueError("Choose a project inside your Linux home or the Solara source folder")
    return path


def prepare():
    manifest = options["manifest"]
    source = Path(options["bundle"])
    version = manifest["version"]
    if not re.fullmatch(r"[0-9A-Za-z.+-]{1,70}", version):
        raise ValueError("Invalid bundled Codex version")
    target = state / "runtime" / version
    owned_directory(target)
    def digest(filename):
        checksum = hashlib.sha256()
        with filename.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                checksum.update(chunk)
        return checksum.hexdigest()
    for entry in manifest["files"]:
        relative = Path(entry["path"])
        if relative.is_absolute() or ".." in relative.parts:
            raise ValueError("Unsafe bundled Codex path")
        original = source / relative
        destination = target / relative
        owned_directory(destination.parent)
        if destination.is_file() and not destination.is_symlink() and digest(destination) == entry["sha256"]:
            continue
        if original.is_symlink() or not original.is_file() or digest(original) != entry["sha256"]:
            raise ValueError("Bundled Codex checksum mismatch; rebuild the desktop package")
        temporary = destination.parent / (".codex-" + uuid.uuid4().hex)
        try:
            with temporary.open("xb") as stream, original.open("rb") as input_file:
                shutil.copyfileobj(input_file, stream)
            temporary.chmod(0o700)
            os.replace(temporary, destination)
        finally:
            temporary.unlink(missing_ok=True)
    binary = target / "bin/codex"
    owned_directory(profile)
    model = options.get("model") or ("deepseek-flash" if provider == "deepseek" else "")
    if model and not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,150}", model):
        raise ValueError("Invalid model name")
    config = ['approval_policy = "on-request"', 'sandbox_mode = "read-only"', 'web_search = "disabled"',
              '[analytics]', 'enabled = false', '[features]', 'multi_agent = false',
              '[shell_environment_policy]', 'exclude = ["SOLARA_MODEL_API_KEY", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy"]']
    if provider != "account":
        endpoint = "https://api.deepseek.com" if provider == "deepseek" else "https://api.openai.com/v1"
        config = ['model_provider = "solara_api"', *(('model = ' + json.dumps(model),) if model else ()), *config,
                  '[model_providers.solara_api]', 'name = ' + json.dumps(provider), 'base_url = ' + json.dumps(endpoint),
                  'wire_api = "responses"', 'env_key = "SOLARA_MODEL_API_KEY"', 'requires_openai_auth = false']
    configuration = profile / "config.toml"
    if configuration.is_symlink():
        raise ValueError("Unsafe Codex configuration path")
    configuration.write_text("\n".join(config) + "\n")
    configuration.chmod(0o600)
    return str(binary)


def emit(value):
    with output_lock:
        print(json.dumps(value, ensure_ascii=True), flush=True)


if boot["action"] == "prepare":
    try:
        print(json.dumps({"ok": True, "result": {"binary": prepare()}}), flush=True)
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)}), flush=True)
elif boot["action"] == "workspace":
    try:
        print(json.dumps({"ok": True, "result": {"path": str(workspace(options.get("path"))), "home": str(Path(options.get("testHome") or Path.home())), "solaraPath": options["solaraPath"]}}), flush=True)
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)}), flush=True)
elif boot["action"] == "launch":
    try:
        binary = prepare()
    except Exception as error:
        print(json.dumps({"kind": "fatal", "error": str(error)}), flush=True)
        sys.exit(1)
    output_lock = threading.Lock()
    connections = {}
    connections_lock = threading.Lock()

    class Proxy(socketserver.BaseRequestHandler):
        def handle(self):
            identifier = uuid.uuid4().hex
            self.request.settimeout(300)
            try:
                header = b""
                while b"\r\n\r\n" not in header and len(header) < 16384:
                    chunk = self.request.recv(4096)
                    if not chunk:
                        return
                    header += chunk
                first = header.split(b"\r\n", 1)[0].decode("ascii", "strict")
                match = re.fullmatch(r"CONNECT ([A-Za-z0-9.-]+):443 HTTP/1\.[01]", first)
                host = match.group(1).lower() if match else ""
                if not any(host == domain or host.endswith("." + domain) for domain in ("openai.com", "chatgpt.com", "deepseek.com")):
                    self.request.sendall(b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n")
                    return
                with connections_lock:
                    connections[identifier] = self.request
                emit({"kind": "proxy-open", "id": identifier, "host": host, "data": base64.b64encode(header).decode()})
                while True:
                    data = self.request.recv(32768)
                    if not data:
                        break
                    emit({"kind": "proxy-data", "id": identifier, "data": base64.b64encode(data).decode()})
            except (OSError, UnicodeError):
                pass
            finally:
                with connections_lock:
                    connections.pop(identifier, None)
                emit({"kind": "proxy-close", "id": identifier})

    class ProxyServer(socketserver.ThreadingTCPServer):
        daemon_threads = True
        allow_reuse_address = True

    proxy = ProxyServer(("127.0.0.1", 0), Proxy)
    threading.Thread(target=proxy.serve_forever, daemon=True).start()
    environment = {**os.environ, "CODEX_HOME": str(profile), "PATH": str(Path(binary).parent.parent / "codex-path") + ":" + os.environ.get("PATH", ""), "HTTP_PROXY": "http://127.0.0.1:" + str(proxy.server_address[1]),
                   "HTTPS_PROXY": "http://127.0.0.1:" + str(proxy.server_address[1]), "NO_PROXY": "127.0.0.1,localhost"}
    environment.pop("OPENAI_API_KEY", None)
    environment.pop("CODEX_API_KEY", None)
    if provider != "account":
        environment["SOLARA_MODEL_API_KEY"] = options.get("apiKey", "")
    child = subprocess.Popen([binary, "app-server", "--listen", "stdio://"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                             cwd=str(Path.home()), env=environment, start_new_session=True)

    def output():
        for line in child.stdout:
            try:
                emit({"kind": "rpc", "message": json.loads(line)})
            except (ValueError, UnicodeError):
                pass
        emit({"kind": "exit", "code": child.wait()})

    def discard_errors():
        for _line in child.stderr:
            pass

    threading.Thread(target=output, daemon=True).start()
    threading.Thread(target=discard_errors, daemon=True).start()
    try:
        for line in sys.stdin.buffer:
            value = json.loads(line)
            kind = value.get("kind")
            if kind == "rpc":
                child.stdin.write((json.dumps(value["message"]) + "\n").encode())
                child.stdin.flush()
            elif kind in ("proxy-data", "proxy-close"):
                with connections_lock:
                    connection = connections.get(value.get("id"))
                if connection:
                    try:
                        if kind == "proxy-data":
                            connection.sendall(base64.b64decode(value["data"]))
                        else:
                            connection.shutdown(socket.SHUT_RDWR)
                    except OSError:
                        pass
            elif kind == "shutdown":
                break
    finally:
        proxy.shutdown()
        try:
            child.stdin.close()
            child.wait(timeout=4)
        except (OSError, subprocess.TimeoutExpired):
            os.killpg(child.pid, signal.SIGTERM)
else:
    raise ValueError("Unsupported Codex helper action")
