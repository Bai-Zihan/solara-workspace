export async function resolveStartupProxy(resolveProxy, { timeoutMs = 1500, onFailure = () => {} } = {}) {
  let timer;
  try {
    return await Promise.race([
      Promise.resolve().then(() => resolveProxy("https://chatgpt.com")),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("System proxy detection timed out")), timeoutMs); })
    ]);
  } catch (error) {
    onFailure(error);
    return "DIRECT";
  } finally { clearTimeout(timer); }
}
