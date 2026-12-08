import { randomUUID } from "node:crypto";

const failure = "Secure application sign-in storage is unavailable. Your existing data was not replaced.";

export function createApplicationKeyringClient(parent, { timeoutMs = 10000 } = {}) {
  const pending = new Map();
  let closed = false;
  const receive = event => {
    const message = event.data;
    if (message?.type !== "native-keyring-result" || !pending.has(message.id)) return;
    const request = pending.get(message.id); pending.delete(message.id); clearTimeout(request.timer);
    if (message.error || typeof message.password !== "string" || !/^[a-f0-9]{64}$/.test(message.password)) request.reject(new Error(failure));
    else request.resolve(message.password);
  };
  parent?.on("message", receive);
  return {
    password(distro) {
      if (closed) return Promise.reject(new Error(failure));
      if (!parent) return Promise.resolve(null);
      if (typeof distro !== "string" || !distro || distro.length > 120 || /[\x00-\x1f]/.test(distro) || pending.size >= 8) return Promise.reject(new Error(failure));
      return new Promise((resolve, reject) => {
        const id = randomUUID(), timer = setTimeout(() => { pending.delete(id); reject(new Error(failure)); }, timeoutMs);
        pending.set(id, { resolve, reject, timer });
        try { parent.postMessage({ type: "native-keyring-request", id, distro }); }
        catch { clearTimeout(timer); pending.delete(id); reject(new Error(failure)); }
      });
    },
    dispose() {
      closed = true; parent?.removeListener("message", receive);
      for (const request of pending.values()) { clearTimeout(request.timer); request.reject(new Error(failure)); }
      pending.clear();
    }
  };
}
