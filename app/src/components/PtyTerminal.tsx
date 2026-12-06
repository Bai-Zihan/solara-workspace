import { getLanguage, t } from "../lib/i18n";
import { SystemMessage } from "./SystemMessage";
import { useEffect, useRef, useState } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";
import type { TerminalSession } from "../types";
import { ensureTerminal, resizeTerminal, sendTerminalInput } from "../lib/api";

function clientKey(windowId: string) {
  const key = `solara.terminal.client.${windowId}`;
  try {
    const existing = sessionStorage.getItem(key);
    if (existing) return existing;
    const created = crypto.randomUUID();
    sessionStorage.setItem(key, created);
    return created;
  } catch { return crypto.randomUUID(); }
}

function fitRenderer(terminal: Terminal, addon: FitAddon) {
  const dimensions = addon.proposeDimensions();
  if (dimensions) terminal.resize(Math.max(20, Math.min(500, dimensions.cols)), Math.max(4, Math.min(200, dimensions.rows)));
}

export function PtyTerminal({ windowId, distro, initialCwd, title, initialSessionId, active, onSession }: {
  windowId: string;
  distro: string | null;
  initialCwd?: string;
  title: string;
  initialSessionId?: string;
  active: boolean;
  onSession: (session: TerminalSession) => void;
}) {
  const language = getLanguage();
  const container = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal | null>(null);
  const fit = useRef<FitAddon | null>(null);
  const session = useRef<TerminalSession | null>(null);
  const initial = useRef({ sessionId: initialSessionId, clientKey: "" });
  if (!initial.current.clientKey) initial.current.clientKey = clientKey(windowId);
  const activeRef = useRef(active);
  const onSessionRef = useRef(onSession);
  const inputQueue = useRef(Promise.resolve());
  const [connection, setConnection] = useState("Waiting for WSL");
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [generation, setGeneration] = useState(0);
  activeRef.current = active;
  onSessionRef.current = onSession;

  useEffect(() => {
    const element = container.current;
    if (!element) return;
    const instance = new Terminal({ cursorBlink: true, disableStdin: true, fontFamily: '"Cascadia Code", "Cascadia Mono", Consolas, monospace',
      fontSize: 12.5, lineHeight: 1.22, scrollback: 5000, allowProposedApi: false,
      theme: { background: "#0c0d11", foreground: "#e3dfe7", cursor: "#cab5d6", selectionBackground: "#74558d66",
        black: "#282a36", red: "#dc929b", green: "#a3c5b6", yellow: "#dfc5a2", blue: "#91aecb",
        magenta: "#b397c7", cyan: "#8cbebd", white: "#e3dfe7", brightBlack: "#80818f" } });
    const fitAddon = new FitAddon();
    instance.loadAddon(fitAddon);
    instance.open(element);
    instance.textarea?.setAttribute("aria-label", t("Interactive WSL terminal"));
    terminal.current = instance;
    fit.current = fitAddon;
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (activeRef.current && element.clientWidth > 40 && element.clientHeight > 40) fitRenderer(instance, fitAddon);
      });
    };
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    const input = (data: string, encoding = "utf8") => {
      const current = session.current;
      if (!current || current.state !== "running") return;
      const characters = Array.from(data);
      for (let offset = 0; offset < characters.length; offset += 4096) {
        const chunk = characters.slice(offset, offset + 4096).join("");
        inputQueue.current = inputQueue.current.catch(() => {}).then(async () => {
          await sendTerminalInput(current.id, current.distro, chunk, encoding);
        }).catch(reason => setError(reason instanceof Error ? reason.message : "Unable to send input"));
      }
    };
    const dataListener = instance.onData(data => input(data));
    const binaryListener = instance.onBinary(data => input(btoa(data), "base64"));
    const resizeListener = instance.onResize(size => {
      const current = session.current;
      if (current?.state === "running" && size.cols >= 20 && size.rows >= 4) {
        void resizeTerminal(current.id, current.distro, size.cols, size.rows).catch(() => {});
      }
    });
    measure();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      dataListener.dispose(); binaryListener.dispose(); resizeListener.dispose();
      instance.dispose();
      terminal.current = null; fit.current = null;
    };
  }, []);

  useEffect(() => { terminal.current?.textarea?.setAttribute("aria-label", t("Interactive WSL terminal")); }, [language]);

  useEffect(() => {
    if (!distro) return;
    let disposed = false;
    let events: EventSource | undefined;
    setError("");
    setConnection("Connecting");
    terminal.current?.reset();
    const publish = (value: TerminalSession) => {
      session.current = value;
      onSessionRef.current(value);
      if (terminal.current) terminal.current.options.disableStdin = value.state !== "running";
    };
    ensureTerminal({ distro, clientKey: initial.current.clientKey, cwd: initialCwd, title,
      sessionId: generation === 0 ? initial.current.sessionId : undefined })
      .then(value => {
        if (disposed) return;
        publish(value);
        events = new EventSource(`/api/terminals/${value.id}/events?distro=${encodeURIComponent(distro)}`);
        events.onopen = () => {
          setError("");
          setConnection(value.state === "running" ? "Connected" : value.state);
          const renderer = terminal.current;
          if (renderer && activeRef.current) {
            if (fit.current) fitRenderer(renderer, fit.current);
            void resizeTerminal(value.id, distro, Math.max(20, renderer.cols), Math.max(4, renderer.rows)).catch(() => {});
          }
        };
        events.onmessage = message => {
          const event = JSON.parse(message.data);
          if (event.type === "data") {
            const bytes = Uint8Array.from(atob(event.data), character => character.charCodeAt(0));
            terminal.current?.write(bytes);
          } else if (event.type === "reset") terminal.current?.reset();
          else if (event.type === "notice") setError(event.message);
          else if (event.type === "cwd" && session.current) publish({ ...session.current, cwd: event.cwd });
          else if (event.type === "state") {
            publish(event.session);
            setConnection(event.session.state === "running" ? "Connected" : event.session.state);
          } else if (event.type === "exit" || event.type === "error") {
            if (event.session) publish(event.session);
            setConnection(event.type === "exit" ? `Exited (${event.code})` : "Disconnected");
            if (event.error) setError(event.error);
          }
        };
        events.onerror = () => {
          if (!disposed) {
            setConnection("Reconnecting");
            setError("Connection lost. Reconnecting automatically; start a new session if the bridge was restarted.");
          }
        };
      })
      .catch(reason => { if (!disposed) { setError(reason instanceof Error ? reason.message : "Unable to connect"); setConnection("Unavailable"); } });
    return () => { disposed = true; events?.close(); };
  }, [distro, initialCwd, title, retry, generation]);

  useEffect(() => {
    if (!active) return;
    const frame = requestAnimationFrame(() => {
      const element = container.current;
      if (element && element.clientWidth > 40 && element.clientHeight > 40 && terminal.current && fit.current) fitRenderer(terminal.current, fit.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [active]);

  function createFreshSession() {
    initial.current.clientKey = crypto.randomUUID();
    setGeneration(value => value + 1);
  }

  return <div className="pty-surface" data-session-id={session.current?.id}>
    <div className="pty-connection"><i className={connection === "Connected" ? "online" : ""} />{t(connection)}<span>Linux PTY / UTF-8</span></div>
    {error ? <div className="pty-error" role="alert"><SystemMessage text={error} /><button onClick={() => setRetry(value => value + 1)}>{t("Reconnect")}</button><button onClick={createFreshSession}>{t("New session")}</button></div> : null}
    {session.current?.state === "exited" ? <div className="pty-ended">{t("This shell has ended.")}<button onClick={createFreshSession}>{t("New session")}</button></div> : null}
    <div className="pty-host" ref={container} />
  </div>;
}
