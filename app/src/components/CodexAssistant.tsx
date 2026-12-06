import { t } from "../lib/i18n";
import { useCallback, useEffect, useRef, useState } from "react";
import { aiApprove, aiEvents, aiHistory, aiLogin, aiStart, aiStatus, aiStop, aiTurn } from "../lib/ai";
import type { AiApproval, AiChat, AiItem, AiProviderId, AiStatus, AssistantRequest, StatusPayload } from "../types";
import { DirectoryPicker } from "./DirectoryPicker";
import { Icon } from "./Icon";
import { SystemMessage } from "./SystemMessage";
import "./assistant.css";

const labels: Record<AiProviderId, string> = { account: "Codex / ChatGPT 账号", openai: "OpenAI API", deepseek: "DeepSeek API" };
const stateLabel: Record<AiChat["state"], string> = { idle: "等待你的下一条消息", starting: "正在启动任务", running: "Codex 正在处理", approval: "等待你的确认", failed: "任务未完成", interrupted: "任务已停止" };
function message(error: unknown) {
  const text = error instanceof Error ? error.message : "";
  if (/地区/.test(text) && /拒绝|不支持|不受支持/.test(text)) return text;
  if (/unsupported_country_region_territory|country,? region,? or territory not supported/i.test(text)) return "官方服务拒绝了当前地区的请求，请核对官方支持范围或联系官方支持。不是缺少 Key，创建 API Key 也不能解决这个错误。";
  if (/API key|API credentials/i.test(text)) return "请在登录面板填写有效的 API Key。密钥不会写进对话或前端存储。";
  if (/timed out|network|connect|fetch/i.test(text)) return "连接未完成，请检查网络或登录状态后重试。已有对话不会因此删除。";
  if (/consent/i.test(text)) return "请先确认所选项目内容可以发送给当前服务商。";
  if (/original project/i.test(text)) return "请先选择这条历史对话原来的项目文件夹。";
  return text || "操作未完成，请重试";
}
function Item({ item }: { item: AiItem }) {
  if (item.type === "command") return <details className="ai-tool"><summary><Icon name="terminal" /><strong>{t("Command execution")}</strong><span>{item.status === "completed" ? t("Exit code {0}", { 0: item.exitCode ?? "—" }) : item.status === "declined" ? t("Declined") : t("Execution record")}</span></summary><code>{item.command}</code>{item.cwd && <small>{item.cwd}</small>}<pre>{item.output || t("No output yet")}</pre></details>;
  if (item.type === "files") return <details className="ai-tool"><summary><Icon name="document" /><strong>{t("File changes")}</strong><span>{t(item.status || "Unknown")}</span></summary>{item.changes?.map(change => <div key={change.path}><strong>{change.path}</strong><pre data-i18n-content="raw">{change.diff || t("No diff available")}</pre></div>)}</details>;
  return <article className={`ai-message ${item.type}`}><small>{item.type === "user" ? t("You") : item.type === "notice" ? t("Permission notice") : "Codex"}</small><div data-i18n-content={item.type === "notice" ? undefined : item.type === "user" ? "user" : "ai"}>{item.text ? item.type === "notice" ? <SystemMessage text={item.text} kind="status" /> : item.text : t("Receiving reply...")}</div></article>;
}
function Approval({ approval, chat, onDone, onError }: { approval: AiApproval; chat: AiChat; onDone: () => void; onError: (error: unknown) => void }) {
  const [busy, setBusy] = useState(false), [answers, setAnswers] = useState<Record<string, string>>({});
  async function decide(accept?: boolean) {
    setBusy(true);
    try { await aiApprove(chat.id, chat.distro, approval.id, accept, approval.type === "input" ? answers : undefined); onDone(); }
    catch (error) { onError(error); } finally { setBusy(false); }
  }
  return <section className="ai-approval" aria-label={t("Assistant approval request")}><header><Icon name="shield" /><strong>{approval.type === "input" ? t("More information needed") : approval.type === "files" ? t("Approve file changes") : t("Approve additional execution permissions")}</strong></header>
    {approval.reason && <p>{approval.reason}</p>}{approval.command && <pre>{approval.command}</pre>}{approval.cwd && <code>{approval.cwd}</code>}
    {approval.type !== "input" && <p>{t("Approve this request only. It may require permissions outside the project sandbox. Review the full command and target; approval does not undo existing changes.")}</p>}
    {approval.type === "files" && <p>{t("Expand File changes above to review the diff. Decline if you do not agree.")}</p>}
    {approval.questions?.map(question => <label className="ai-question" key={question.id}><strong>{question.header}</strong><span>{question.question}</span>{question.options?.length ? <select aria-label={question.header} value={answers[question.id] || ""} onChange={event => setAnswers(current => ({ ...current, [question.id]: event.target.value }))}><option value="">{t("Choose an answer")}</option>{question.options.map(option => <option key={option.label} value={option.label}>{option.label} · {option.description}</option>)}</select> : null}<input aria-label={t("{0}: additional answer", { 0: question.header })} placeholder={t("You can also enter your own answer")} value={answers[question.id] || ""} onChange={event => setAnswers(current => ({ ...current, [question.id]: event.target.value }))} /></label>)}
    <footer>{approval.type === "input" ? <button disabled={busy || approval.questions?.some(question => !answers[question.id]?.trim())} onClick={() => void decide()}>{t("Submit answer")}</button> : <><button disabled={busy} onClick={() => void decide(false)}>{t("Decline")}</button><button className="primary" disabled={busy || chat.mode !== "write"} onClick={() => void decide(true)}>{t("Approve once")}</button></>}</footer>
  </section>;
}

export function CodexAssistant({ status: system, request, onOpenFiles }: { status: StatusPayload | null; request?: AssistantRequest; onOpenFiles: (path: string) => void }) {
  const distro = system?.wsl.defaultDistro;
  const [provider, setProvider] = useState<AiProviderId>("account"), [connection, setConnection] = useState<AiStatus | null>(null);
  const [path, setPath] = useState(request?.cwd || "~"), [model, setModel] = useState("");
  const [mode, setMode] = useState<"read" | "write">("read"), [consent, setConsent] = useState(false);
  const [key, setKey] = useState(""), [remember, setRemember] = useState(false), [canRemember, setCanRemember] = useState(false);
  const [login, setLogin] = useState<{ loginId?: string; authUrl?: string; verificationUrl?: string; userCode?: string } | null>(null);
  const [chat, setChat] = useState<AiChat | null>(null), [input, setInput] = useState(request?.prompt || "");
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), [loading, setLoading] = useState(false), [picker, setPicker] = useState(false), [reconnecting, setReconnecting] = useState(false);
  const [history, setHistory] = useState<{ id: string; title: string; cwd: string }[]>([]);
  const [resumeTarget, setResumeTarget] = useState<{ id: string; title: string; cwd: string } | null>(null);
  const messages = useRef<HTMLDivElement>(null), follow = useRef(true), statusVersion = useRef(0), selectedProvider = useRef(provider);
  selectedProvider.current = provider;
  const running = Boolean(chat && ["starting", "running", "approval"].includes(chat.state));
  const ready = Boolean(connection?.provider === provider && (provider === "account" ? connection.account : connection.configured));
  const readStatus = useCallback(async () => {
    if (!distro) return;
    const version = ++statusVersion.current;
    setLoading(true);
    try { const value = await aiStatus(distro, provider); if (version !== statusVersion.current || selectedProvider.current !== provider) return; setConnection(value); if (provider === "account" && value.account) setLogin(null); if (value.login?.error) { setLogin(null); setError(value.login.error); } }
    catch (reason) { if (version === statusVersion.current) setError(message(reason)); } finally { if (version === statusVersion.current) setLoading(false); }
  }, [distro, provider]);
  const readHistory = useCallback(async () => {
    if (!distro || !ready) { setHistory([]); return; }
    try { const value = await aiHistory(distro, provider); if (selectedProvider.current === provider) setHistory(value.entries); } catch (reason) { if (selectedProvider.current === provider) setError(message(reason)); }
  }, [distro, provider, ready]);
  useEffect(() => { let active = true; setConnection(null); setError(""); void readStatus();
    window.solaraDesktop?.aiSettings().then(value => { if (active) setCanRemember(value.canRemember); }).catch(() => {});
    return () => { active = false; };
  }, [readStatus]);
  useEffect(() => { void readHistory(); }, [readHistory, chat?.state]);
  useEffect(() => { if (!login) return; const timer = setInterval(() => void readStatus(), 3000); return () => clearInterval(timer); }, [Boolean(login), readStatus]);
  useEffect(() => { if (!chat?.id || !distro) return; return aiEvents(chat.id, distro, value => setChat(current => current?.id === value.id && value.version >= current.version ? value : current), setReconnecting); }, [chat?.id, distro]);
  useEffect(() => { if (follow.current && messages.current) messages.current.scrollTop = messages.current.scrollHeight; }, [chat]);
  async function act(action: () => Promise<void>) { setBusy(true); setError(""); try { await action(); } catch (reason) { setError(message(reason)); } finally { setBusy(false); } }
  async function changeProvider(value: AiProviderId) {
    if (running && !window.confirm(t("Stop the current assistant task and switch sign-in method? Existing file changes will not be undone."))) return;
    await act(async () => {
      if (chat && running) await aiStop(chat.id, chat.distro);
      if (login?.loginId && distro) await aiLogin(distro, "cancel", login.loginId).catch(() => {});
      setChat(null); setResumeTarget(null); setConnection(null); setKey(""); setConsent(false); setProvider(value); setModel(value === "deepseek" ? "deepseek-flash" : ""); setLogin(null); setHistory([]);
    });
  }
  async function create(resume: { id: string; cwd: string } | undefined = resumeTarget || undefined) {
    if (!distro) throw new Error("请先连接 WSL");
    const value = await aiStart({ distro, provider, path: resume?.cwd || path, model, mode, consent, ...(resume ? { resume: resume.id } : {}) });
    follow.current = true; setChat(value); setPath(value.cwd); setMode(value.mode); setResumeTarget(null); return value;
  }
  function newConversation() {
    if (input.trim() && !window.confirm(t("Start a new conversation and discard the unsent draft? The previous conversation remains in history."))) return;
    setChat(null); setResumeTarget(null); setMode("read"); setInput(""); setError("");
  }
  function selectHistory(item: { id: string; title: string; cwd: string }) {
    if (chat?.id === item.id) return;
    if (input.trim() && !window.confirm(t("Open this conversation and discard the unsent draft?"))) return;
    setConsent(consent && path === item.cwd);
    setPath(item.cwd); setChat(null); setResumeTarget(item); setMode("read"); setInput(""); setError("");
  }
  function selectProject(value: string) {
    setPath(value); setChat(null); setResumeTarget(null); setMode("read"); setConsent(false);
  }
  async function send() {
    if (!distro || !ready || busy || !input.trim() || running || !chat && !consent) return;
    const text = input;
    await act(async () => { const current = chat || await create(); await aiTurn(current.id, distro, text); setInput(""); });
  }
  if (!distro) return <div className="feature-state"><Icon name="box" /><strong>{t("Connect a WSL distribution first")}</strong></div>;
  return <div className="codex-assistant">
    <aside className="ai-sidebar"><header><span><Icon name="spark" /></span><div><strong>{t("Codex work assistant")}</strong><small>{t("Understand and work on projects in real WSL")}</small></div></header>
      <label>{t("Sign-in method")}<select aria-label={t("AI sign-in method")} value={provider} disabled={busy} onChange={event => void changeProvider(event.target.value as AiProviderId)}><option value="account">{t("Codex / ChatGPT account")}</option><option value="openai">OpenAI API</option><option value="deepseek">DeepSeek API</option></select></label>
      <section className="ai-login-panel">
        {provider === "account" ? <>{connection?.account ? <><span className="ai-connected">{t("Account connected")}</span><strong>{connection.account.email || t("Codex account")}</strong><small>{connection.account.planType || t("Account allowance")}</small><button disabled={busy || running} onClick={() => void act(async () => { await aiLogin(distro, "logout"); await readStatus(); setChat(null); })}>{t("Sign out of this client")}</button></> : <><p>{t("Use your Codex / ChatGPT account without an API key. First authorize on the official page; Solara never asks for your account password.")}</p><button className="primary" disabled={busy || loading || Boolean(login)} onClick={() => void act(async () => setLogin(await aiLogin(distro, "browser")))}>{t("Sign in to Codex")}</button><button disabled={busy || loading || Boolean(login)} onClick={() => void act(async () => setLogin(await aiLogin(distro, "start")))}>{t("Use a device code instead")}</button></>}
          {login && <div className="ai-device-login"><strong>{t("Waiting for official authorization")}</strong>{login.userCode && <code>{login.userCode}</code>}<button onClick={() => void act(async () => { const url = login.authUrl || login.verificationUrl; if (!url) return; if (!window.solaraDesktop?.openLogin) throw new Error("请在官方授权页面完成登录：" + url); await window.solaraDesktop.openLogin(url); })}>{t("Open official authorization page")}</button>{login.verificationUrl && <small>{login.verificationUrl}</small>}<button disabled={busy} onClick={() => void act(async () => { await aiLogin(distro, "cancel", login.loginId); setLogin(null); })}>{t("Cancel sign-in")}</button><small>{t("Updates automatically after authorization; Windows Codex credentials are not copied. If the official page reports an unsupported region, cancel and check official availability or contact support. A different key will not fix a region restriction.")}</small></div>}
        </> : <>
          <p>{t(labels[provider])}{t(" keys are used only with that provider. API usage is billed separately. DeepSeek connects through the Codex Responses protocol.")}</p>
          {connection?.configured && <span className="ai-connected">{t("API key configured")}</span>}
          <input type="password" aria-label={t("API key")} placeholder={t("Enter your API key here")} autoComplete="new-password" spellCheck={false} value={key} onChange={event => setKey(event.target.value)} disabled={busy || running} />
          <label className="ai-check"><input type="checkbox" checked={remember} disabled={!canRemember || busy} onChange={event => setRemember(event.target.checked)} />{t("Remember key (Windows encryption)")}</label>
          <small>{t("Leave unchecked for session-only use. The key is never written to projects, chats or localStorage.")}</small>
          <button className="primary" disabled={busy || running || !key.trim() || !window.solaraDesktop?.configureAi} onClick={() => void act(async () => {
            if (!window.solaraDesktop) return;
            await window.solaraDesktop.configureAi({ provider, apiKey: key.trim(), model, remember }); setKey(""); setChat(null); setConnection(null); setConsent(false); await readStatus();
          })}>{t("Apply API key")}</button>
          {connection?.configured && <button disabled={busy || running} onClick={() => void act(async () => {
            if (!window.solaraDesktop) return;
            await window.solaraDesktop.configureAi({ provider, clear: true, model }); setChat(null); setConnection(null); setHistory([]); setConsent(false); await readStatus();
          })}>{t("Clear this API key")}</button>}
          {!window.solaraDesktop?.configureAi && <small>{t("Configure credentials in the Solara desktop client.")}</small>}
        </>}
      </section>
      <label>{t("Model (applies to new conversations)")}<input aria-label={t("AI model")} list="solara-ai-models" placeholder={provider === "account" ? t("Use the default model available to this account") : t("Leave blank for the Codex default model")} value={model} disabled={busy || running} onChange={event => setModel(event.target.value)} /><datalist id="solara-ai-models">{connection?.models.map(value => <option key={value.id} value={value.id}>{value.name}</option>)}</datalist></label>
      <div className="ai-history-title"><strong>{t("Conversations for this sign-in method")}</strong><button disabled={busy || !ready} onClick={() => void readHistory()} aria-label={t("Refresh conversation history")}><Icon name="refresh" /></button></div>
      <div className="ai-history">{history.map(item => <button key={item.id} className={chat?.id === item.id || resumeTarget?.id === item.id ? "active" : ""} disabled={busy || running} title={item.cwd} onClick={() => selectHistory(item)}><strong>{item.title}</strong><small>{item.cwd}</small></button>)}{!history.length && <small>{t("After sign-in, conversations are stored in this client's WSL Codex profile.")}</small>}</div>
    </aside>
    <main className="ai-workspace"><header className="ai-project"><div><small>{distro}{t("· Project context")}</small><strong title={chat?.cwd || path}>{chat?.cwd || path}</strong></div><button disabled={busy || running} onClick={() => setPicker(true)}><Icon name="folder" />{t("Choose project")}</button>{connection?.solaraPath && <button disabled={busy || running} onClick={() => selectProject(connection.solaraPath!)}>{t("Solara source")}</button>}<button disabled={busy || running} onClick={newConversation}>{t("New conversation")}</button></header>
      {!chat && <section className="ai-project-setup">
        {resumeTarget && <div className="ai-resume-setup"><div><strong>{t("Continue:")}{resumeTarget.title}</strong><small>{t("The original project is selected. Confirm permissions and sharing consent before restoring the conversation.")}</small></div><button className="primary" disabled={busy || !ready || !consent} onClick={() => void act(async () => { await create(); })}>{t("Restore conversation")}</button></div>}
        <label className="ai-check"><input type="checkbox" checked={mode === "write"} disabled={busy} onChange={event => setMode(event.target.checked ? "write" : "read")} />{t("Allow changes to the selected project")}</label><span>{mode === "read" ? t("Read-only by default. No additional write or execution permissions are granted.") : t("May edit project files; additional permissions require individual approval. Back up important files first.")}</span><label className="ai-check"><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />{t("Allow conversation and assistant-read project content to be sent to")}{" "}{t(labels[provider])}</label><details><summary>{t("Advanced: enter a Linux project path")}</summary><input aria-label={t("AI project path")} value={path} onChange={event => selectProject(event.target.value)} /></details></section>}
      {chat && <div className="ai-chat-status"><span><i className={running ? "busy" : ""} />{t(stateLabel[chat.state])}</span><small>{chat.mode === "write" ? t("Project editing mode") : t("Read-only mode")}</small><button onClick={() => onOpenFiles(chat.cwd)}>{t("Open project files")}</button>{running && <button disabled={busy} onClick={() => void act(async () => { await aiStop(chat.id, distro); })}>{t("Stop task")}</button>}</div>}
      {loading && !connection && <p className="ai-state"><i className="feature-spinner" />{t("Connecting to Codex in WSL; first-time setup may take a moment...")}</p>}
      {(error || chat?.error) && <div className="ai-error" role="alert"><SystemMessage text={error || chat?.error || ""} /><button onClick={() => { setError(""); void readStatus(); }}>{t("Refresh sign-in status")}</button></div>}
      {reconnecting && <p className="ai-state">{t("Restoring the task connection. Do not send the request again...")}</p>}
      <div className="ai-messages" ref={messages} onScroll={event => { const element = event.currentTarget; follow.current = element.scrollHeight - element.scrollTop - element.clientHeight < 160; }}>
        {!chat?.items.length && <section className="ai-welcome"><span><Icon name="spark" /></span><small>{t("YOUR WSL, WITH CONTEXT")}</small><h2>{t("Start by understanding the project")}</h2><p>{t("Choose a project, sign in, then describe your goal. I can explain code, investigate errors, run checks and edit files when permitted.")}</p><div>{["先阅读 README 和项目结构，说明这个项目如何运行，不要修改文件", "检查当前项目的运行环境，指出缺少的依赖", "帮我定位报错，先说明原因和计划再修改"].map(text => <button key={text} onClick={() => setInput(t(text))}>{t(text)}<Icon name="arrow-right" /></button>)}</div><small>{t("Does not scan your entire home by default or take over other terminals or databases.")}</small></section>}
        {chat?.items.map(item => <Item key={item.id} item={item} />)}
        {chat?.diff && <details className="ai-tool"><summary><Icon name="document" /><strong>{t("Changes in this turn")}</strong></summary><pre>{chat.diff}</pre></details>}
        {chat?.approvals.map(approval => <Approval key={approval.id} approval={approval} chat={chat} onDone={() => setError("")} onError={reason => setError(message(reason))} />)}
      </div>
      <form className="ai-composer" onSubmit={event => { event.preventDefault(); void send(); }}><textarea aria-label={t("Message to Codex")} placeholder={running ? t("Draft your next message here; send it after the current task finishes...") : ready ? t("Describe your goal, for example: help check why this project will not start...") : t("Sign in or enter an API key on the left first")} value={input} onChange={event => setInput(event.target.value)} disabled={busy} onKeyDown={event => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(); } }} /><button className="primary" disabled={busy || running || !ready || !input.trim() || !chat && !consent}><Icon name="send" />{busy ? t("Processing") : t("Send")}</button><small>{running ? t("Drafts are not sent automatically · Stop task interrupts the current work") : t("Enter to send · Shift+Enter for a new line · Handle passwords and API keys only in the sign-in panel")}</small></form>
    </main>
    {picker && <DirectoryPicker distro={distro} initialPath={path} onClose={() => setPicker(false)} onChoose={value => { selectProject(value); setPicker(false); }} />}
  </div>;
}
