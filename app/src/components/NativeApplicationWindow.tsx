import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from "react";
import RFB from "@novnc/novnc";
import { activateNativeApplication, getNativeApplicationState, getNativeApplicationWindows } from "../lib/api";
import { t } from "../lib/i18n";
import { useDialog } from "../lib/useDialog";
import type { NativeAppLinkError, NativeAppSession } from "../types";
import { LauncherIcon } from "./LauncherIcon";
import { Icon } from "./Icon";
import { WindowResizeHandles, type ResizeDirection } from "./WindowResizeHandles";
import "./native-applications.css";

function ClipboardDialog({ text, onClose, onPaste }: { text: string; onClose: () => void; onPaste: (text: string) => void }) {
  const [value, setValue] = useState(text), [message, setMessage] = useState("");
  const root = useDialog(onClose);
  return <div className="file-dialog-backdrop" ref={root} onPointerDown={onClose}>
    <section className="file-dialog native-clipboard-dialog" role="dialog" aria-modal="true" aria-label={t("Application clipboard")} onPointerDown={event => event.stopPropagation()}>
      <strong>{t("Application clipboard")}</strong>
      <p>{t("Paste text here to send it to the Linux application, or copy text received from it. Clipboard access is not automatic.")}</p>
      <textarea aria-label={t("Clipboard text")} maxLength={1024 * 1024} value={value} onChange={event => setValue(event.target.value)} />
      <footer><button onClick={onClose}>{t("Cancel")}</button><button onClick={() => void navigator.clipboard.writeText(value).then(() => setMessage("Copied to clipboard"), () => setMessage("Clipboard access was denied"))}>{t("Copy")}</button><button className="primary" onClick={() => onPaste(value)}>{t("Send to application")}</button></footer>
      {message && <p role="status">{t(message)}</p>}
    </section>
  </div>;
}

export function NativeApplicationWindow({ session, minimized, maximized, focused, enabled, style, onFocus, onDragStart, onMinimize, onToggleMaximize, onResizeStart, onClose, onExited, onOpenBrowser }: {
  session: NativeAppSession; minimized: boolean; maximized: boolean; focused: boolean; enabled: boolean; style: CSSProperties;
  onFocus: () => void; onDragStart: (event: PointerEvent<HTMLElement>) => void; onMinimize: () => void; onToggleMaximize: () => void;
  onResizeStart: (direction: ResizeDirection, event: PointerEvent<HTMLElement>) => void; onClose: () => void; onExited: () => void;
  onOpenBrowser: () => void;
}) {
  const display = useRef<HTMLDivElement>(null), connection = useRef<RFB | null>(null), exited = useRef(onExited); exited.current = onExited;
  const [visible, setVisible] = useState(!document.hidden), [phase, setPhase] = useState<"connecting" | "connected" | "error">("connecting");
  const [retry, setRetry] = useState(0), [clipboard, setClipboard] = useState(false), [copied, setCopied] = useState("");
  const [windows, setWindows] = useState<{ id: string; title: string }[] | null>(null), [windowError, setWindowError] = useState(false);
  const [linkError, setLinkError] = useState<NativeAppLinkError | null>(null), [networkError, setNetworkError] = useState(false), [dismissed, setDismissed] = useState("");
  const issue = networkError ? "network" : linkError || (windowError ? "window" : session.credentialStore === "unavailable" ? "credentials" : "");
  const windowMenu = useRef<HTMLDivElement>(null);
  const focus = useRef(focused && !clipboard && !windows); focus.current = focused && !clipboard && !windows;
  const label = session.app === "firefox" ? "Firefox" : "VS Code";
  useEffect(() => { setDismissed(""); }, [issue]);
  useEffect(() => {
    if (!windows) return;
    windowMenu.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const dismiss = (event: PointerEvent | globalThis.PointerEvent) => { if (!windowMenu.current?.contains(event.target as Node)) setWindows(null); };
    const keydown = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setWindows(null); connection.current?.focus(); } };
    document.addEventListener("pointerdown", dismiss as EventListener); document.addEventListener("keydown", keydown);
    return () => { document.removeEventListener("pointerdown", dismiss as EventListener); document.removeEventListener("keydown", keydown); };
  }, [windows]);
  useEffect(() => { const changed = () => setVisible(!document.hidden); document.addEventListener("visibilitychange", changed); return () => document.removeEventListener("visibilitychange", changed); }, []);
  useEffect(() => {
    if (!display.current || minimized || !visible || !enabled) return;
    let active = true;
    setPhase("connecting");
    const url = new URL(`/api/desktop-apps/sessions/${encodeURIComponent(session.id)}/display`, window.location.href);
    url.protocol = window.location.protocol === "https:" ? "wss:" : "ws:"; url.searchParams.set("token", session.token);
    let rfb: RFB;
    try { rfb = new RFB(display.current, url.href, { credentials: { password: session.password }, shared: true }); }
    catch { setPhase("error"); display.current.replaceChildren(); return; }
    connection.current = rfb; rfb.resizeSession = true; rfb.scaleViewport = true; rfb.qualityLevel = 9; rfb.compressionLevel = 1; rfb.background = "#101014";
    rfb.addEventListener("connect", () => { if (active) { setPhase("connected"); if (focus.current) rfb.focus({ preventScroll: true }); } });
    rfb.addEventListener("disconnect", () => {
      if (!active) return;
      void getNativeApplicationState(session).then(state => { if (!active) return; if (state.state === "closed") exited.current(); else setPhase("error"); }).catch(() => { if (active) setPhase("error"); });
    });
    rfb.addEventListener("clipboard", event => { const text = (event as CustomEvent<{ text: string }>).detail?.text; if (typeof text === "string" && text.length <= 1024 * 1024) setCopied(text); });
    return () => { active = false; connection.current = null; rfb.disconnect(); };
  }, [session.id, session.token, session.password, minimized, visible, enabled, retry]);
  useEffect(() => {
    if (focus.current) connection.current?.focus({ preventScroll: true }); else if (!focused) connection.current?.blur();
  }, [focused, style.zIndex]);
  useEffect(() => {
    let active = true, pending = false;
    const check = async () => {
      if (pending || document.hidden) return;
      pending = true;
      try {
        const state = await getNativeApplicationState(session);
        if (!active) return;
        if (state.state === "closed") exited.current();
        else { setLinkError(state.linkError || null); setNetworkError(Boolean(state.networkError)); }
      }
      catch { /* A reconnect is offered without terminating the native application. */ }
      finally { pending = false; }
    };
    const timer = window.setInterval(check, 2000); return () => { active = false; clearInterval(timer); };
  }, [session.id, session.distro]);
  return <section className={`feature-window app-window native-application-window ${minimized ? "minimized" : ""} ${maximized ? "maximized" : ""} ${focused ? "focused" : ""}`} data-native-app={session.app} style={style} onPointerDown={onFocus}>
    <header className="feature-titlebar window-drag-handle" onPointerDown={event => { if (!(event.target as HTMLElement).closest("button")) onDragStart(event); }} onDoubleClick={event => { if (!(event.target as HTMLElement).closest("button")) onToggleMaximize(); }}>
      <div><LauncherIcon icon={session.app === "firefox" ? "browser" : "editor"} compact /><strong>{t(label)}</strong><small title={t("Network settings are read when this application starts. Reopen the application after changing the Windows proxy.")}>{t("Linux application")} / {t(session.network === "windows-proxy" ? "Windows proxy" : "Linux network")}</small></div>
      <div><button className="icon-button" aria-label={t("Application windows")} onClick={() => {
        if (windows) { setWindows(null); return; }
        setWindowError(false); void getNativeApplicationWindows(session).then(value => setWindows(value.windows)).catch(() => setWindowError(true));
      }}><Icon name="windows" /></button><button className="icon-button" aria-label={t("Application clipboard")} disabled={phase !== "connected"} onClick={() => setClipboard(true)}><Icon name="copy" /></button><button className="icon-button" aria-label={t("Minimize")} onClick={onMinimize}><Icon name="minimize" /></button><button className="icon-button" aria-label={t(maximized ? "Restore window" : "Maximize")} onClick={onToggleMaximize}><Icon name="maximize" /></button><button className="icon-button" aria-label={t("Close view")} onClick={onClose}><Icon name="close" /></button></div>
    </header>
    <div className="native-application-body">
      {windows && <div className="native-application-window-list" ref={windowMenu} role="dialog" aria-label={t("Application windows")}>
        <header><strong>{t("Application windows")}</strong><button aria-label={t("Close")} onClick={() => setWindows(null)}><Icon name="close" /></button></header>
        {windows.map(window => <button key={window.id} onClick={() => void activateNativeApplication(session, window.id).then(() => { setWindows(null); connection.current?.focus(); }).catch(() => setWindowError(true))}><span data-i18n-content="name">{window.title}</span></button>)}
        {!windows.length && <p>{t("No application windows are available yet.")}</p>}
      </div>}
      {issue && issue !== dismissed && <div className="native-application-window-error" role="alert"><span>{t(issue === "network" ? "The application proxy disconnected. Check the Windows proxy and reopen this Linux application." : issue === "firefox-required" ? "Install Firefox from the Solara desktop before opening web links." : issue === "open-failed" ? "Could not open this application link. Retry the link from its source application." : issue === "credentials" ? "Secure sign-in storage is unavailable in this launch mode. Use the Solara desktop client to keep VS Code signed in after restarting." : "The application session operation failed.")}</span>{issue === "firefox-required" && <button onClick={onOpenBrowser}>{t("Open Firefox")}</button>}<button onClick={() => { setWindowError(false); setDismissed(issue); }}>{t("Close")}</button></div>}
      <div className="native-application-display" ref={display} />
      {!enabled ? <div className="native-application-notice">{t("Switch back to this application's distribution to interact with it.")}</div>
        : phase !== "connected" && <div className="native-application-notice" role="status"><span>{t(phase === "connecting" ? "Connecting to the Linux application..." : "The application display disconnected. The Linux application may still be running.")}</span>{phase === "error" && <button onClick={() => setRetry(value => value + 1)}>{t("Reconnect")}</button>}</div>}
      {clipboard && <ClipboardDialog text={copied} onClose={() => setClipboard(false)} onPaste={text => { connection.current?.clipboardPasteFrom(text); setClipboard(false); connection.current?.focus(); }} />}
    </div>
    <WindowResizeHandles disabled={maximized} onResizeStart={onResizeStart} />
  </section>;
}
