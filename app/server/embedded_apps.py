import fcntl
import configparser
import json
import os
import re
import secrets
import selectors
import signal
import socket
import stat
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from urllib.parse import urlsplit


def emit(value):
    print(json.dumps(value), flush=True)


def resolve_path(value):
    if not isinstance(value, str) or not value or len(value) > 4096 or any(ord(char) < 32 for char in value):
        raise ValueError("Choose a valid Linux file or folder.")
    path = Path(value).expanduser().resolve(strict=True)
    if not path.is_file() and not path.is_dir():
        raise ValueError("Choose a regular Linux file or folder.")
    return path


class Session:
    def __init__(self, options):
        self.identifier = options.get("id")
        if self.identifier not in ("firefox", "vscode") or os.geteuid() == 0:
            raise ValueError("Linux graphical applications must run as the regular user.")
        self.target = resolve_path(options.get("path", "~")) if self.identifier == "vscode" else None
        self.profile_home = resolve_path(options["profileHome"]) if options.get("profileHome") else None
        if self.profile_home is not None and not self.profile_home.is_dir():
            raise ValueError("Choose a valid Linux file or folder.")
        self.proxy_port = options.get("proxyPort")
        if self.proxy_port is not None and (type(self.proxy_port) is not int or not 1 <= self.proxy_port <= 65535):
            raise ValueError("Invalid local application proxy.")
        self.keyring_password = options.pop("keyringPassword", None)
        if self.keyring_password is not None and (self.identifier != "vscode" or not isinstance(self.keyring_password, str) or not re.fullmatch(r"[a-f0-9]{64}", self.keyring_password)):
            raise ValueError("Invalid private application credential storage.")
        self.browser_source = options.get("browserSource", "")
        self.temporary = tempfile.TemporaryDirectory(prefix="solara-display-")
        self.directory = Path(self.temporary.name)
        self.processes = []
        self.lock = None
        self.profile_lock = None
        self.browser = None
        self.mime_path = None
        self.mime_identity = None
        self.log = (self.directory / "application.log").open("ab", buffering=0)
        self.env = dict(os.environ)
        for key in ("WAYLAND_DISPLAY", "WAYLAND_SOCKET"):
            self.env.pop(key, None)
        self.env.update({"GDK_BACKEND": "x11", "QT_QPA_PLATFORM": "xcb", "MOZ_ENABLE_WAYLAND": "0"})
        if self.proxy_port:
            proxy = "http://127.0.0.1:" + str(self.proxy_port)
            for key in ("http_proxy", "https_proxy", "HTTP_PROXY", "HTTPS_PROXY", "all_proxy", "ALL_PROXY"):
                self.env[key] = proxy
            self.env["no_proxy"] = self.env["NO_PROXY"] = "localhost,127.0.0.1,::1"

    def spawn(self, args):
        self.processes = [process for process in self.processes if process.poll() is None]
        if len(self.processes) >= 64:
            raise ValueError("Too many application windows are opening. Retry shortly.")
        process = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=self.log, stderr=self.log, env=self.env, start_new_session=True)
        self.processes.append(process)
        return process

    def setup_links(self):
        self.browser = socket.socket(socket.AF_UNIX)
        self.browser.bind(str(self.directory / "browser.sock"))
        self.browser.listen(8)
        self.browser.setblocking(False)
        wrapper = self.directory / "bin" / "xdg-open"
        wrapper.parent.mkdir(mode=0o700)
        wrapper.write_text(self.browser_source.replace("\r\n", "\n"))
        wrapper.chmod(0o700)
        self.env["SOLARA_BROWSER_SOCKET"] = str(self.directory / "browser.sock")
        self.env["SOLARA_ORIGINAL_BROWSER"] = self.env.get("BROWSER", "")
        self.env["BROWSER"] = str(wrapper)
        self.env["PATH"] = str(wrapper.parent) + os.pathsep + self.env.get("PATH", "/usr/bin:/bin")
        desktop = "solara" + secrets.token_hex(8)
        application = desktop + ".desktop"
        share = self.directory / "share"
        applications = share / "applications"
        applications.mkdir(parents=True)
        association = configparser.ConfigParser(interpolation=None)
        association.optionxform = str
        schemes = ["x-scheme-handler/" + name for name in ("http", "https", "vscode")]
        association["Desktop Entry"] = {"Type": "Application", "Name": "Solara application links", "Exec": str(wrapper) + " %u", "NoDisplay": "true", "Terminal": "false", "MimeType": ";".join(schemes) + ";"}
        with (applications / application).open("w") as stream:
            association.write(stream, space_around_delimiters=False)
        config_home = self.profile_home / "config" if self.profile_home else Path(self.env.get("XDG_CONFIG_HOME") or Path.home() / ".config")
        config_home.mkdir(parents=True, exist_ok=True)
        if self.profile_home:
            self.env["XDG_CONFIG_HOME"] = str(config_home)
        self.mime_path = config_home / (desktop + "-mimeapps.list")
        defaults = configparser.ConfigParser(interpolation=None)
        defaults.optionxform = str
        defaults["Default Applications"] = {scheme: application + ";" for scheme in schemes}
        descriptor = os.open(str(self.mime_path), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(descriptor, "w") as stream:
            defaults.write(stream, space_around_delimiters=False)
        info = self.mime_path.stat()
        self.mime_identity = (info.st_dev, info.st_ino)
        current_desktop = self.env.get("XDG_CURRENT_DESKTOP", "")
        self.env["XDG_CURRENT_DESKTOP"] = desktop + (":" + current_desktop if current_desktop else "")
        self.env["XDG_DATA_DIRS"] = str(share) + os.pathsep + self.env.get("XDG_DATA_DIRS", "/usr/local/share:/usr/share")

    def start(self):
        self.profile = (self.profile_home or Path.home() / ".local/share/solara-workspace/applications") / self.identifier
        self.profile.mkdir(mode=0o700, parents=True, exist_ok=True)
        if self.identifier == "vscode":
            self.profile_lock = os.open(str(self.profile / ".solara-session.lock"), os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
            try:
                fcntl.flock(self.profile_lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                raise ValueError("This Linux editor profile is already in use by another Solara session.")
        for number in range(100, 1000):
            # These per-user locks serialize Solara sessions, not other X servers.
            lock_path = Path(tempfile.gettempdir()) / ("solara-display-" + str(os.getuid()) + "-" + str(number) + ".lock")
            descriptor = os.open(str(lock_path), os.O_CREAT | os.O_RDWR | os.O_NOFOLLOW, 0o600)
            try:
                fcntl.flock(descriptor, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                os.close(descriptor)
                continue
            if Path("/tmp/.X11-unix/X" + str(number)).exists() or Path("/tmp/.X" + str(number) + "-lock").exists():
                os.close(descriptor)
                continue
            self.lock = descriptor
            self.env["DISPLAY"] = ":" + str(number)
            break
        if self.lock is None:
            raise ValueError("No private Linux display is available.")
        authority = self.directory / "Xauthority"
        authority.touch(mode=0o600)
        subprocess.run(["xauth", "-f", str(authority), "add", self.env["DISPLAY"], "MIT-MAGIC-COOKIE-1", secrets.token_hex(16)], check=True, stdout=self.log, stderr=self.log)
        self.env["XAUTHORITY"] = str(authority)
        password = secrets.token_hex(4)
        password_file = self.directory / "vnc-passwd"
        password_file.write_bytes(subprocess.run(["tigervncpasswd", "-f"], input=(password + "\n").encode(), capture_output=True, check=True).stdout)
        password_file.chmod(0o600)
        self.socket = str(self.directory / "display.sock")
        self.server = self.spawn(["Xtigervnc", self.env["DISPLAY"], "-geometry", "1280x800", "-depth", "24",
                                  "-auth", str(authority), "-nolisten", "tcp", "-rfbport", "-1", "-rfbunixpath", self.socket,
                                  "-rfbunixmode", "0600", "-SecurityTypes", "VncAuth", "-PasswordFile", str(password_file),
                                  "-AlwaysShared", "-FrameRate", "30", "-MaxCutText", "1048576", "-desktop", "Solara " + self.identifier])
        deadline = time.monotonic() + 15
        while not Path(self.socket).exists():
            if self.server.poll() is not None or time.monotonic() > deadline:
                raise ValueError("The private Linux application display could not start.")
            time.sleep(0.05)
        self.setup_links()
        bus_env = dict(self.env)
        if self.identifier == "vscode":
            # Auto-activated credential services must not open the user's global keyrings.
            bus_env["XDG_DATA_HOME"] = str(self.profile / "credential-data")
        self.bus = subprocess.Popen(["dbus-daemon", "--session", "--nofork", "--print-address=1"], stdin=subprocess.DEVNULL,
                                    stdout=subprocess.PIPE, stderr=self.log, env=bus_env, start_new_session=True)
        self.processes.append(self.bus)
        address = self.bus.stdout.readline().decode().strip()
        if not address.startswith("unix:"):
            raise ValueError("The private Linux application display could not start.")
        self.env["DBUS_SESSION_BUS_ADDRESS"] = address
        keyring = self.keyring_password is not None
        if keyring:
            self.start_keyring()
        config = self.directory / "openbox.xml"
        config.write_text('<openbox_config xmlns="http://openbox.org/3.4/rc"><focus><focusNew>yes</focusNew></focus><applications><application type="normal"><decor>no</decor><maximized>yes</maximized></application></applications></openbox_config>')
        self.manager = self.spawn(["openbox", "--config-file", str(config)])
        deadline = time.monotonic() + 5
        while subprocess.run(["wmctrl", "-m"], env=self.env, capture_output=True).returncode:
            if self.manager.poll() is not None or time.monotonic() > deadline:
                raise ValueError("The private Linux window manager could not start.")
            time.sleep(0.05)
        self.application = self.spawn(self.app_args(self.target))
        time.sleep(0.5)
        if self.application.poll() not in (None, 0):
            raise ValueError("The application could not start inside Solara.")
        return {"socket": self.socket, "password": password, "keyring": keyring, "path": str(self.target) if self.target else None,
                "directory": self.target.is_dir() if self.target else None}

    def start_keyring(self):
        data = self.profile / "credential-data"
        for directory in (data, data / "keyrings", self.directory / "keyring-control", self.directory / "keyring-runtime"):
            if directory.is_symlink():
                raise ValueError("Secure application sign-in storage is unavailable. Your existing data was not replaced.")
            directory.mkdir(mode=0o700, exist_ok=True)
            if not directory.is_dir() or directory.stat().st_uid != os.getuid():
                raise ValueError("Secure application sign-in storage is unavailable. Your existing data was not replaced.")
            directory.chmod(0o700)
        environment = {**self.env, "XDG_DATA_HOME": str(data), "XDG_RUNTIME_DIR": str(self.directory / "keyring-runtime")}
        for key in ("GNOME_KEYRING_CONTROL", "GNOME_KEYRING_PID"):
            environment.pop(key, None)
        process = subprocess.Popen(["gnome-keyring-daemon", "--foreground", "--unlock", "--components=secrets", "--control-directory", str(self.directory / "keyring-control")],
                                   stdin=subprocess.PIPE, stdout=self.log, stderr=self.log, env=environment, start_new_session=True)
        self.processes.append(process)
        try:
            process.stdin.write(self.keyring_password.encode("ascii"))
            process.stdin.close()
        finally:
            self.keyring_password = None
        deadline = time.monotonic() + 10
        while process.poll() is None and time.monotonic() < deadline:
            owner = subprocess.run(["gdbus", "call", "--session", "--dest", "org.freedesktop.DBus", "--object-path", "/org/freedesktop/DBus", "--method", "org.freedesktop.DBus.NameHasOwner", "org.freedesktop.secrets"],
                                   env=self.env, capture_output=True, text=True, timeout=3)
            if owner.returncode or owner.stdout.strip() != "(true,)":
                time.sleep(0.1)
                continue
            probe = subprocess.run(["gdbus", "call", "--session", "--dest", "org.freedesktop.secrets", "--object-path", "/org/freedesktop/secrets/collection/login", "--method", "org.freedesktop.DBus.Properties.Get", "org.freedesktop.Secret.Collection", "Locked"],
                                   env=self.env, capture_output=True, text=True, timeout=3)
            if probe.returncode == 0 and probe.stdout.strip() == "(<false>,)":
                return
            time.sleep(0.1)
        raise ValueError("Secure application sign-in storage could not be unlocked. Your existing data was not replaced.")

    def app_args(self, target, reuse=False):
        if self.identifier == "firefox":
            return ["/usr/bin/firefox", "--new-instance", "--profile", str(self.profile), "--new-window", "about:blank"]
        return ["/usr/share/code/code", "--ozone-platform=x11", "--password-store=gnome-libsecret", "--reuse-window" if reuse else "--new-window", "--user-data-dir", str(self.profile), "--extensions-dir", str(self.profile / "extensions"),
                *(["--proxy-server=http://127.0.0.1:" + str(self.proxy_port)] if self.proxy_port else []), str(target)]

    def windows(self):
        rows = subprocess.run(["wmctrl", "-l"], env=self.env, capture_output=True, text=True, check=True, timeout=2).stdout.splitlines()
        result = []
        for row in rows[:64]:
            fields = row.split(None, 3)
            identifier = fields[0] if fields else ""
            if identifier.startswith("0x") and 2 < len(identifier) <= 18 and all(char in "0123456789abcdefABCDEF" for char in identifier[2:]):
                result.append({"id": identifier, "title": fields[3][:256] if len(fields) > 3 else self.identifier})
        return result

    def command(self, command):
        if command.get("action") == "browse":
            value = command.get("url")
            if not isinstance(value, str) or len(value) > 8192 or any(ord(char) <= 32 for char in value):
                raise ValueError("Invalid application URL.")
            url = urlsplit(value)
            expected = ("http", "https") if self.identifier == "firefox" else ("vscode",)
            if url.scheme not in expected or not url.hostname or url.username or url.password:
                raise ValueError("Invalid application URL.")
            args = ["/usr/bin/firefox", "--profile", str(self.profile), "--new-tab", value] if self.identifier == "firefox" else ["/usr/share/code/code", "--user-data-dir", str(self.profile), "--open-url", value]
            if self.spawn(args).wait(timeout=8) != 0:
                raise ValueError("The application session operation failed.")
            return {"requested": True}
        if command.get("action") == "open" and self.identifier == "vscode":
            target = resolve_path(command.get("path", "~"))
            self.spawn(self.app_args(target, reuse=True))
            return {"path": str(target), "directory": target.is_dir()}
        if command.get("action") == "windows":
            return {"windows": self.windows()}
        if command.get("action") in ("close", "activate"):
            windows = self.windows()
            if command.get("window"):
                windows = [window for window in windows if window["id"] == command["window"]]
                if not windows:
                    raise ValueError("This application window is no longer available.")
            for window in windows:
                subprocess.run(["wmctrl", "-ia" if command["action"] == "activate" else "-ic", window["id"]], env=self.env, stdout=self.log, stderr=self.log)
                if command["action"] == "activate":
                    break
            return {"requested": True}
        raise ValueError("Unknown application session operation.")

    def dispose(self):
        application, server = getattr(self, "application", None), getattr(self, "server", None)
        if application is not None and application.poll() is None and server is not None and server.poll() is None:
            # Let the application flush its SQLite state before stopping its credential service.
            deadline = time.monotonic() + 4
            try:
                for window in self.windows():
                    if time.monotonic() >= deadline:
                        break
                    subprocess.run(["wmctrl", "-ic", window["id"]], env=self.env, stdout=self.log, stderr=self.log, timeout=0.5)
                application.wait(timeout=max(0.01, deadline - time.monotonic()))
            except (OSError, subprocess.SubprocessError):
                pass
        for process in reversed(self.processes):
            if process.poll() is None:
                try:
                    os.killpg(process.pid, signal.SIGTERM)
                except ProcessLookupError:
                    pass
        deadline = time.monotonic() + 2
        for process in reversed(self.processes):
            try:
                process.wait(timeout=max(0.01, deadline - time.monotonic()))
            except subprocess.TimeoutExpired:
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
        self.log.close()
        if self.browser is not None:
            self.browser.close()
        if self.mime_path is not None:
            try:
                info = self.mime_path.lstat()
                if stat.S_ISREG(info.st_mode) and (info.st_dev, info.st_ino) == self.mime_identity:
                    self.mime_path.unlink()
            except FileNotFoundError:
                pass
        if self.lock is not None:
            os.close(self.lock)
        if self.profile_lock is not None:
            os.close(self.profile_lock)
        self.temporary.cleanup()


def main(options):
    session = Session(options)
    selector, links = None, {}
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    try:
        emit({"event": "ready", **session.start()})
        selector = selectors.DefaultSelector()
        selector.register(sys.stdin.fileno(), selectors.EVENT_READ, "control")
        selector.register(session.browser, selectors.EVENT_READ, "browser")
        buffer = b""
        while session.application.poll() is None and session.server.poll() is None:
            for connection, state in list(links.items()):
                if time.monotonic() > state["deadline"]:
                    selector.unregister(connection)
                    connection.close()
                    del links[connection]
            ready = selector.select(0.4)
            if not ready:
                continue
            for key, _ in ready:
                if key.data == "browser":
                    connection, _ = session.browser.accept()
                    if len(links) >= 16:
                        connection.close()
                        continue
                    connection.setblocking(False)
                    state = {"buffer": bytearray(), "deadline": time.monotonic() + 2}
                    links[connection] = state
                    selector.register(connection, selectors.EVENT_READ, state)
                elif isinstance(key.data, dict):
                    connection, state = key.fileobj, key.data
                    try:
                        data = connection.recv(4096)
                        state["buffer"].extend(data)
                        if b"\n" not in state["buffer"] and data and len(state["buffer"]) < 16384:
                            continue
                        if len(state["buffer"]) < 16384:
                            request = json.loads(state["buffer"])
                            emit({"event": "open-url", "url": request.get("url")})
                    except (ValueError, OSError, AttributeError):
                        pass
                    selector.unregister(connection)
                    connection.close()
                    del links[connection]
            if not any(key.data == "control" for key, _ in ready):
                continue
            data = os.read(sys.stdin.fileno(), 65536)
            if not data:
                break
            buffer += data
            while b"\n" in buffer:
                line, buffer = buffer.split(b"\n", 1)
                if len(line) > 64 * 1024:
                    return
                command = {}
                try:
                    command = json.loads(line)
                    if not isinstance(command, dict):
                        raise ValueError("Invalid operation")
                    if command.get("action") == "shutdown":
                        return
                    emit({"request": command.get("request"), "result": session.command(command)})
                except Exception:
                    emit({"request": command.get("request") if isinstance(command, dict) else None, "error": "The application session operation failed."})
            if len(buffer) > 64 * 1024:
                break
        emit({"event": "exited"})
    finally:
        for connection in links:
            connection.close()
        if selector is not None:
            selector.close()
        session.dispose()


if __name__ == "__main__":
    try:
        main(SOLARA_BOOTSTRAP.get("options", {}))
    except Exception as error:
        emit({"event": "error", "error": str(error) if isinstance(error, ValueError) else "The application could not start inside Solara."})
