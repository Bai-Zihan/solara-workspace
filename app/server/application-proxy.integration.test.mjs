import assert from "node:assert/strict";
import { createServer } from "node:net";
import { once } from "node:events";
import { createHash } from "node:crypto";
import test from "node:test";
import { ApplicationProxy } from "./application-proxy.mjs";
import { callLinuxHelper } from "./runtime.mjs";

test("real WSL relay preserves large concurrent binary transfers, credits and EOF without a LAN listener", { skip: process.env.SOLARA_TEST_WSL !== "1", timeout: 60000 }, async t => {
  const sockets = new Set();
  const server = createServer(socket => { sockets.add(socket); socket.once("close", () => sockets.delete(socket)); socket.on("error", () => {}); socket.pipe(socket); }); server.listen(0, "127.0.0.1"); await once(server, "listening");
  const proxy = new ApplicationProxy(process.env.SOLARA_TEST_DISTRO || "Ubuntu", { host: "127.0.0.1", port: server.address().port });
  t.after(async () => { proxy.dispose(); for (const socket of sockets) socket.destroy(); await new Promise(resolve => server.close(resolve)); });
  await proxy.ready;
  const source = `import concurrent.futures,hashlib,json,socket,threading
options=SOLARA_BOOTSTRAP['options']
payload=bytes(range(256))*8192
def check(index):
    with socket.create_connection(('127.0.0.1', options['port']), timeout=20) as connection:
        def write():
            connection.sendall(payload)
            connection.shutdown(socket.SHUT_WR)
        writer=threading.Thread(target=write); writer.start()
        digest=hashlib.sha256(); count=0
        while True:
            data=connection.recv(65536)
            if not data: break
            count+=len(data); digest.update(data)
        writer.join(timeout=5)
        return {'bytes':count,'hash':digest.hexdigest(),'writerDone':not writer.is_alive()}
with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
    values=list(pool.map(check,range(4)))
print(json.dumps({'ok':True,'result':values}))`;
  const result = await callLinuxHelper(process.env.SOLARA_TEST_DISTRO || "Ubuntu", "test", { port: proxy.port }, source, { timeoutMs: 55000 });
  const payload = Buffer.alloc(256 * 8192); for (let index = 0; index < payload.length; index++) payload[index] = index % 256;
  const hash = createHash("sha256").update(payload).digest("hex");
  for (const entry of result) { assert.equal(entry.bytes, payload.length); assert.equal(entry.hash, hash); assert.equal(entry.writerDone, true); }
});
