export function createCachedLoader(loader, ttlMs) {
  let value;
  let expiresAt = 0;
  let pending = null;

  const load = () => {
    if (pending) return pending;
    if (Date.now() < expiresAt) return Promise.resolve(value);
    const request = Promise.resolve().then(loader).then((nextValue) => {
      if (pending === request) {
        value = nextValue;
        expiresAt = Date.now() + ttlMs;
      }
      return nextValue;
    }).finally(() => {
      if (pending === request) pending = null;
    });
    pending = request;
    return request;
  };

  load.invalidate = () => {
    expiresAt = 0;
    pending = null;
    value = undefined;
  };
  return load;
}
