"""Structured, allowlisted Linux operations for the graphical Operations center."""
import hashlib
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
import time


def run(args, timeout=12, accepted=(0,)):
    with tempfile.TemporaryFile() as output, tempfile.TemporaryFile() as errors:
        try:
            result = subprocess.run(args, stdout=output, stderr=errors, timeout=timeout,
                                    env={**os.environ, "LC_ALL": "C", "SYSTEMD_COLORS": "0", "SYSTEMD_PAGER": "cat"})
        except subprocess.TimeoutExpired:
            raise ValueError("The operation took too long. No further action was started; refresh its state before retrying")
        output.seek(0)
        errors.seek(0)
        data, error = output.read(4 * 1024 * 1024 + 1), errors.read(8192).decode("utf-8", "replace")
        if len(data) > 4 * 1024 * 1024:
            raise ValueError("There are too many results. Choose a smaller folder or narrower operation")
        if result.returncode not in accepted:
            raise ValueError(error.strip() or "Linux operation failed (exit %s)" % result.returncode)
        return data, error, result.returncode


def home(options):
    return Path(options.get("testHome") or Path.home()).resolve()


def home_directory(value, options):
    base = home(options)
    raw = base if not value or value == "~" else base / value[2:] if value.startswith("~/") else Path(value)
    if not raw.is_absolute() or "\0" in str(raw):
        raise ValueError("Choose an absolute Linux folder or ~/folder")
    path = raw.resolve(strict=True)
    if not path.is_dir() or path != base and base not in path.parents:
        raise ValueError("This operation is limited to folders inside the Linux home directory")
    return path


def ports(_options):
    data, warning, _ = run(["ss", "-H", "-lntup"])
    entries = []
    for line in data.decode("utf-8", "replace").splitlines():
        fields = line.split(None, 6)
        if len(fields) < 6:
            continue
        address, _, port = fields[4].rpartition(":")
        if not port.isdigit():
            continue
        entries.append({"protocol": fields[0], "address": address.strip("[]"), "port": int(port),
                        "state": fields[1], "pids": sorted(set(int(pid) for pid in re.findall(r"pid=(\d+)", fields[6] if len(fields) > 6 else "")))})
    return {"entries": entries, "warning": warning.strip(), "checkedAt": int(time.time() * 1000)}


def protected_service(name):
    return (name.startswith(("systemd-", "dbus", "wsl", "user@", "getty", "serial-getty", "console-", "ssh"))
            or name in ("networking.service", "NetworkManager.service", "emergency.service", "rescue.service", "apparmor.service"))


def service_name(value):
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:@-]{0,200}\.service", value):
        raise ValueError("Invalid service name")
    return value


def services(_options):
    data, _, _ = run(["systemctl", "list-units", "--type=service", "--all", "--output=json", "--no-pager"])
    units = {item["unit"]: item for item in json.loads(data) if item["load"] != "not-found"}
    installed, _, _ = run(["systemctl", "list-unit-files", "--type=service", "--output=json", "--no-pager"])
    states = {}
    for item in json.loads(installed):
        name = item["unit_file"]
        states[name] = item["state"]
        if name not in units:
            units[name] = {"unit": name, "description": name, "load": "not-loaded", "active": "inactive", "sub": "dead"}
    return {"entries": [{"name": name, "description": item.get("description", ""), "load": item["load"],
                         "active": item["active"], "sub": item["sub"], "controllable": not protected_service(name) and not name.endswith("@.service") and not states.get(name, "").startswith("masked")}
                        for name, item in sorted(units.items())], "checkedAt": int(time.time() * 1000)}


def service_info(options):
    name = service_name(options.get("unit"))
    data, _, _ = run(["systemctl", "show", "--no-pager", "--property=Id,Description,LoadState,ActiveState,SubState,UnitFileState,MainPID,FragmentPath,ExecMainStartTimestampMonotonic", "--", name])
    values = dict(line.split("=", 1) for line in data.decode("utf-8", "replace").splitlines() if "=" in line)
    if values.get("LoadState") == "not-found" or not values.get("Id"):
        raise ValueError("This service no longer exists. Refresh the list")
    version = hashlib.sha256(json.dumps(values, sort_keys=True).encode()).hexdigest()
    log, warning, _ = run(["journalctl", "--unit=" + name, "--no-pager", "--output=short-iso", "--lines=100"], accepted=(0, 1))
    return {"name": name, "description": values.get("Description", ""), "active": values.get("ActiveState", "unknown"),
            "sub": values.get("SubState", ""), "startup": values.get("UnitFileState", "unknown"),
            "pid": int(values.get("MainPID", "0")), "version": version, "controllable": not protected_service(name) and values.get("LoadState") != "masked" and not name.endswith("@.service"),
            "logs": log.decode("utf-8", "replace")[-128 * 1024:], "warning": warning.strip()}


def service_action(options):
    action = options.get("action")
    if action not in ("start", "stop", "restart", "enable", "disable") or options.get("confirmed") is not True:
        raise ValueError("Choose a supported service action and confirm it first")
    name = service_name(options.get("unit"))
    if protected_service(name):
        raise ValueError("Core system services are read-only here. Advanced changes remain available in Terminal")
    current = service_info(options)
    if not current["controllable"]:
        raise ValueError("This masked or template service is read-only in the graphical interface")
    if current["version"] != options.get("version"):
        raise ValueError("The service changed. Refresh and confirm again; no change was made")
    if action in ("enable", "disable") and current["startup"] not in ("enabled", "disabled"):
        raise ValueError("This service does not support a simple startup toggle")
    started = time.monotonic()
    output, error, code = run(["systemctl", action, "--", name], timeout=45)
    return {"ok": True, "message": "Service action completed", "action": action,
            "stdout": output.decode("utf-8", "replace"), "stderr": error, "exitCode": code,
            "durationMs": round((time.monotonic() - started) * 1000), "service": service_info(options)}


def storage(options):
    path = home_directory(options.get("path"), options)
    data, warning, code = run(["du", "--all", "--max-depth=1", "--one-file-system", "--block-size=1", "--null", "--", str(path)], timeout=25, accepted=(0, 1))
    entries = []
    total = 0
    for record in data.split(b"\0"):
        size, separator, raw = record.partition(b"\t")
        if not separator or not size.isdigit():
            continue
        item = Path(os.fsdecode(raw))
        if item == path:
            total = int(size)
        elif item.parent == path:
            entries.append({"name": item.name, "path": str(item), "sizeBytes": int(size), "directory": item.is_dir() and not item.is_symlink()})
    disk = shutil.disk_usage(path)
    entries.sort(key=lambda item: item["sizeBytes"], reverse=True)
    return {"path": str(path), "home": str(home(options)), "totalBytes": total, "diskTotalBytes": disk.total,
            "diskFreeBytes": disk.free, "entries": entries[:300], "totalEntries": len(entries),
            "partial": code != 0 or len(entries) > 300, "warning": warning.strip(), "checkedAt": int(time.time() * 1000)}


def project_kind(path):
    if (path / "package.json").is_file():
        return "node"
    if any((path / marker).is_file() for marker in ("pyproject.toml", "requirements.txt")) or any(path.glob("*.py")):
        return "python"
    return None


def projects(options):
    base = home(options)
    pending = [(base, 0)]
    results = []
    examined = 0
    while pending and examined < 400 and len(results) < 60:
        folder, depth = pending.pop(0)
        examined += 1
        if project_kind(folder):
            results.append({"name": folder.name, "path": str(folder), "kind": project_kind(folder)})
        if depth >= 2:
            continue
        try:
            pending.extend((item, depth + 1) for item in folder.iterdir() if not item.name.startswith(".") and item.name not in ("node_modules", "venv", "dist") and item.is_dir() and not item.is_symlink())
        except PermissionError:
            continue
    return {"home": str(base), "projects": results, "truncated": bool(pending)}


def native_tool(name):
    executable = shutil.which(name)
    if not executable or str(Path(executable).resolve()).startswith("/mnt/"):
        return None
    return executable


def project_info(options):
    path = home_directory(options.get("path"), options)
    manifest = path / "package.json"
    scripts = []
    manager = "npm"
    fingerprint = hashlib.sha256()
    if manifest.is_file():
        if manifest.stat().st_size > 512 * 1024 or manifest.is_symlink():
            raise ValueError("Use a regular package.json smaller than 512 KiB")
        raw = manifest.read_bytes()
        fingerprint.update(raw)
        package = json.loads(raw)
        if not isinstance(package, dict) or not isinstance(package.get("scripts", {}), dict):
            raise ValueError("package.json and its scripts field must be JSON objects")
        declared = str(package.get("packageManager", "")).split("@", 1)[0]
        manager = declared if declared in ("npm", "pnpm", "yarn", "bun") else "pnpm" if (path / "pnpm-lock.yaml").is_file() else "yarn" if (path / "yarn.lock").is_file() else "bun" if (path / "bun.lockb").is_file() or (path / "bun.lock").is_file() else "npm"
        for name, command in package.get("scripts", {}).items():
            if isinstance(command, str) and re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9_.:-]{0,100}", name):
                scripts.append({"name": name, "command": command[:4096]})
    python_files = []
    for item in sorted(path.glob("*.py"))[:100]:
        if item.is_file() and not item.is_symlink():
            python_files.append(item.name)
            details = item.stat()
            fingerprint.update((item.name + ":" + str(details.st_mtime_ns) + ":" + str(details.st_size)).encode())
    fingerprint.update(manager.encode())
    runtime = native_tool(manager) if manager == "bun" or native_tool("node") else None
    python = str(path / ".venv/bin/python") if (path / ".venv/bin/python").exists() else native_tool("python3")
    return {"path": str(path), "name": path.name, "manager": manager, "managerAvailable": bool(runtime),
            "scripts": scripts[:100], "pythonFiles": python_files, "pythonAvailable": bool(python), "version": fingerprint.hexdigest()}


def project_command(options):
    if options.get("confirmed") is not True:
        raise ValueError("Confirm that you trust this project's code before running it")
    info = project_info(options)
    if info["version"] != options.get("version"):
        raise ValueError("The project changed. Reload its actions and confirm again")
    action = options.get("action")
    if action == "script":
        name = options.get("name")
        if not info["managerAvailable"]:
            raise ValueError("Install the project's Linux runtime and package manager in Software first. Windows tools are not used for Linux projects")
        if name not in [item["name"] for item in info["scripts"]]:
            raise ValueError("This script is not declared in package.json")
        args = [info["manager"], "run", name]
    elif action == "python":
        name = options.get("name")
        if name not in info["pythonFiles"] or not info["pythonAvailable"]:
            raise ValueError("Choose an available Python file in this project")
        environment = Path(info["path"]) / ".venv/bin/python"
        args = [str(environment) if environment.exists() else native_tool("python3"), str(Path(info["path"]) / name)]
    else:
        raise ValueError("Unsupported project operation")
    return {"command": shlex.join(args), "cwd": info["path"], "title": info["name"] + " - " + str(name)}


if __name__ == "__main__":
    try:
        boot = globals().get("SOLARA_BOOTSTRAP") or json.loads(sys.stdin.buffer.readline())
        handlers = {"ports": ports, "services": services, "service": service_info, "service-action": service_action,
                    "storage": storage, "projects": projects, "project": project_info, "project-command": project_command}
        action = boot["action"]
        if action not in handlers:
            raise ValueError("Unknown operation")
        print(json.dumps({"ok": True, "result": handlers[action](boot.get("options", {}))}), flush=True)
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)}), flush=True)
        sys.exit(1)
