import base64
from collections import deque
import json
import os
import selectors
import signal
import socket
import sys


WINDOW_BYTES = 128 * 1024


def main():
    selector = selectors.DefaultSelector()
    output, output_bytes = deque(), 0
    # Keep stdin readable while a busy WSL stdout pipe drains.
    os.set_blocking(sys.stdout.fileno(), False)

    def emit(value):
        nonlocal output_bytes
        data = (json.dumps(value) + "\n").encode("utf-8")
        output_bytes += len(data)
        if output_bytes > 16 * 1024 * 1024:
            raise ValueError("Proxy output limit exceeded")
        if not output:
            selector.register(sys.stdout.fileno(), selectors.EVENT_WRITE, "output")
        output.append(data)

    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    listener.listen(32)
    listener.setblocking(False)
    selector.register(listener, selectors.EVENT_READ, "listener")
    selector.register(sys.stdin.fileno(), selectors.EVENT_READ, "input")
    clients, sequence, buffer = {}, 0, b""

    def close(identifier, notify=True):
        state = clients.pop(identifier, None)
        if state:
            try:
                selector.unregister(state["socket"])
            except KeyError:
                pass
            state["socket"].close()
            if notify:
                emit({"event": "close", "id": identifier})

    def update(identifier):
        state = clients.get(identifier)
        if not state:
            return
        if state["remote_end"] and not state["out"] and not state["write_closed"]:
            try:
                state["socket"].shutdown(socket.SHUT_WR)
            except OSError:
                pass
            state["write_closed"] = True
        if state["read_closed"] and state["write_closed"]:
            close(identifier)
            return
        readable = state["connected"] and state["inflight"] < WINDOW_BYTES and not state["read_closed"]
        events = (selectors.EVENT_READ if readable else 0) | (selectors.EVENT_WRITE if state["out"] else 0)
        try:
            selector.unregister(state["socket"])
        except KeyError:
            pass
        if events:
            selector.register(state["socket"], events, identifier)

    try:
        emit({"event": "ready", "port": listener.getsockname()[1]})
        while True:
            for key, events in selector.select():
                if key.data == "output":
                    try:
                        count = os.write(sys.stdout.fileno(), output[0])
                    except BlockingIOError:
                        continue
                    output_bytes -= count
                    if count < len(output[0]):
                        output[0] = output[0][count:]
                    else:
                        output.popleft()
                    if not output:
                        selector.unregister(sys.stdout.fileno())
                elif key.data == "listener":
                    client, _ = listener.accept()
                    if len(clients) >= 64:
                        client.close()
                        continue
                    client.setblocking(False)
                    sequence += 1
                    clients[sequence] = {"socket": client, "connected": False, "inflight": 0, "read_closed": False, "write_closed": False, "remote_end": False, "out": bytearray()}
                    emit({"event": "open", "id": sequence})
                elif key.data == "input":
                    data = os.read(sys.stdin.fileno(), 65536)
                    if not data:
                        return
                    buffer += data
                    while b"\n" in buffer:
                        line, buffer = buffer.split(b"\n", 1)
                        if len(line) > 65536:
                            return
                        command = json.loads(line)
                        if not isinstance(command, dict) or type(command.get("id")) is not int:
                            return
                        identifier, event = command["id"], command.get("event")
                        state = clients.get(identifier)
                        if not state:
                            continue
                        if event == "connected":
                            state["connected"] = True
                        elif event == "data":
                            value = command.get("data", "")
                            if not isinstance(value, str) or len(value) > 22000:
                                return
                            decoded = base64.b64decode(value, validate=True)
                            if not decoded or len(decoded) > 16384:
                                return
                            state["out"].extend(decoded)
                            if len(state["out"]) > 512 * 1024:
                                close(identifier)
                                continue
                        elif event == "credit":
                            count = command.get("bytes")
                            if type(count) is not int or not 0 < count <= state["inflight"]:
                                return
                            state["inflight"] -= count
                        elif event == "end":
                            state["remote_end"] = True
                        elif event == "close":
                            state["read_closed"] = state["remote_end"] = True
                        else:
                            return
                        update(identifier)
                    if len(buffer) > 65536:
                        return
                else:
                    identifier = key.data
                    state = clients.get(identifier)
                    if not state:
                        continue
                    try:
                        if events & selectors.EVENT_READ:
                            data = state["socket"].recv(16384)
                            if data:
                                state["inflight"] += len(data)
                                emit({"event": "data", "id": identifier, "data": base64.b64encode(data).decode("ascii")})
                            else:
                                state["read_closed"] = True
                                emit({"event": "end", "id": identifier})
                        if events & selectors.EVENT_WRITE and state["out"]:
                            count = state["socket"].send(state["out"])
                            del state["out"][:count]
                            if count:
                                emit({"event": "credit", "id": identifier, "bytes": count})
                        update(identifier)
                    except BlockingIOError:
                        pass
                    except OSError:
                        close(identifier)
    finally:
        for identifier in list(clients):
            close(identifier, notify=False)
        listener.close()
        selector.close()


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    main()
