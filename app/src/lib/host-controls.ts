import { useCallback, useEffect, useState } from "react";

export type HostSettingsTarget = "network" | "sound" | "display" | "bluetooth" | "airplane" | "power" | "location";
export interface RadioState { available: boolean; enabled: boolean; blocked: boolean }
export interface ComputerState {
  audio: { id: string; name?: string; volume: number; muted: boolean } | null;
  displays: { id: string; name: string; value: number; kind: "wmi" | "ddc" }[];
  wifi: RadioState;
  bluetooth: RadioState;
  radioError: boolean;
  airplane: { systemManaged: boolean };
  busy: boolean;
}
export interface WifiNetwork {
  id: string; interfaceId: string; ssid: string; ssidHex: string; profile: string;
  signal: number; security: "open" | "wpa2-personal" | "windows"; connected: boolean; canConnect: boolean;
}
export interface BluetoothDevice { id: string; name: string; paired: boolean; canPair: boolean; connected: boolean }
export type HostAction =
  | { operation: "volume"; deviceId: string; value: number }
  | { operation: "mute"; deviceId: string; value: boolean }
  | { operation: "brightness"; displayId: string; value: number }
  | { operation: "wifi-radio" | "bluetooth-radio"; value: boolean }
  | { operation: "wifi-list"; scan: boolean }
  | { operation: "wifi-connect"; networkId: string; password: string; remember: boolean }
  | { operation: "wifi-disconnect"; networkId: string }
  | { operation: "bluetooth-list" }
  | { operation: "bluetooth-pair"; deviceId: string };
export type NativeResult<T> = { ok: true; value: T } | { ok: false; error: string };

const errors: Record<string, string> = {
  HOST_UNAVAILABLE: "Computer controls are available in the updated Windows desktop client.",
  HOST_TIMEOUT: "Windows did not respond in time. Refresh the computer controls before retrying.",
  HOST_BUSY: "Another computer control is busy. Wait for it to finish.",
  HOST_OPERATION_FAILED: "Windows could not complete this operation. Refresh the status or open Windows settings.",
  INVALID_HOST_REQUEST: "This computer control request is invalid.",
  AUDIO_DEVICE_CHANGED: "The audio output changed. Refresh before adjusting its volume.",
  DISPLAY_CHANGED: "The display changed. Refresh before adjusting its brightness.",
  BRIGHTNESS_FAILED: "This display did not accept the brightness change. Use its physical controls or Windows settings.",
  RADIO_UNAVAILABLE: "No compatible wireless adapter was found.",
  RADIO_PERMISSION: "Windows did not allow radio control. Use Windows settings to grant access or change it manually.",
  RADIO_HARDWARE_OFF: "The wireless adapter is disabled by hardware or Windows policy.",
  RADIO_STATE_NOT_CHANGED: "Windows accepted the request, but the wireless state did not change. Refresh and check Windows settings.",
  WIFI_PERMISSION: "Windows requires location permission to scan Wi-Fi networks. Review the permission in Windows settings.",
  WIFI_SERVICE_UNAVAILABLE: "The Windows WLAN service is not running. Open Windows Wi-Fi settings.",
  WIFI_FAILED: "Windows could not read or change the Wi-Fi connection. Refresh or open Windows Wi-Fi settings.",
  WIFI_UNAVAILABLE: "No Wi-Fi adapter is available.",
  WIFI_NETWORK_CHANGED: "The selected Wi-Fi network is no longer available. Scan again.",
  WIFI_WINDOWS_REQUIRED: "Connect to this network in Windows settings. Enterprise and unsupported security types use the Windows connection flow.",
  WIFI_PASSWORD_INVALID: "Use an 8 to 63 character Wi-Fi password, or a 64 digit hexadecimal key.",
  WIFI_CONNECT_FAILED: "The Wi-Fi connection was not confirmed. Check the password and the connection in Windows settings.",
  BLUETOOTH_DEVICE_CHANGED: "The Bluetooth device is no longer available for pairing. Refresh the device list.",
  BLUETOOTH_PAIR_FAILED: "Windows did not confirm Bluetooth pairing. Check the device and complete any Windows prompt."
};
export function hostErrorMessage(error: unknown): string {
  const code = typeof error === "string" ? error : error instanceof Error ? error.message : "";
  return errors[code] || errors.HOST_OPERATION_FAILED;
}
export async function nativeValue<T>(promise: Promise<NativeResult<T>> | undefined): Promise<T> {
  if (!promise) throw new Error(errors.HOST_UNAVAILABLE);
  let result;
  try { result = await promise; } catch { throw new Error(errors.HOST_OPERATION_FAILED); }
  if (!result.ok) throw new Error(hostErrorMessage(result.error));
  return result.value;
}

let stateRequest: Promise<ComputerState> | undefined;
function readState() {
  if (!stateRequest) stateRequest = nativeValue(window.solaraDesktop?.hostState?.()).finally(() => { stateRequest = undefined; });
  return stateRequest;
}
export function useComputerControls(active = true) {
  const [state, setState] = useState<ComputerState | null>(null), [error, setError] = useState("");
  const available = Boolean(window.solaraDesktop?.hostState && window.solaraDesktop?.hostAction);
  const refresh = useCallback(async () => {
    try { const next = await readState(); setState(next); setError(""); }
    catch (reason) { setError(reason instanceof Error ? reason.message : hostErrorMessage(reason)); }
  }, []);
  useEffect(() => {
    if (!active || !available) return;
    let disposed = false;
    const update = async () => {
      try { const next = await readState(); if (!disposed) { setState(next); setError(""); } }
      catch (reason) { if (!disposed) setError(reason instanceof Error ? reason.message : hostErrorMessage(reason)); }
    };
    void update();
    const timer = window.setInterval(() => { if (!document.hidden) void update(); }, 5000);
    const remove = window.solaraDesktop?.onHostChanged?.(() => void update());
    window.addEventListener("focus", update);
    return () => { disposed = true; window.clearInterval(timer); remove?.(); window.removeEventListener("focus", update); };
  }, [active, available]);
  return { state, error, available, refresh };
}
export async function hostAction<T = { changed: boolean }>(input: HostAction): Promise<T> {
  return nativeValue(window.solaraDesktop?.hostAction?.<T>(input));
}
export async function openComputerSettings(target: HostSettingsTarget) {
  return nativeValue(window.solaraDesktop?.openHostSettings?.(target));
}

export function useFullscreen() {
  const [fullscreen, setFullscreen] = useState(false), [error, setError] = useState("");
  const available = Boolean(window.solaraDesktop?.windowState && window.solaraDesktop?.setFullscreen);
  useEffect(() => {
    if (!available) return;
    let active = true;
    void nativeValue(window.solaraDesktop?.windowState?.()).then(value => { if (active) setFullscreen(value.fullscreen); }).catch(() => {});
    const remove = window.solaraDesktop?.onWindowChanged?.(value => setFullscreen(value.fullscreen));
    return () => { active = false; remove?.(); };
  }, [available]);
  const toggle = async () => {
    try { await nativeValue(window.solaraDesktop?.setFullscreen?.(!fullscreen)); setError(""); }
    catch (reason) { setError(reason instanceof Error ? reason.message : hostErrorMessage(reason)); }
  };
  return { fullscreen, available, toggle, error };
}
