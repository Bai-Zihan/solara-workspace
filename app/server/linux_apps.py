import hashlib
import ctypes.util
import json
import os
import platform
import re
import shutil
import ssl
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from email.parser import Parser
from pathlib import Path


MOZILLA_FINGERPRINT = "35BAA0B33E9EB396F59CA838C0BA5CE6DC6315A3"
DOWNLOAD_HOSTS = {"packages.mozilla.org", "update.code.visualstudio.com", "vscode.download.prss.microsoft.com", "az764295.vo.msecnd.net"}
GRAPHICS_PACKAGES = ["tigervnc-standalone-server", "tigervnc-tools", "openbox", "xauth", "wmctrl", "dbus-x11", "fonts-dejavu-core", "fonts-noto-cjk"]
KEYRING_PACKAGES = ["gnome-keyring", "libsecret-1-0", "libglib2.0-bin"]


def executable(paths):
    return next((path for path in paths if Path(path).is_file() and os.access(path, os.X_OK)), None)


def status():
    release = platform.freedesktop_os_release()
    supported = "debian" in (release.get("ID", "") + " " + release.get("ID_LIKE", "")).split() or release.get("ID") == "ubuntu"
    graphics = all(shutil.which(name) for name in ["Xtigervnc", "tigervncpasswd", "openbox", "xauth", "wmctrl", "dbus-run-session"])
    keyring = bool(shutil.which("gnome-keyring-daemon") and shutil.which("gdbus") and ctypes.util.find_library("secret-1"))
    return {"wslg": Path("/mnt/wslg").is_dir() and bool(os.environ.get("DISPLAY") or os.environ.get("WAYLAND_DISPLAY")),
            "graphicsReady": graphics, "graphicsPackages": [] if graphics else GRAPHICS_PACKAGES,
            "keyringReady": keyring, "keyringPackages": [] if keyring else KEYRING_PACKAGES,
            "canInstall": supported and bool(shutil.which("apt-get")),
            "firefox": executable(["/usr/bin/firefox", "/snap/bin/firefox"]),
            "vscode": executable(["/usr/share/code/code", "/snap/bin/code"])}


def resolve_path(value):
    if not isinstance(value, str) or not value or len(value) > 4096 or any(ord(char) < 32 for char in value):
        raise ValueError("Choose a valid Linux file or folder.")
    path = Path(value).expanduser().resolve(strict=True)
    if not path.is_file() and not path.is_dir():
        raise ValueError("Choose a regular Linux file or folder.")
    return {"path": str(path), "directory": path.is_dir()}


def launch(options):
    identifier = options.get("id")
    if identifier not in ("firefox", "vscode"):
        raise ValueError("Unknown desktop application.")
    current = status()
    if not current["wslg"]:
        raise ValueError("WSLg is not ready. Linux graphical applications need WSLg.")
    program = current[identifier]
    if not program:
        raise ValueError("This application is not installed.")
    args = [program, "--new-window", "about:blank"] if identifier == "firefox" else [program, "--new-window", resolve_path(options.get("path", "~"))["path"]]
    with tempfile.TemporaryFile() as errors:
        process = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=errors, start_new_session=True)
        try:
            code = process.wait(timeout=1)
        except subprocess.TimeoutExpired:
            code = None
        if code not in (None, 0):
            raise ValueError("The application could not start. Check WSLg and the application installation.")
    return {"launched": True, "provider": "linux"}


def checked_url(url):
    parsed = urllib.parse.urlsplit(url)
    if parsed.scheme != "https" or parsed.hostname not in DOWNLOAD_HOSTS or parsed.username or parsed.password or parsed.port not in (None, 443):
        raise ValueError("The application download did not come from an approved publisher.")
    return url


class PublisherRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, request, fp, code, message, headers, new_url):
        checked_url(new_url)
        return super().redirect_request(request, fp, code, message, headers, new_url)


def download(url, maximum):
    opener = urllib.request.build_opener(PublisherRedirects(), urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    with opener.open(checked_url(url), timeout=60) as response:
        checked_url(response.url)
        data = response.read(maximum + 1)
    if len(data) > maximum:
        raise ValueError("The application download exceeded its size limit.")
    return data


def download_package(url, destination, maximum):
    opener = urllib.request.build_opener(PublisherRedirects(), urllib.request.HTTPSHandler(context=ssl.create_default_context()))
    digest = hashlib.sha256()
    size = 0
    with opener.open(checked_url(url), timeout=60) as response, destination.open("xb") as stream:
        checked_url(response.url)
        while True:
            chunk = response.read(1024 * 1024)
            if not chunk:
                break
            size += len(chunk)
            if size > maximum:
                raise ValueError("The application download exceeded its size limit.")
            stream.write(chunk)
            digest.update(chunk)
    return digest.hexdigest()


def run(args, **kwargs):
    result = subprocess.run(args, capture_output=True, text=True, **kwargs)
    if result.returncode:
        raise ValueError("Linux application installation failed. Check network access and APT package health.")
    return result.stdout


def put_owned_config(path, content):
    target = Path(path)
    if target.is_symlink():
        raise ValueError("An existing application repository configuration conflicts with this installation.")
    if target.exists():
        if target.read_bytes() != content:
            raise ValueError("An existing application repository configuration conflicts with this installation.")
        return
    with target.open("xb") as stream:
        stream.write(content)
    target.chmod(0o644)


def install(options):
    identifier = options.get("id")
    if identifier not in ("firefox", "vscode") or options.get("confirmed") is not True:
        raise ValueError("Application installation requires explicit confirmation.")
    if os.geteuid() != 0 or not status()["canInstall"]:
        raise ValueError("Automatic application installation currently supports Ubuntu and Debian with APT.")
    if status()[identifier]:
        return {"installed": True}
    env = {**os.environ, "DEBIAN_FRONTEND": "noninteractive"}
    apt = ["apt-get", "-o", "DPkg::Lock::Timeout=120"]
    run(apt + ["update"], env=env)
    with tempfile.TemporaryDirectory(prefix="solara-app-") as directory:
        temporary = Path(directory)
        if identifier == "firefox":
            if not shutil.which("gpg"):
                run(apt + ["install", "-y", "--no-install-recommends", "ca-certificates", "gnupg"], env=env)
            key = download("https://packages.mozilla.org/apt/repo-signing-key.gpg", 256 * 1024)
            key_file = temporary / "publisher.asc"
            key_file.write_bytes(key)
            fingerprints = run(["gpg", "--batch", "--no-options", "--homedir", directory, "--with-colons", "--show-keys", "--fingerprint", str(key_file)]).splitlines()
            first = next((line.split(":")[9] for line in fingerprints if line.startswith("fpr:")), None)
            if first != MOZILLA_FINGERPRINT:
                raise ValueError("The application publisher signing key could not be verified.")
            Path("/etc/apt/keyrings").mkdir(mode=0o755, exist_ok=True)
            put_owned_config("/etc/apt/keyrings/solara-mozilla.asc", key)
            put_owned_config("/etc/apt/sources.list.d/solara-mozilla.sources", b"Types: deb\nURIs: https://packages.mozilla.org/apt\nSuites: mozilla\nComponents: main\nSigned-By: /etc/apt/keyrings/solara-mozilla.asc\n")
            put_owned_config("/etc/apt/preferences.d/solara-firefox", b"Package: firefox firefox-l10n-*\nPin: origin packages.mozilla.org\nPin-Priority: 1001\n")
            run(apt + ["update"], env=env)
            run(apt + ["install", "-y", "firefox"], env=env)
        else:
            architecture = run(["dpkg", "--print-architecture"]).strip()
            download_arch = {"amd64": "x64", "arm64": "arm64", "armhf": "armhf"}.get(architecture)
            if not download_arch:
                raise ValueError("This processor architecture is not supported by the application installer.")
            metadata = json.loads(download("https://update.code.visualstudio.com/api/update/linux-deb-" + download_arch + "/stable/latest", 64 * 1024))
            expected = metadata.get("sha256hash", "")
            if not re.fullmatch(r"[a-fA-F0-9]{64}", expected):
                raise ValueError("The application download checksum was not provided by its publisher.")
            package_file = temporary / "code.deb"
            if download_package(metadata["url"], package_file, 512 * 1024 * 1024) != expected.lower():
                raise ValueError("The application download checksum did not match.")
            fields = Parser().parsestr(run(["dpkg-deb", "--field", str(package_file), "Package", "Architecture"]))
            if fields.get("Package") != "code" or fields.get("Architecture") != architecture:
                raise ValueError("The downloaded package is not the expected application.")
            run(["debconf-set-selections"], input="code code/add-microsoft-repo boolean true\n", env=env)
            run(apt + ["install", "-y", str(package_file)], env=env)
    if not status()[identifier]:
        raise ValueError("The application installer finished but its executable was not found.")
    return {"installed": True}


def main(action, options):
    if action == "status":
        return status()
    if action == "path":
        return resolve_path(options.get("path", "~"))
    if action == "launch":
        return launch(options)
    if action == "install":
        return install(options)
    if action == "install-embedded":
        if options.get("confirmed") is not True or options.get("id") not in ("firefox", "vscode"):
            raise ValueError("Application installation requires explicit confirmation.")
        if os.geteuid() != 0 or not status()["canInstall"]:
            raise ValueError("Automatic application installation currently supports Ubuntu and Debian with APT.")
        current = status()
        packages = ([] if current["graphicsReady"] else GRAPHICS_PACKAGES) + (KEYRING_PACKAGES if options["id"] == "vscode" and not current.get("keyringReady") else [])
        if packages:
            env = {**os.environ, "DEBIAN_FRONTEND": "noninteractive"}
            apt = ["apt-get", "-o", "DPkg::Lock::Timeout=120"]
            run(apt + ["update"], env=env)
            run(apt + ["install", "-y", "--no-install-recommends"] + packages, env=env)
        result = install(options)
        ready = status()
        if not ready["graphicsReady"] or options["id"] == "vscode" and not ready.get("keyringReady"):
            raise ValueError("The Linux application display components are not ready.")
        return result
    raise ValueError("Unknown desktop application operation.")


if __name__ == "__main__":
    try:
        bootstrap = globals().get("SOLARA_BOOTSTRAP") or json.loads(sys.stdin.readline())
        result = main(bootstrap["action"], bootstrap.get("options", {}))
        print(json.dumps({"ok": True, "result": result}))
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error) if isinstance(error, ValueError) else "The application operation failed. Check WSL and network access."}))
