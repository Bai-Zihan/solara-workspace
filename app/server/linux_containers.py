"""Fixed-argument container commands; never executes a supplied shell command."""
import json
import re
import shutil
import subprocess
import sys
import tempfile


def run(args, timeout=12):
    with tempfile.TemporaryFile() as output, tempfile.TemporaryFile() as errors:
        process = subprocess.run(args, stdout=output, stderr=errors, timeout=timeout)
        output.seek(0, 2)
        size = output.tell()
        output.seek(max(0, size - 512 * 1024))
        errors.seek(0)
        return process.returncode, output.read().decode("utf-8", "replace"), errors.read(8192).decode("utf-8", "replace")


def main(action, options):
    runtime = shutil.which("docker") or shutil.which("podman")
    if not runtime:
        if action == "status":
            return {"installed": False, "available": False, "runtime": None, "entries": [], "version": "", "message": "No Linux container client is installed"}
        raise ValueError("No Linux container client is installed")
    name = "podman" if "podman" in runtime else "docker"
    if action == "status":
        code, version, error = run([runtime, "version", "--format", "{{.Client.Version}}"], 6)
        code, _, error = run([runtime, "info", "--format", "{{json .}}"], 6)
        if code:
            return {"installed": True, "available": False, "runtime": name, "version": version.strip(), "entries": [], "message": error.strip() or "The container engine is not responding"}
        code, output, error = run([runtime, "ps", "-a", "--no-trunc", "--format", "{{json .}}"])
        if code:
            raise ValueError(error.strip())
        entries = []
        for line in output.splitlines():
            item = json.loads(line)
            entries.append({"id": item.get("ID") or item.get("Id"), "name": item.get("Names", ""), "image": item.get("Image", ""), "status": item.get("Status", ""), "state": item.get("State", ""), "ports": item.get("Ports", "")})
        return {"installed": True, "available": True, "runtime": name, "version": version.strip(), "entries": entries, "provider": "WSL " + name, "message": ""}
    identifier = options.get("id", "")
    if not re.fullmatch(r"[a-f0-9]{12,64}", identifier):
        raise ValueError("Invalid container ID")
    if action == "logs":
        code, output, error = run([runtime, "logs", "--tail", "200", "--timestamps", identifier])
        if code:
            raise ValueError(error.strip() or "Unable to read container logs")
        return {"text": (output + error)[-512 * 1024:]}
    if action not in ("start", "stop", "restart") or options.get("confirmed") is not True:
        raise ValueError("Container actions require confirmation")
    args = [runtime, action] + (["--time", "10"] if action in ("stop", "restart") else []) + [identifier]
    code, output, error = run(args, 30)
    if code:
        raise ValueError(error.strip() or "The container action failed")
    return {"ok": True, "message": "Container " + action + " completed"}


if __name__ == "__main__":
    try:
        boot = globals().get("SOLARA_BOOTSTRAP") or json.loads(sys.stdin.buffer.readline())
        print(json.dumps({"ok": True, "result": main(boot["action"], boot.get("options", {}))}), flush=True)
    except Exception as error:
        print(json.dumps({"ok": False, "error": str(error)}), flush=True)
        sys.exit(1)
