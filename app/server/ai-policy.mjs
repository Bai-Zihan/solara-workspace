const providers = new Set(["account", "openai", "deepseek"]);
export function aiProvider(value = "account") { if (!providers.has(value)) throw new Error("Unsupported AI provider"); return value; }
export function aiModel(value = "") { if (typeof value !== "string" || value && !/^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,150}$/.test(value)) throw new Error("Invalid model name"); return value; }
export function validateApiCredential(input) {
  const provider = aiProvider(input?.provider);
  if (provider === "account") throw new Error("Account login does not accept an API key");
  const model = aiModel(input.model);
  if (input.clear === true) return { provider, model, clear: true };
  if (typeof input.apiKey !== "string" || input.apiKey.length < 8 || input.apiKey.length > 512 || /\s|[\x00-\x1f\x7f]/.test(input.apiKey)) throw new Error("Enter a valid API key without spaces");
  return { provider, model, apiKey: input.apiKey };
}
export function officialLoginUrl(value) {
  try { const url = new URL(value); return url.protocol === "https:" && ["auth.openai.com", "chatgpt.com"].includes(url.hostname) && !url.username && !url.password && !url.port; } catch { return false; }
}
export function publicAiError(value) {
  const text = String(value?.message || value || "AI operation failed");
  if (/unsupported_country_region_territory|country,? region,? or territory not supported/i.test(text)) return "服务商拒绝了当前地区的登录或请求。请核对官方支持范围，或联系官方支持；这不是缺少 API Key，创建新 Key 不能解决。";
  return text.replace(/sk-[A-Za-z0-9_-]+/g, "[redacted]").replace(/Bearer\s+[^\s]+/gi, "Bearer [redacted]").slice(0, 1500);
}
