import { useEffect, useRef, useState } from "react";
import { t } from "../lib/i18n";
import { hostAction, openComputerSettings, useComputerControls, useFullscreen } from "../lib/host-controls";
import type { BluetoothDevice, HostSettingsTarget, WifiNetwork } from "../lib/host-controls";
import { Icon } from "./Icon";
import { SystemMessage } from "./SystemMessage";

function LevelControl({ label, icon, value, minimum = 0, disabled, detail, onCommit }: {
  label: string; icon: "volume" | "muted" | "sun"; value: number; minimum?: number; disabled: boolean;
  detail?: string; onCommit: (value: number) => void;
}) {
  const [draft, setDraft] = useState<number | null>(null);
  const desired = useRef<number | null>(null), sent = useRef<number | null>(null), dragging = useRef(false);
  useEffect(() => { if (!disabled && !dragging.current) { setDraft(null); desired.current = null; sent.current = null; } }, [value, disabled]);
  function commit() {
    dragging.current = false;
    const next = desired.current;
    if (next === null || next === value || next === sent.current || disabled) return;
    sent.current = next; onCommit(next);
  }
  return <label className="computer-level">
    <Icon name={icon} />
    <span><span><strong>{t(label)}</strong><output>{draft ?? value}%</output></span>
      <input type="range" aria-label={t(label)} min={minimum} max="100" step="1" value={draft ?? value} disabled={disabled}
        onPointerDown={() => { dragging.current = true; }}
        onChange={event => { const next = Number(event.target.value); desired.current = next; setDraft(next); }}
        onPointerUp={commit} onPointerCancel={() => { dragging.current = false; setDraft(null); desired.current = null; }}
        onKeyUp={event => { if (["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(event.key)) commit(); }}
        onBlur={commit} />
      {detail && <small>{t(detail)}</small>}
    </span>
  </label>;
}

export function ComputerControls({ compact = false, initialSection = "audio", onOpenSettings, active = true }: {
  compact?: boolean; initialSection?: "network" | "audio" | "power";
  onOpenSettings?: () => void; active?: boolean;
}) {
  const computer = useComputerControls(active), full = useFullscreen();
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const [expanded, setExpanded] = useState<"wifi" | "bluetooth" | null>(compact ? initialSection === "network" ? "wifi" : null : "wifi");
  const [networks, setNetworks] = useState<WifiNetwork[]>([]), [devices, setDevices] = useState<BluetoothDevice[]>([]);
  const [selected, setSelected] = useState<WifiNetwork | null>(null), [password, setPassword] = useState(""), [remember, setRemember] = useState(true);
  const [displayId, setDisplayId] = useState("");
  const requested = useRef({ wifi: false, bluetooth: false });
  const state = computer.state, disabled = busy || Boolean(state?.busy) || !computer.available;
  const display = state?.displays.find(item => item.id === displayId) || state?.displays[0];

  async function perform(action: () => Promise<void>) {
    if (disabled) return;
    setBusy(true); setMessage("");
    try { await action(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "Windows could not complete this operation. Refresh the status or open Windows settings."); }
    finally { await computer.refresh(); setBusy(false); }
  }
  async function loadNetworks(scan: boolean) {
    const value = await hostAction<{ networks: WifiNetwork[] }>({ operation: "wifi-list", scan }); setNetworks(value.networks);
  }
  async function loadBluetooth() {
    const value = await hostAction<{ devices: BluetoothDevice[] }>({ operation: "bluetooth-list" }); setDevices(value.devices);
  }
  useEffect(() => {
    if (!active || disabled || !state) return;
    if (expanded === "wifi" && state.wifi.enabled && !requested.current.wifi) {
      requested.current.wifi = true; void perform(() => loadNetworks(true));
    }
    if (expanded === "bluetooth" && state.bluetooth.enabled && !requested.current.bluetooth) {
      requested.current.bluetooth = true; void perform(loadBluetooth);
    }
  }, [active, expanded, disabled, state]);
  useEffect(() => {
    if (state?.wifi.enabled === false) { setSelected(null); setPassword(""); setNetworks([]); requested.current.wifi = false; }
    if (state?.bluetooth.enabled === false) { setDevices([]); requested.current.bluetooth = false; }
  }, [state?.wifi.enabled, state?.bluetooth.enabled]);

  function openSettings(target: HostSettingsTarget) {
    void perform(async () => {
      await openComputerSettings(target);
      setMessage(target === "airplane"
        ? "Airplane mode is managed by Windows. Complete the change in the Windows panel; wireless states refresh when you return."
        : "Windows settings opened.");
    });
  }
  function toggleRadio(kind: "wifi" | "bluetooth") {
    const radio = state?.[kind]; if (!radio?.available || radio.blocked) return;
    if (radio.enabled && !window.confirm(t(kind === "wifi" ? "Turn off Wi-Fi? This may interrupt network connections." : "Turn off Bluetooth? Connected devices may disconnect."))) return;
    void perform(async () => { await hostAction({ operation: kind === "wifi" ? "wifi-radio" : "bluetooth-radio", value: !radio.enabled }); });
  }
  function connect() {
    if (!selected || !window.confirm(t("Connect to {0}? This may interrupt network connections.", { 0: selected.ssid }))) return;
    const network = selected, secret = password; setPassword("");
    void perform(async () => {
      setMessage("Connecting to Wi-Fi...");
      const result = await hostAction<{ connected: boolean; remembered: boolean }>({ operation: "wifi-connect", networkId: network.id, password: secret, remember });
      setSelected(null); await loadNetworks(false);
      setMessage(remember && !result.remembered ? "Connected, but Windows did not save this network profile." : "Wi-Fi connection confirmed.");
    });
  }

  return <section className={`computer-controls ${compact ? "compact" : ""}`} aria-label={t("Computer controls")}>
    <div className="computer-controls-heading">
      <div><strong>{t(compact ? "Quick settings" : "Computer controls")}</strong><small>{t("Windows host hardware, not WSL virtual devices")}</small></div>
      <button className="icon-button" onClick={() => { void computer.refresh(); if (expanded === "wifi") void perform(() => loadNetworks(true)); if (expanded === "bluetooth") void perform(loadBluetooth); }} disabled={disabled} aria-label={t("Refresh computer controls")}><Icon name="refresh" /></button>
    </div>
    {!computer.available && <p className="computer-notice">{t("Computer controls are available in the updated Windows desktop client.")}</p>}
    {computer.available && !state && !computer.error && <p className="computer-notice" role="status">{t("Reading computer controls...")}</p>}
    {computer.error && <p className="computer-notice" role="alert"><SystemMessage text={computer.error} /></p>}
    <div className="computer-radio-grid">
      {(["wifi", "bluetooth"] as const).map(kind => {
        const radio = state?.[kind], label = kind === "wifi" ? "Wi-Fi" : "Bluetooth";
        return <div className={`computer-radio ${radio?.enabled ? "enabled" : ""}`} key={kind}>
          <button disabled={disabled || !radio?.available || radio.blocked} aria-label={t(kind === "wifi" ? "Wi-Fi radio" : "Bluetooth radio")} aria-pressed={radio?.enabled ?? false} onClick={() => toggleRadio(kind)}>
            <Icon name={kind === "wifi" ? "wifi" : "bluetooth"} /><span><strong>{t(label)}</strong><small>{t(!radio?.available ? state ? "Unavailable" : "Reading..." : radio.blocked ? "Blocked by Windows" : radio.enabled ? "On" : "Off")}</small></span>
          </button>
          <button disabled={disabled || !radio?.available || !radio.enabled} aria-label={t(kind === "wifi" ? "Show Wi-Fi networks" : "Show Bluetooth devices")} aria-expanded={expanded === kind} onClick={() => setExpanded(current => current === kind ? null : kind)}><Icon name="chevron" /></button>
        </div>;
      })}
      <div className="computer-radio system-managed"><button disabled={disabled} onClick={() => openSettings("airplane")}><Icon name="airplane" /><span><strong>{t("Airplane mode")}</strong><small>{t("Windows control")}</small></span><Icon name="chevron" /></button></div>
    </div>
    <div className="computer-levels">
      <div className="computer-audio-heading"><small data-i18n-content="name">{state?.audio?.name || t("Default audio output")}</small><button disabled={disabled || !state?.audio} aria-label={t(state?.audio?.muted ? "Unmute audio" : "Mute audio")} aria-pressed={state?.audio?.muted ?? false} onClick={() => { if (state?.audio) void perform(async () => { await hostAction({ operation: "mute", deviceId: state.audio!.id, value: !state.audio!.muted }); }); }}><Icon name={state?.audio?.muted ? "muted" : "volume"} />{t(state?.audio?.muted ? "Unmute" : "Mute")}</button></div>
      <LevelControl label="Volume" icon={state?.audio?.muted ? "muted" : "volume"} value={state?.audio?.volume ?? 0} disabled={disabled || !state?.audio} detail={state && !state.audio ? "No audio output is available." : undefined} onCommit={value => { if (state?.audio) void perform(async () => { await hostAction({ operation: "volume", deviceId: state.audio!.id, value }); }); }} />
      {state && state.displays.length > 1 && <select aria-label={t("Display for brightness")} disabled={disabled} value={display?.id || ""} onChange={event => setDisplayId(event.target.value)}>{state.displays.map(item => <option key={item.id} value={item.id}>{item.kind === "wmi" ? t("Built-in display") : item.name}</option>)}</select>}
      <LevelControl label="Brightness" icon="sun" minimum={5} value={display?.value ?? 5} disabled={disabled || !display} detail={display ? display.kind === "wmi" ? "Built-in display" : display.name : state ? "This display does not expose brightness control. Use its physical controls or Windows display settings." : undefined} onCommit={value => { if (display) void perform(async () => { await hostAction({ operation: "brightness", displayId: display.id, value }); }); }} />
    </div>
    {expanded === "wifi" && state?.wifi.enabled && <div className="computer-device-panel">
      <div className="computer-device-heading"><strong>{t("Wi-Fi networks")}</strong><button disabled={disabled} onClick={() => void perform(() => loadNetworks(true))}>{t("Scan again")}</button></div>
      <div className="computer-device-list">
        {networks.map(network => <div className="computer-device-row" key={network.id}>
          <button className={network.connected ? "connected" : ""} disabled={disabled || network.connected} onClick={() => { setSelected(network); setPassword(""); }} aria-pressed={selected?.id === network.id}>
            <Icon name="wifi" /><span><strong data-i18n-content="name">{network.ssid}</strong><small>{network.connected ? t("Connected") : network.profile ? t("Saved network") : t(network.security === "open" ? "Open network" : "Secured network")} · {network.signal}%</small></span>
          </button>
          {network.connected && <button disabled={disabled} onClick={() => { if (window.confirm(t("Disconnect Wi-Fi? This may interrupt network connections."))) void perform(async () => { await hostAction({ operation: "wifi-disconnect", networkId: network.id }); await loadNetworks(false); }); }}>{t("Disconnect")}</button>}
        </div>)}
        {!networks.length && <p className="computer-notice">{t(busy ? "Scanning Wi-Fi networks..." : "No visible Wi-Fi networks. Scan again or open Windows settings.")}</p>}
      </div>
      {selected && <form className="computer-network-form" onSubmit={event => { event.preventDefault(); connect(); }}>
        <strong>{t("Connect to {0}", { 0: selected.ssid })}</strong>
        {selected.security === "open" && <p>{t("This is an unsecured network. Other people may be able to see unencrypted traffic.")}</p>}
        {!selected.canConnect ? <><p>{t("Connect to this network in Windows settings. Enterprise and unsupported security types use the Windows connection flow.")}</p><button type="button" disabled={disabled} onClick={() => openSettings("network")}>{t("Open Windows Wi-Fi settings")}</button></> : <>
          {!selected.profile && selected.security !== "open" && <label>{t("Wi-Fi password")}<input type="password" aria-label={t("Wi-Fi password")} autoComplete="off" value={password} minLength={8} maxLength={64} disabled={disabled} onChange={event => setPassword(event.target.value)} /></label>}
          {!selected.profile && <label className="computer-checkbox"><input type="checkbox" checked={remember} disabled={disabled} onChange={event => setRemember(event.target.checked)} />{t("Remember this network in Windows")}</label>}
          <small>{t("Passwords are sent only to Windows and are not stored in Solara or its logs.")}</small>
          <button type="submit" disabled={disabled || !selected.profile && selected.security !== "open" && password.length < 8}>{t("Connect")}</button>
        </>}
        <button type="button" disabled={disabled} onClick={() => { setSelected(null); setPassword(""); }}>{t("Cancel")}</button>
      </form>}
    </div>}
    {expanded === "bluetooth" && state?.bluetooth.enabled && <div className="computer-device-panel">
      <div className="computer-device-heading"><strong>{t("Bluetooth devices")}</strong><button disabled={disabled} onClick={() => void perform(loadBluetooth)}>{t("Refresh")}</button></div>
      <p className="computer-notice">{t("Devices known to Windows. Discover new devices using the Windows pairing flow.")}</p>
      <div className="computer-device-list">{devices.map(device => <div className="computer-device-row" key={device.id}>
        <span><Icon name="bluetooth" /><span><strong data-i18n-content="name">{device.name}</strong><small>{t(device.connected ? "Connected" : device.paired ? "Paired" : "Ready to pair")}</small></span></span>
        {device.paired ? <button disabled={disabled} onClick={() => openSettings("bluetooth")}>{t("Manage connection")}</button> : <button disabled={disabled || !device.canPair} onClick={() => void perform(async () => { setMessage("Complete Bluetooth pairing in the Windows dialog."); await hostAction({ operation: "bluetooth-pair", deviceId: device.id }); await loadBluetooth(); setMessage("Device paired. Windows manages its connection profile."); })}>{t("Pair")}</button>}
      </div>)}{!devices.length && <p className="computer-notice">{t("No Bluetooth devices found. Make the device discoverable, refresh, or pair it in Windows.")}</p>}</div>
      <button className="computer-system-link" disabled={disabled} onClick={() => openSettings("bluetooth")}>{t("Pair or connect another device in Windows")}</button>
    </div>}
    {message && <p className="computer-notice" role="status"><SystemMessage text={message} kind="status" /></p>}
    <div className="computer-settings-links">
      <button disabled={disabled} onClick={() => openSettings("network")}>{t("Wi-Fi settings")}</button>
      <button disabled={disabled} onClick={() => openSettings("sound")}>{t("Sound settings")}</button>
      <button disabled={disabled} onClick={() => openSettings("display")}>{t("Display settings")}</button>
      <button disabled={disabled} onClick={() => openSettings("power")}>{t("Power settings")}</button>
      {message.includes("location permission") && <button disabled={disabled} onClick={() => openSettings("location")}>{t("Review Windows location permission")}</button>}
    </div>
    <div className="computer-controls-footer">
      {onOpenSettings && <button onClick={onOpenSettings}><Icon name="settings" />{t("All computer settings")}</button>}
      <button disabled={!full.available} onClick={() => void full.toggle()}><Icon name={full.fullscreen ? "fullscreen-exit" : "fullscreen"} />{t(full.fullscreen ? "Exit fullscreen" : "Enter fullscreen")}</button>
    </div>
    {!compact && <p className="computer-notice">{t("F11 exits fullscreen. Computer controls remain available in the top bar.")}</p>}
    {full.error && <p className="computer-notice" role="alert"><SystemMessage text={full.error} /></p>}
  </section>;
}
