import { useEffect, useRef, useState } from "react";
import { t } from "../lib/i18n";
import { getFileInfo, installDesktopApplication, openDesktopApplication } from "../lib/api";
import { recordRecentFile } from "../lib/workbench";
import type { DesktopAppLaunchResult, DesktopAppPlan, DesktopAppRequest, NativeAppSession } from "../types";
import { LauncherIcon } from "./LauncherIcon";
import { SystemMessage } from "./SystemMessage";

export function DesktopAppLauncher({ request, onClose, onOpened, onReady }: {
  request: DesktopAppRequest; onClose: () => void; onOpened: (message: string) => void; onReady: (session: NativeAppSession) => void;
}) {
  const [phase, setPhase] = useState<"opening" | "confirm" | "installing" | "error">("opening");
  const [plan, setPlan] = useState<DesktopAppPlan | null>(null), [error, setError] = useState("");
  const pending = useRef<Promise<DesktopAppLaunchResult> | null>(null), dialog = useRef<HTMLElement>(null);
  const busy = phase === "opening" || phase === "installing";
  const label = request.id === "firefox" ? "Firefox" : "VS Code";

  function complete(result: DesktopAppLaunchResult) {
    if (result.launched) {
      if (!result.session) throw new Error("The application could not start inside Solara.");
      if (result.filePath && request.id === "vscode") void getFileInfo(result.filePath, request.distro).then(file => recordRecentFile(request.distro, file)).catch(() => {});
      onReady(result.session);
      onOpened(request.id === "firefox" ? "Firefox opened inside Solara." : "Linux VS Code opened inside Solara.");
      onClose();
    } else if (result.plan) { setPlan(result.plan); setPhase("confirm"); }
    else throw new Error("The application could not be opened.");
  }

  useEffect(() => {
    let active = true;
    pending.current ??= openDesktopApplication(request.id, request.distro, request.path);
    void pending.current.then(result => { if (active) complete(result); }).catch(reason => {
      if (active) { setError(reason instanceof Error ? reason.message : "The application could not be opened."); setPhase("error"); }
    });
    return () => { active = false; };
  }, [request]);

  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const node = dialog.current;
    (node?.querySelector<HTMLButtonElement>("button:not(:disabled)") || node)?.focus();
    return () => { if (previous?.isConnected) previous.focus(); };
  }, [phase]);

  useEffect(() => {
    if (phase !== "installing") return;
    const warn = (event: BeforeUnloadEvent) => { event.preventDefault(); event.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [phase]);

  async function install() {
    if (!plan || busy) return;
    setPhase("installing"); setError("");
    try {
      await installDesktopApplication(plan);
      complete(await openDesktopApplication(request.id, request.distro, request.path));
    } catch (reason) { setError(reason instanceof Error ? reason.message : "The application could not be opened."); setPhase("error"); }
  }

  return <div className="desktop-app-backdrop">
    <section className="desktop-app-dialog" role="dialog" aria-modal="true" aria-label={t("Set up {0}", { 0: label })} ref={dialog} tabIndex={-1} onKeyDown={event => {
      if (event.key === "Escape" && !busy) { event.preventDefault(); event.stopPropagation(); onClose(); }
      if (event.key === "Tab") {
        const buttons = Array.from(dialog.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") || []);
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        event.preventDefault(); buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
      }
    }}>
      <header><LauncherIcon icon={request.id === "firefox" ? "browser" : "editor"} compact /><div><strong>{t(label)}</strong><small data-i18n-content="name">{request.distro}</small></div></header>
      {phase === "opening" && <p role="status"><i className="feature-spinner" />{t("Checking and opening the application...")}</p>}
      {phase === "installing" && <><p role="status"><i className="feature-spinner" />{t("Downloading and installing. Keep Solara and WSL running.")}</p><small>{t("This may take several minutes. Existing projects and application settings are not replaced.")}</small></>}
      {phase === "confirm" && plan && <>
        <h3>{t("Set up {0} inside Solara?", { 0: label })}</h3>
        <p>{t("Solara uses the Linux application in a private display session. Windows applications and their profiles are not changed.")}</p>
        <p>{t(plan.packages?.includes("firefox") ? "Solara will verify Mozilla's signing key, add its official APT repository, and install Firefox and required Linux dependencies." : plan.packages?.includes("code") ? "Solara will download Microsoft's official Debian package, verify its SHA-256 checksum, and install it with its update repository and required Linux dependencies." : "Install the private Linux display components needed to show this application inside Solara.")}</p>
        {Boolean(plan.packages?.length) && <code data-i18n-content="name">{plan.packages!.join(", ")}</code>}
        <p className="desktop-app-notice">{t("The native application UI appears inside Solara. Application sandboxes and workspace trust prompts remain enabled.")}</p>
        {request.path && <code data-i18n-content="path">{request.path}</code>}
      </>}
      {phase === "error" && <p className="desktop-app-error" role="alert"><SystemMessage text={error} /></p>}
      <footer>
        <button disabled={busy} onClick={onClose}>{t(phase === "confirm" ? "Not now" : "Close")}</button>
        {phase === "confirm" && <button className="primary" onClick={() => void install()}>{t("Install and open")}</button>}
      </footer>
    </section>
  </div>;
}
