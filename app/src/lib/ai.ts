import type { AiChat, AiProviderId, AiStatus } from "../types";

async function request<T>(url: string, body?: object): Promise<T> {
  const response = await fetch("/api/ai/" + url, body ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) } : undefined);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || "Assistant request failed");
  return result;
}
export const aiStatus = (distro: string, provider: AiProviderId) => request<AiStatus>("status?" + new URLSearchParams({ distro, provider }));
export const aiLogin = (distro: string, action: string, loginId?: string) => request<{ loginId?: string; authUrl?: string; verificationUrl?: string; userCode?: string }>("login", { distro, action, loginId });
export const aiHistory = (distro: string, provider: AiProviderId) => request<{ entries: { id: string; title: string; cwd: string; updatedAt: number }[] }>("conversations?" + new URLSearchParams({ distro, provider }));
export const aiStart = (input: { distro: string; provider: AiProviderId; path: string; mode: "read" | "write"; model: string; consent: boolean; resume?: string }) => request<AiChat>("conversations", input);
export const aiTurn = (id: string, distro: string, text: string) => request("conversations/" + encodeURIComponent(id) + "/turn", { distro, text });
export const aiStop = (id: string, distro: string) => request("conversations/" + encodeURIComponent(id) + "/stop", { distro });
export const aiApprove = (id: string, distro: string, approvalId: string, accept?: boolean, answers?: Record<string, string>) => request("conversations/" + encodeURIComponent(id) + "/approval", { distro, approvalId, accept, answers });
export function aiEvents(id: string, distro: string, receive: (chat: AiChat) => void, reconnect: (lost: boolean) => void) {
  const stream = new EventSource("/api/ai/conversations/" + encodeURIComponent(id) + "/events?" + new URLSearchParams({ distro }));
  stream.onmessage = event => { try { receive(JSON.parse(event.data)); reconnect(false); } catch {} };
  stream.onerror = () => reconnect(true);
  return () => stream.close();
}
