"""Linux-side PTY and detached jobs. Uses only the Python standard library."""

import base64
import errno
import fcntl
import json
import os
import pathlib
import pty
import re
import select
import signal
import struct
import subprocess
import sys
import termios
import time
import uuid


JOB_ID = re.compile(r"^[a-f0-9-]{36}$")
LOG_LIMIT = 8 * 1024 * 1024
BOOT_ID = pathlib.Path("/proc/sys/kernel/random/boot_id").read_text().strip()


def emit(value):
    print(json.dumps(value, ensure_ascii=True), flush=True)


def process_info(pid):
    try:
        root = pathlib.Path("/proc") / str(int(pid))
        raw = (root / "stat").read_text()
        end = raw.rfind(")")
        fields = raw[end + 2:].split()
        if root.stat().st_uid != os.getuid():
            return None
        command = (root / "cmdline").read_bytes().replace(b"\0", b" ").decode("utf-8", "replace").strip()
        return {
            "pid": int(pid), "parentPid": int(fields[1]), "group": int(fields[2]),
            "state": fields[0], "startTicks": fields[19],
            "identity": BOOT_ID + ":" + fields[19],
            "cpuSeconds": (int(fields[11]) + int(fields[12])) / os.sysconf("SC_CLK_TCK"),
            "memoryBytes": max(0, int(fields[21])) * os.sysconf("SC_PAGE_SIZE"),
            "name": raw[raw.find("(") + 1:end], "command": command[:2048],
        }
    except (OSError, ValueError, TypeError, IndexError):
        return None


def live_process(pid, identity):
    info = process_info(pid)
    return info if info and info["identity"] == identity and info["state"] not in ("Z", "X") else None


def directory(value):
    path = os.path.realpath(os.path.expanduser(value or "~"))
    if not os.path.isdir(path):
        raise ValueError("Working directory does not exist: " + path)
    return path


def shell_command(command):
    return ["/bin/bash", "-lc", command]


def terminal(options):
    cwd = directory(options.get("cwd"))
    cols = max(20, min(500, int(options.get("cols", 100))))
    rows = max(4, min(200, int(options.get("rows", 28))))
    pid, master = pty.fork()
    if pid == 0:
        os.chdir(cwd)
        os.environ.update(TERM="xterm-256color", COLORTERM="truecolor")
        shell = os.environ.get("SHELL", "/bin/bash")
        os.execvpe(shell, [shell, "-l", "-i"], os.environ)
    fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
    os.set_blocking(master, False)
    identity = process_info(pid)
    emit({"type": "ready", "pid": pid, "identity": identity["identity"] if identity else "", "cwd": cwd})
    buffer = b""
    pending_write = bytearray()
    foreground = pid
    last_cwd = cwd
    ended = False
    exit_status = None

    def terminate():
        targets = {}
        for group in {pid, os.tcgetpgrp(master)}:
            if group > 1 and group != os.getpgrp():
                info = process_info(group)
                if info:
                    targets[group] = info["identity"]
                try:
                    os.killpg(group, signal.SIGHUP)
                except ProcessLookupError:
                    pass
        return targets

    def stop_handler(_number, _frame):
        nonlocal ended
        ended = True

    signal.signal(signal.SIGTERM, stop_handler)
    signal.signal(signal.SIGHUP, stop_handler)
    try:
        while not ended:
            readers, writers, _ = select.select([master, 0], [master] if pending_write else [], [], 0.3)
            if master in writers:
                try:
                    count = os.write(master, pending_write[:16384])
                    del pending_write[:count]
                except BlockingIOError:
                    pass
            if master in readers:
                try:
                    data = os.read(master, 16384)
                except OSError as error:
                    if error.errno == errno.EIO:
                        break
                    raise
                if not data:
                    break
                emit({"type": "data", "data": base64.b64encode(data).decode("ascii")})
            if 0 in readers:
                data = os.read(0, 65536)
                if not data:
                    break
                buffer += data
                while b"\n" in buffer:
                    line, buffer = buffer.split(b"\n", 1)
                    message = json.loads(line)
                    if message["type"] in ("input", "command"):
                        if message["type"] == "command" and os.tcgetpgrp(master) != pid:
                            emit({"type": "notice", "message": "A foreground program owns this terminal. Use its input directly, or interrupt it before sending a shell command."})
                            continue
                        content = base64.b64decode(message["data"])
                        if content == b"\x03":
                            pending_write.clear()
                        if len(pending_write) + len(content) <= 1024 * 1024:
                            pending_write.extend(content)
                        else:
                            emit({"type": "notice", "message": "Terminal input queue is full. Wait for the program to read input before pasting more."})
                    elif message["type"] == "resize":
                        fcntl.ioctl(master, termios.TIOCSWINSZ, struct.pack("HHHH", message["rows"], message["cols"], 0, 0))
                    elif message["type"] == "end":
                        ended = True
            try:
                current = os.readlink("/proc/%d/cwd" % pid)
                if current != last_cwd:
                    last_cwd = current
                    emit({"type": "cwd", "cwd": current})
            except OSError:
                pass
            current_foreground = os.tcgetpgrp(master)
            if foreground != current_foreground:
                foreground = current_foreground
                emit({"type": "foreground", "busy": foreground != pid})
            waited, status = os.waitpid(pid, os.WNOHANG)
            if waited:
                exit_status = status
                # Drain the PTY before publishing the exit event.
                while select.select([master], [], [], 0)[0]:
                    try:
                        data = os.read(master, 16384)
                    except OSError:
                        break
                    if not data:
                        break
                    emit({"type": "data", "data": base64.b64encode(data).decode("ascii")})
                break
    finally:
        if exit_status is None:
            targets = {}
            try:
                targets = terminate()
            except OSError:
                pass
            deadline = time.monotonic() + 2
            while time.monotonic() < deadline:
                if exit_status is None:
                    try:
                        waited, status = os.waitpid(pid, os.WNOHANG)
                        if waited:
                            exit_status = status
                    except ChildProcessError:
                        break
                if exit_status is not None and not any(live_process(group, identity) for group, identity in targets.items()):
                    break
                time.sleep(0.05)
            for group, identity in targets.items():
                if live_process(group, identity):
                    try:
                        os.killpg(group, signal.SIGKILL)
                    except ProcessLookupError:
                        pass
            if exit_status is None:
                try:
                    os.killpg(pid, signal.SIGKILL)
                    _, exit_status = os.waitpid(pid, 0)
                except (ProcessLookupError, ChildProcessError):
                    pass
        os.close(master)
        emit({"type": "exit", "code": os.waitstatus_to_exitcode(exit_status) if exit_status is not None else -1})


def state_directory(options, create=False):
    root = pathlib.Path(options.get("stateDirectory") or os.path.join(os.path.expanduser("~"), ".local", "state", "solara", "jobs"))
    if create:
        root.mkdir(mode=0o700, parents=True, exist_ok=True)
    return root


def job_paths(options):
    job_id = options.get("id", "")
    if not JOB_ID.fullmatch(job_id):
        raise ValueError("Invalid job id")
    root = state_directory(options)
    return root / (job_id + ".json"), root / (job_id + ".log"), root / (job_id + ".cancel")


def save_job(meta, record):
    temporary = meta.with_suffix(".%d.tmp" % os.getpid())
    with open(temporary, "w", encoding="utf-8") as stream:
        os.chmod(temporary, 0o600)
        json.dump(record, stream)
    os.replace(temporary, meta)


def read_job(meta, reconcile=True):
    record = json.loads(meta.read_text())
    if reconcile and record["state"] in ("starting", "running"):
        supervisor = live_process(record.get("supervisorPid", 0), record.get("supervisorIdentity", ""))
        worker = live_process(record.get("pid", 0), record.get("identity", ""))
        if not supervisor and not worker and time.time() - record["createdAt"] / 1000 > 5:
            record.update(state="interrupted", finishedAt=int(time.time() * 1000))
    return record


def supervise_job(meta, log, cancel, record):
    worker = None
    try:
        info = process_info(os.getpid())
        record.update(supervisorPid=os.getpid(), supervisorIdentity=info["identity"])
        worker = subprocess.Popen(shell_command(record["command"]), cwd=record["cwd"],
                                  stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                                  stderr=subprocess.STDOUT, start_new_session=True)
        info = process_info(worker.pid)
        record.update(pid=worker.pid, identity=info["identity"] if info else "", state="running", startedAt=int(time.time() * 1000))
        save_job(meta, record)
        with open(log, "w+b", buffering=0) as output:
            os.chmod(log, 0o600)
            while True:
                ready, _, _ = select.select([worker.stdout], [], [], 0.5)
                if ready:
                    data = os.read(worker.stdout.fileno(), 16384)
                    if not data:
                        break
                    if output.tell() + len(data) > LOG_LIMIT:
                        output.seek(-LOG_LIMIT // 2, os.SEEK_END)
                        tail = output.read()
                        output.seek(0)
                        output.truncate()
                        output.write(b"[Solara: older log output trimmed]\n" + tail)
                        record["logTrimmed"] = True
                    output.write(data)
                elif worker.poll() is not None:
                    break
            code = worker.wait()
        record.update(state="cancelled" if cancel.exists() else "succeeded" if code == 0 else "failed",
                      exitCode=code, finishedAt=int(time.time() * 1000))
    except BaseException as error:
        record.update(state="failed", error=str(error), finishedAt=int(time.time() * 1000))
        if worker and worker.poll() is None:
            try:
                os.killpg(worker.pid, signal.SIGTERM)
            except ProcessLookupError:
                pass
    finally:
        save_job(meta, record)


def start_job(options):
    command = options.get("command", "")
    if not isinstance(command, str) or not command.strip() or len(command) > 16384:
        raise ValueError("A command of up to 16384 characters is required")
    root = state_directory(options, True)
    records = list_jobs(options)
    if sum(record["state"] in ("running", "starting") for record in records) >= 20:
        raise ValueError("At most 20 background tasks may run at once")
    job_id = str(uuid.uuid4())
    meta, log, cancel = job_paths({**options, "id": job_id})
    record = {"id": job_id, "title": str(options.get("title") or command.splitlines()[0])[:100],
              "command": command, "cwd": directory(options.get("cwd")), "state": "starting",
              "createdAt": int(time.time() * 1000), "pid": None, "exitCode": None}
    save_job(meta, record)
    # The detached supervisor owns logs and exit status after the bridge disconnects.
    pid = os.fork()
    if pid:
        os.waitpid(pid, 0)
        return record
    os.setsid()
    if os.fork():
        os._exit(0)
    with open(os.devnull, "r+b", buffering=0) as null:
        for descriptor in (0, 1, 2):
            os.dup2(null.fileno(), descriptor)
    supervise_job(meta, log, cancel, record)
    os._exit(0)


def list_jobs(options):
    records = []
    for meta in state_directory(options).glob("*.json"):
        try:
            records.append(read_job(meta))
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            continue
    return sorted(records, key=lambda item: (item["state"] in ("running", "starting"), item["createdAt"]), reverse=True)[:200]


def stop_job(options):
    meta, _, cancel = job_paths(options)
    record = read_job(meta)
    worker = live_process(record.get("pid", 0), record.get("identity", ""))
    if not worker or worker["group"] != worker["pid"]:
        if record["state"] == "starting":
            raise ValueError("Task is still starting; retry in a moment")
        raise ValueError("Task has already ended")
    cancel.touch(mode=0o600)
    os.killpg(worker["pid"], signal.SIGKILL if options.get("signal") == "KILL" else signal.SIGTERM)
    return {"ok": True}


def job_log(options):
    meta, log, _ = job_paths(options)
    record = read_job(meta)
    text = ""
    if log.exists():
        with open(log, "rb") as source:
            source.seek(max(0, log.stat().st_size - 128 * 1024))
            text = source.read(128 * 1024).decode("utf-8", "replace")
    return {"job": record, "text": text}


def list_processes():
    result = []
    now = float(pathlib.Path("/proc/uptime").read_text().split()[0])
    for item in pathlib.Path("/proc").iterdir():
        if item.name.isdigit():
            info = process_info(int(item.name))
            if info:
                info["elapsedSeconds"] = max(0, now - int(info["startTicks"]) / os.sysconf("SC_CLK_TCK"))
                result.append(info)
    return result


def signal_process(options):
    pid = int(options["pid"])
    protected = {1, os.getpid()}
    current = process_info(os.getpid())
    while current and current["parentPid"] > 1:
        protected.add(current["parentPid"])
        current = process_info(current["parentPid"])
    if pid in protected:
        raise ValueError("This system or bridge process is protected")
    info = live_process(pid, options.get("identity", ""))
    if not info:
        raise ValueError("Process ended or its identity changed; refresh the list")
    os.kill(pid, signal.SIGKILL if options.get("signal") == "KILL" else signal.SIGTERM)
    return {"ok": True}


def main(action, options):
    if action == "terminal":
        terminal(options)
        return
    handlers = {"job-start": start_job, "jobs": list_jobs, "job-stop": stop_job,
                "job-log": job_log, "process-signal": signal_process,
                "overview": lambda args: {"jobs": list_jobs(args), "processes": list_processes()},
                "processes": lambda _options: list_processes()}
    if action not in handlers:
        raise ValueError("Unknown runtime action")
    emit({"ok": True, "result": handlers[action](options)})


if __name__ == "__main__":
    try:
        bootstrap = globals().get("SOLARA_BOOTSTRAP")
        if bootstrap is None:
            bootstrap = json.loads(sys.stdin.buffer.readline())
        main(bootstrap["action"], bootstrap.get("options", {}))
    except Exception as error:
        emit({"type": "error", "ok": False, "error": str(error)})
        sys.exit(1)
