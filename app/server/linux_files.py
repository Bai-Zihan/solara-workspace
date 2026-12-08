"""Linux file operations with home-bound writes and freedesktop Trash metadata."""
import configparser
import ctypes
import datetime
import errno
import hashlib
import json
import mimetypes
import os
from pathlib import Path
import re
import shutil
import shlex
import stat
import subprocess
import sys
import tempfile
from urllib.parse import quote, unquote
import uuid

MAX_TEXT = 1024 * 1024
TRASH = "trash:"
DESKTOP = "desktop:"


def emit(value):
    print(json.dumps(value, ensure_ascii=True), flush=True)


def inside(path, root):
    return path == root or root in path.parents


def home_path(options):
    return Path(options.get("testHome") or Path.home()).resolve()


def desktop_directory(options):
    home = home_path(options)
    config_home = home / ".config" if options.get("testHome") else Path(os.environ.get("XDG_CONFIG_HOME") or home / ".config")
    config = config_home / "user-dirs.dirs"
    if config.is_file():
        if config.stat().st_size > 65536:
            raise ValueError("The Linux desktop directory configuration is invalid.")
        try:
            lines = config.read_text(encoding="utf-8").splitlines()
        except (OSError, UnicodeError):
            raise ValueError("The Linux desktop directory configuration is invalid.")
        for line in lines:
            match = re.match(r"^\s*XDG_DESKTOP_DIR\s*=\s*(.*)$", line)
            if not match:
                continue
            try:
                values = shlex.split(match[1], comments=True)
            except ValueError:
                values = []
            if len(values) != 1:
                raise ValueError("The Linux desktop directory configuration is invalid.")
            value = values[0]
            for prefix in ("${HOME}", "$HOME"):
                if value == prefix or value.startswith(prefix + "/"):
                    value = str(home) + value[len(prefix):]
                    break
            if not value or re.search(r"[\x00-\x1f$`]", value) or not Path(value).is_absolute():
                raise ValueError("The Linux desktop directory configuration is invalid.")
            path = Path(value).resolve()
            # XDG uses the home directory to disable desktop icons, not to expose all home files.
            return (home / "Desktop").resolve() if path == home else path
    return (home / "Desktop").resolve()


def desktop_writable(path, options):
    home = home_path(options)
    if not inside(path, home) or path == home or inside(path, trash_root(options).resolve()):
        return False
    parent = path
    while not parent.exists() and parent != home:
        parent = parent.parent
    return parent.is_dir() and os.access(parent, os.W_OK | os.X_OK)


def ensure_desktop(options):
    path = desktop_directory(options)
    if not desktop_writable(path, options):
        raise ValueError("File changes are limited to the Linux home directory")
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    path = writable_path(str(path), options, leaf=False)
    return {"ok": True, "path": str(path), "message": "Desktop folder ready"}


def trash_root(options):
    home = home_path(options)
    data = str(home / ".local/share") if options.get("testHome") else os.environ.get("XDG_DATA_HOME", str(home / ".local/share"))
    root = Path(data) / "Trash"
    if not root.is_absolute():
        raise ValueError("XDG_DATA_HOME must be an absolute path")
    if root.is_symlink():
        raise ValueError("Refusing to use a symlink as the Trash directory")
    return root


def expand_path(value, options):
    if not isinstance(value, str) or not value or "\0" in value or len(value) > 4096:
        raise ValueError("Invalid file path")
    home = home_path(options)
    if value == DESKTOP:
        return desktop_directory(options)
    if value == "~":
        return home
    if value.startswith("~/"):
        return home / value[2:]
    path = Path(value)
    if not path.is_absolute():
        raise ValueError("Use an absolute Linux path or ~/path")
    return path


def writable_path(value, options, leaf=True):
    raw = expand_path(value, options)
    path = raw.parent.resolve(strict=True) / raw.name if leaf else raw.resolve(strict=True)
    home = home_path(options)
    if not inside(path, home) or path == home and leaf:
        raise ValueError("File changes are limited to the Linux home directory")
    store = trash_root(options).resolve()
    if inside(path, store) or inside(path.resolve(), store):
        raise ValueError("Use the Trash view to restore or delete trashed items")
    return path


def name_component(value):
    if not isinstance(value, str) or value in ("", ".", "..") or "/" in value or "\0" in value or len(os.fsencode(value)) > 255:
        raise ValueError("Invalid file name")
    return value


def identity(path):
    info = path.lstat()
    return "%s:%s:%s:%s" % (info.st_dev, info.st_ino, info.st_size, info.st_mtime_ns)


def check_identity(path, expected):
    if expected and identity(path) != expected:
        raise ValueError("An item changed since it was selected. Refresh and select it again: " + path.name)


def no_replace(source, destination):
    # RENAME_NOREPLACE makes the final publication atomic without overwriting a race winner.
    libc = ctypes.CDLL(None, use_errno=True)
    rename = getattr(libc, "renameat2", None)
    if rename is None:
        raise ValueError("This filesystem cannot safely rename without overwriting")
    rename.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
    if rename(-100, os.fsencode(source), -100, os.fsencode(destination), 1) != 0:
        number = ctypes.get_errno()
        if number == errno.EEXIST:
            raise FileExistsError("An item already exists: " + destination.name)
        if number in (errno.EINVAL, errno.EOPNOTSUPP, errno.ENOSYS):
            raise ValueError("This filesystem does not support safe no-overwrite renames. Use a Linux home folder instead")
        raise OSError(number, os.strerror(number))


def safe_remove(path, boundary):
    if path.parent.resolve() != boundary.resolve() or path == boundary:
        raise ValueError("Unexpected removal target")
    if path.is_symlink() or not path.is_dir():
        path.unlink()
    else:
        if not inside(path.resolve(), boundary.resolve()) or not shutil.rmtree.avoids_symlink_attacks:
            raise ValueError("Cannot safely remove this directory")
        shutil.rmtree(path)


def copy_item(source, destination):
    if source.is_symlink():
        destination.symlink_to(os.readlink(source))
    elif source.is_dir():
        shutil.copytree(source, destination, symlinks=True)
    elif stat.S_ISREG(source.lstat().st_mode):
        shutil.copy2(source, destination, follow_symlinks=False)
    else:
        raise ValueError("Special device, socket, and pipe files cannot be copied")


def copy_publish(source, destination):
    staging = destination.parent / (".solara-transfer-" + uuid.uuid4().hex)
    try:
        copy_item(source, staging)
        no_replace(staging, destination)
    finally:
        if staging.exists() or staging.is_symlink():
            safe_remove(staging, staging.parent)


def move_item(source, destination):
    try:
        no_replace(source, destination)
    except OSError as error:
        if error.errno != errno.EXDEV:
            raise
        copy_publish(source, destination)
        safe_remove(source, source.parent)


def keep_both(parent, name, reserved):
    candidate = parent / name
    count = 1
    while candidate.exists() or candidate.is_symlink() or str(candidate) in reserved:
        stem, suffix = os.path.splitext(name)
        candidate = parent / ("%s (copy%s)%s" % (stem, "" if count == 1 else " " + str(count), suffix))
        count += 1
        name_component(candidate.name)
    return candidate


def entry(path, display_name=None):
    info = path.lstat()
    kind = "folder" if path.is_dir() else "file"
    if path.is_dir() and not path.is_symlink():
        for marker, label in [(".git", "git"), ("package.json", "node"), ("pyproject.toml", "python"),
                              ("requirements.txt", "python"), ("Cargo.toml", "rust"), ("go.mod", "go")]:
            if (path / marker).exists():
                kind = label
                break
    return {"name": display_name or path.name, "path": str(path),
            "type": "symlink" if path.is_symlink() else "directory" if path.is_dir() else "file" if path.is_file() else "other",
            "isDirectory": path.is_dir(), "kind": kind, "identity": identity(path),
            "sizeBytes": info.st_size, "modifiedAt": info.st_mtime_ns // 1000000,
            "hidden": (display_name or path.name).startswith(".")}


def directory_result(location, options, entries, **extra):
    disk = shutil.disk_usage(location if location.exists() else home_path(options))
    return {"home": str(home_path(options)), "path": str(location),
            "parent": str(location.parent) if location.parent != location else None,
            "diskTotalBytes": disk.total, "diskFreeBytes": disk.free,
            "entries": entries, **extra}


def list_directory(options):
    if options.get("path") == TRASH:
        return list_trash(options)
    if options.get("path") == DESKTOP:
        desktop = desktop_directory(options)
        if not desktop.exists():
            return directory_result(desktop, options, [], desktop=True, exists=False, writable=desktop_writable(desktop, options), totalEntries=0, truncated=False)
        result = list_directory({**options, "path": str(desktop)})
        return {**result, "desktop": True, "exists": True}
    path = expand_path(options.get("path") or "~", options).resolve(strict=True)
    if not path.is_dir():
        raise ValueError("This location is not a directory")
    if path == (trash_root(options) / "files").resolve():
        return list_trash(options)
    entries = []
    total = 0
    for item in path.iterdir():
        total += 1
        if len(entries) >= 5000:
            continue
        try:
            entries.append(entry(item))
        except (FileNotFoundError, PermissionError):
            continue
    entries.sort(key=lambda item: (not item["isDirectory"], item["name"].lower()))
    writable = inside(path, home_path(options)) and not inside(path, trash_root(options).resolve()) and os.access(path, os.W_OK)
    return directory_result(path, options, entries, writable=writable, totalEntries=total, truncated=total > len(entries))


def selected_items(options, mutation=False):
    values = options.get("items") or [{"path": options.get("path"), "identity": options.get("identity")}]
    if not isinstance(values, list) or not values or len(values) > 256:
        raise ValueError("Select between 1 and 256 items")
    result = []
    for value in values:
        if not isinstance(value, dict):
            raise ValueError("Invalid selected item")
        path = writable_path(value.get("path"), options) if mutation else expand_path(value.get("path"), options)
        path = path.parent.resolve(strict=True) / path.name
        if not path.exists() and not path.is_symlink():
            raise ValueError("Item no longer exists: " + path.name)
        check_identity(path, value.get("identity"))
        if path in result:
            continue
        result.append(path)
    for path in result:
        if any(other != path and not other.is_symlink() and inside(path, other) for other in result):
            raise ValueError("Select a folder or its descendants, not both")
    return result


def file_action(options):
    action = options.get("action")
    if action in ("create-folder", "create-file"):
        name = name_component(options.get("name"))
        if action == "create-file" and (not isinstance(options.get("content", ""), str) or len(options.get("content", "").encode("utf-8")) > MAX_TEXT):
            raise ValueError("New text files are limited to 1 MiB")
        if options.get("path") == DESKTOP:
            ensure_desktop(options)
        parent = writable_path(options["path"], options, leaf=False)
        path = parent / name
        if action == "create-folder":
            path.mkdir()
        else:
            content = options.get("content", "").encode("utf-8")
            if len(content) > MAX_TEXT:
                raise ValueError("New text files are limited to 1 MiB")
            with path.open("xb") as stream:
                stream.write(content)
        return {"ok": True, "path": str(path), "paths": [str(path)], "message": "Folder created" if action == "create-folder" else "File created"}
    if action == "rename":
        source = selected_items(options, True)[0]
        target = source.parent / name_component(options.get("name"))
        no_replace(source, target)
        return {"ok": True, "path": str(target), "paths": [str(target)], "message": "Item renamed"}
    if action == "trash":
        sources = selected_items(options, True)
        return batch(sources, lambda source: trash_item(source, options), "Moved to Trash")
    if action not in ("copy", "move"):
        raise ValueError("Unsupported file operation")
    sources = selected_items(options, action == "move")
    if options.get("destination") == DESKTOP:
        ensure_desktop(options)
    destination = writable_path(options.get("destination"), options, leaf=False)
    if not destination.is_dir():
        raise ValueError("Paste destination is not a directory")
    for source in sources:
        if not source.is_symlink() and source.is_dir() and inside(destination, source.resolve()):
            raise ValueError("A folder cannot be pasted into itself or a descendant")
        if action == "move" and source.parent == destination:
            raise ValueError("The selected item is already in this folder")
    reserved = set()
    targets = {}
    for source in sources:
        target = keep_both(destination, source.name, reserved)
        reserved.add(str(target))
        targets[str(source)] = target
    operation = move_item if action == "move" else copy_publish
    return batch(sources, lambda source: (operation(source, targets[str(source)]), str(targets[str(source)]))[1], "Moved" if action == "move" else "Copied")


def batch(items, operation, label):
    completed = []
    for item in items:
        try:
            path = operation(item)
            completed.append({"source": str(item), "path": path})
        except Exception as error:
            return {"ok": False, "completed": completed, "paths": [value["path"] for value in completed],
                    "message": "%s %d item(s); stopped: %s" % (label, len(completed), error)}
    return {"ok": True, "completed": completed, "paths": [value["path"] for value in completed], "message": "%s %d item(s)" % (label, len(completed))}


def ensure_trash(options):
    root = trash_root(options)
    for path in [root, root / "files", root / "info"]:
        if path.is_symlink():
            raise ValueError("Trash directories must not be symlinks")
        path.mkdir(mode=0o700, parents=True, exist_ok=True)
        if path.stat().st_uid != os.getuid():
            raise ValueError("Trash directory belongs to another user")
    return root


def trash_item(source, options):
    root = ensure_trash(options)
    identifier = uuid.uuid4().hex
    info = root / "info" / (identifier + ".trashinfo")
    target = root / "files" / identifier
    text = "[Trash Info]\nPath=%s\nDeletionDate=%s\n" % (quote(str(source), safe="/"), datetime.datetime.now().strftime("%Y-%m-%dT%H:%M:%S"))
    with info.open("x", encoding="utf-8") as stream:
        os.chmod(info, 0o600)
        stream.write(text)
        stream.flush()
        os.fsync(stream.fileno())
    try:
        move_item(source, target)
    except BaseException:
        info.unlink(missing_ok=True)
        raise
    return identifier


def trash_info(identifier, options):
    name_component(identifier)
    root = trash_root(options)
    file = root / "files" / identifier
    metadata = root / "info" / (identifier + ".trashinfo")
    original = None
    date = 0
    warning = None
    try:
        if metadata.is_symlink() or metadata.stat().st_size > 32768:
            raise ValueError("Invalid Trash metadata")
        parser = configparser.ConfigParser(interpolation=None)
        parser.read_string(metadata.read_text(encoding="utf-8"))
        decoded = unquote(parser["Trash Info"]["Path"])
        if not decoded.startswith("/"):
            raise ValueError("Home Trash metadata must use an absolute original path")
        original = Path(decoded)
        if ".." in original.parts or "\0" in str(original):
            raise ValueError("Invalid original location")
        date = int(datetime.datetime.fromisoformat(parser["Trash Info"]["DeletionDate"]).timestamp() * 1000)
    except (OSError, ValueError, KeyError, configparser.Error):
        warning = "Original location metadata is missing or invalid; restoration is unavailable"
    value = entry(file, original.name if original else file.name)
    return {**value, "trashId": identifier, "originalPath": str(original) if original else None, "trashedAt": date, "warning": warning}, file, metadata


def trash_revision(entries):
    values = sorted((item["trashId"], item["identity"], item.get("originalPath")) for item in entries)
    return hashlib.sha256(json.dumps(values).encode()).hexdigest()


def list_trash(options):
    root = trash_root(options)
    values = []
    for directory in [root, root / "files", root / "info"]:
        if directory.is_symlink() or directory.exists() and directory.stat().st_uid != os.getuid():
            raise ValueError("Trash directories must be owned by you and must not be symlinks")
    if (root / "files").is_dir():
        if (root / "files").is_symlink() or (root / "info").is_symlink():
            raise ValueError("Trash directories must not be symlinks")
        for path in (root / "files").iterdir():
            try:
                values.append(trash_info(path.name, options)[0])
            except (OSError, ValueError):
                continue
    values.sort(key=lambda value: value["trashedAt"], reverse=True)
    return directory_result(home_path(options), options, values, path=TRASH, parent=None, writable=False, isTrash=True, revision=trash_revision(values))


def trash_action(options):
    action = options.get("action")
    if action not in ("restore", "delete", "empty"):
        raise ValueError("Unsupported Trash operation")
    if action in ("delete", "empty") and options.get("confirmed") is not True:
        raise ValueError("Permanent deletion requires explicit confirmation")
    if action == "empty":
        snapshot = list_trash(options)
        if options.get("revision") != snapshot["revision"]:
            raise ValueError("Trash changed. Refresh and confirm again before emptying it")
        identifiers = [item["trashId"] for item in snapshot["entries"]]
    else:
        identifiers = options.get("ids")
        if not isinstance(identifiers, list) or not identifiers or len(identifiers) > 256:
            raise ValueError("Select between 1 and 256 Trash items")
    root = trash_root(options)
    def operation(identifier):
        item, path, metadata = trash_info(identifier, options)
        if action == "restore":
            if not item["originalPath"] or item.get("warning"):
                raise ValueError("This item's original location is unavailable")
            destination = writable_path(item["originalPath"], options)
            if destination.exists() or destination.is_symlink():
                raise ValueError("Restore refused: an item already exists at " + str(destination))
            move_item(path, destination)
            metadata.unlink(missing_ok=True)
            return str(destination)
        safe_remove(path, root / "files")
        metadata.unlink(missing_ok=True)
        return identifier
    return batch(identifiers, operation, "Restored" if action == "restore" else "Permanently deleted")


def file_info(options):
    requested = expand_path(options["path"], options)
    path = requested.resolve(strict=True)
    if not path.is_file():
        raise ValueError("Preview is available for regular files only")
    mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    info = path.stat()
    kind = "image" if mime.startswith("image/") else "video" if mime.startswith("video/") else "audio" if mime.startswith("audio/") else "pdf" if mime == "application/pdf" else "binary"
    content = None
    if kind == "binary" and info.st_size <= MAX_TEXT:
        with path.open("rb") as stream:
            raw = stream.read(MAX_TEXT + 1)
        if b"\0" not in raw:
            try:
                content = raw.decode("utf-8")
                kind = "text"
            except UnicodeDecodeError:
                pass
    if kind == "binary" and (mime.startswith("text/") or path.suffix in (".py", ".js", ".ts", ".md", ".json", ".sh")):
        kind = "large-text"
    editable = kind == "text" and inside(path, home_path(options)) and not inside(path, trash_root(options).resolve()) and info.st_uid == os.getuid() and os.access(path.parent, os.W_OK)
    return {"name": requested.name, "path": str(path), "kind": kind, "mime": mime, "sizeBytes": info.st_size, "modifiedAt": int(info.st_mtime * 1000),
            "version": identity(path), "editable": editable, "content": content}


def write_file(options):
    details = file_info(options)
    if not details["editable"]:
        raise ValueError("This file cannot be edited here")
    path = writable_path(details["path"], options)
    if options.get("version") != details["version"]:
        raise ValueError("The file changed on disk. Reload it before saving; nothing was overwritten")
    content = options.get("content")
    if not isinstance(content, str) or len(content.encode("utf-8")) > MAX_TEXT or "\0" in content:
        raise ValueError("The text editor accepts up to 1 MiB of UTF-8 text")
    temporary = path.parent / (".solara-save-" + uuid.uuid4().hex)
    try:
        with temporary.open("x", encoding="utf-8", newline="") as stream:
            os.chmod(temporary, stat.S_IMODE(path.stat().st_mode))
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        check_identity(path, details["version"])
        os.replace(temporary, path)
    finally:
        temporary.unlink(missing_ok=True)
    return file_info({**options, "path": str(path)})


def start_application(args):
    with tempfile.TemporaryFile() as errors:
        process = subprocess.Popen(args, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=errors, start_new_session=True)
        try:
            code = process.wait(timeout=1)
        except subprocess.TimeoutExpired:
            code = None
        if code not in (None, 0):
            errors.seek(0)
            message = errors.read(4096).decode("utf-8", "replace")
            raise ValueError(message.strip() or "The Linux application could not be started")


def launch_app(options):
    identifier = options.get("id", "")
    if not isinstance(identifier, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.-]*\.desktop", identifier):
        raise ValueError("Invalid desktop application ID")
    bases = [Path.home() / ".local/share/applications", Path("/usr/local/share/applications"), Path("/usr/share/applications")]
    if not any((base / identifier).is_file() for base in bases):
        raise ValueError("This desktop application is not installed")
    launcher = shutil.which("gtk-launch")
    if not launcher:
        raise ValueError("gtk-launch is not installed in this distribution")
    start_application([launcher, identifier[:-8]])
    return {"ok": True, "message": "Launch request sent to " + identifier}


def open_file(options):
    path = expand_path(options["path"], options).resolve(strict=True)
    if not path.is_file():
        raise ValueError("Choose a regular file")
    mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    query = subprocess.run(["gio", "mime", mime], capture_output=True, text=True, timeout=5) if shutil.which("gio") else None
    if query and ".desktop" not in query.stdout:
        raise ValueError("No Linux application is registered for this file type. Use the built-in preview or install a suitable application")
    opener = shutil.which("xdg-open") or shutil.which("gio")
    if not opener:
        raise ValueError("No Linux file opener is installed. Use the built-in preview")
    args = [opener, "open", str(path)] if Path(opener).name == "gio" else [opener, str(path)]
    start_application(args)
    return {"ok": True, "action": "open", "path": str(path), "message": "Open request sent to the default Linux application"}


def stream_file(options):
    path = expand_path(options["path"], options).resolve(strict=True)
    if not path.is_file():
        raise ValueError("Not a regular file")
    with path.open("rb") as stream:
        info = os.fstat(stream.fileno())
        size = info.st_size
        version = '"%s-%s-%s"' % (info.st_ino, info.st_mtime_ns, size)
        mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
        if not mime.startswith(("image/", "audio/", "video/")) and mime != "application/pdf":
            mime = "application/octet-stream"
        start, end, status = 0, size - 1, 200
        requested = options.get("range")
        if requested:
            match = re.fullmatch(r"bytes=(\d*)-(\d*)", requested)
            if not match or not any(match.groups()):
                emit({"type": "file", "status": 416, "size": size})
                return
            left, right = match.groups()
            start = int(left) if left else max(0, size - int(right))
            end = min(size - 1, int(right)) if left and right else size - 1
            if start >= size or start > end:
                emit({"type": "file", "status": 416, "size": size})
                return
            status = 206
        if options.get("etag") == version and not requested:
            status = 304
        emit({"type": "file", "status": status, "size": size, "start": start, "end": end,
              "mime": mime, "etag": version, "filename": quote(path.name, safe="")})
        if options.get("head") or status == 304:
            return
        stream.seek(start)
        remaining = end - start + 1
        while remaining > 0:
            data = stream.read(min(65536, remaining))
            if not data:
                break
            sys.stdout.buffer.write(data)
            remaining -= len(data)
        sys.stdout.buffer.flush()


def main(action, options):
    if action == "stream":
        stream_file(options)
        return
    handlers = {"list": list_directory, "ensure-desktop": ensure_desktop, "action": file_action, "trash-action": trash_action,
                "info": file_info, "write": write_file, "open": open_file, "launch-app": launch_app}
    if action not in handlers:
        raise ValueError("Unknown file operation")
    emit({"ok": True, "result": handlers[action](options)})


if __name__ == "__main__":
    try:
        boot = globals().get("SOLARA_BOOTSTRAP") or json.loads(sys.stdin.buffer.readline())
        main(boot["action"], boot.get("options", {}))
    except Exception as error:
        emit({"ok": False, "error": str(error)})
        sys.exit(1)
