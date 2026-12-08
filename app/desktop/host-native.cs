using System;
using System.Collections.Generic;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Xml;
using System.IO;

namespace Solara.Host {
    public sealed class AudioInfo {
        public string id;
        public string name;
        public int volume;
        public bool muted;
    }
    public sealed class DisplayInfo {
        public string id;
        public string name;
        public int value;
        public string kind = "ddc";
    }
    public sealed class WifiNetwork {
        public string id;
        public string interfaceId;
        public string ssid;
        public string ssidHex;
        public string profile;
        public int signal;
        public string security;
        public bool connected;
        public bool canConnect;
    }
    public sealed class WifiConnection {
        public bool connected;
        public bool remembered;
    }

    [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class DeviceEnumerator {}
    [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDeviceEnumerator {
        [PreserveSig] int EnumAudioEndpoints(int flow, uint mask, out IntPtr devices);
        [PreserveSig] int GetDefaultAudioEndpoint(int flow, int role, out IMMDevice device);
    }
    [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IMMDevice {
        [PreserveSig] int Activate(ref Guid iid, uint context, IntPtr activation, [MarshalAs(UnmanagedType.IUnknown)] out object result);
        [PreserveSig] int OpenPropertyStore(uint access, out IPropertyStore store);
        [PreserveSig] int GetId([MarshalAs(UnmanagedType.LPWStr)] out string id);
        [PreserveSig] int GetState(out uint state);
    }
    [StructLayout(LayoutKind.Sequential)] struct PropertyKey { public Guid format; public uint id; }
    [StructLayout(LayoutKind.Explicit, Size = 24)] struct PropertyValue { [FieldOffset(0)] public ushort type; [FieldOffset(8)] public IntPtr pointer; }
    [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IPropertyStore {
        [PreserveSig] int GetCount(out uint count);
        [PreserveSig] int GetAt(uint index, out PropertyKey key);
        [PreserveSig] int GetValue(ref PropertyKey key, out PropertyValue value);
    }
    [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IAudioEndpointVolume {
        [PreserveSig] int RegisterControlChangeNotify(IntPtr callback);
        [PreserveSig] int UnregisterControlChangeNotify(IntPtr callback);
        [PreserveSig] int GetChannelCount(out uint count);
        [PreserveSig] int SetMasterVolumeLevel(float level, ref Guid context);
        [PreserveSig] int SetMasterVolumeLevelScalar(float level, ref Guid context);
        [PreserveSig] int GetMasterVolumeLevel(out float level);
        [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
        [PreserveSig] int SetChannelVolumeLevel(uint channel, float level, ref Guid context);
        [PreserveSig] int SetChannelVolumeLevelScalar(uint channel, float level, ref Guid context);
        [PreserveSig] int GetChannelVolumeLevel(uint channel, out float level);
        [PreserveSig] int GetChannelVolumeLevelScalar(uint channel, out float level);
        [PreserveSig] int SetMute([MarshalAs(UnmanagedType.Bool)] bool muted, ref Guid context);
        [PreserveSig] int GetMute([MarshalAs(UnmanagedType.Bool)] out bool muted);
    }

    public static class Native {
        static readonly Guid VolumeInterface = new Guid("5CDF2C82-841E-4546-9722-0CF74078229A");
        [DllImport("ole32.dll")] static extern int PropVariantClear(ref PropertyValue value);
        static void Check(int result) { Marshal.ThrowExceptionForHR(result); }
        static void Release(object value) { if (value != null && Marshal.IsComObject(value)) Marshal.ReleaseComObject(value); }
        static string AudioName(IMMDevice device) {
            IPropertyStore store = null; var value = new PropertyValue();
            try {
                Check(device.OpenPropertyStore(0, out store));
                var key = new PropertyKey { format = new Guid("A45C254E-DF1C-4EFD-8020-67D146A850E0"), id = 14 };
                Check(store.GetValue(ref key, out value));
                return value.type == 31 && value.pointer != IntPtr.Zero ? Marshal.PtrToStringUni(value.pointer) : "";
            } catch { return ""; }
            finally { PropVariantClear(ref value); Release(store); }
        }
        static T WithAudio<T>(Func<string, IMMDevice, IAudioEndpointVolume, T> operation) {
            object enumerator = null, endpoint = null;
            IMMDevice device = null;
            try {
                enumerator = new DeviceEnumerator();
                Check(((IMMDeviceEnumerator)enumerator).GetDefaultAudioEndpoint(0, 0, out device));
                string id; Check(device.GetId(out id));
                Guid iid = VolumeInterface;
                Check(device.Activate(ref iid, 23, IntPtr.Zero, out endpoint));
                return operation(id, device, (IAudioEndpointVolume)endpoint);
            } finally { Release(endpoint); Release(device); Release(enumerator); }
        }
        public static AudioInfo Audio() {
            return WithAudio((id, device, volume) => {
                float level; bool muted;
                Check(volume.GetMasterVolumeLevelScalar(out level)); Check(volume.GetMute(out muted));
                return new AudioInfo { id = id, name = AudioName(device), volume = (int)Math.Round(level * 100), muted = muted };
            });
        }
        public static void SetVolume(string expectedId, int value) {
            if (value < 0 || value > 100) throw new Exception("INVALID_HOST_REQUEST");
            WithAudio((id, device, volume) => {
                if (id != expectedId) throw new Exception("AUDIO_DEVICE_CHANGED");
                Guid context = Guid.Empty; Check(volume.SetMasterVolumeLevelScalar(value / 100f, ref context)); return true;
            });
        }
        public static void SetMuted(string expectedId, bool muted) {
            WithAudio((id, device, volume) => {
                if (id != expectedId) throw new Exception("AUDIO_DEVICE_CHANGED");
                Guid context = Guid.Empty; Check(volume.SetMute(muted, ref context)); return true;
            });
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct PhysicalMonitor { public IntPtr handle; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 128)] public string name; }
        [StructLayout(LayoutKind.Sequential)] struct Rect { public int left, top, right, bottom; }
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct MonitorInfo { public int size; public Rect monitor, work; public uint flags; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)] public string device; }
        delegate bool MonitorCallback(IntPtr monitor, IntPtr dc, ref Rect rect, IntPtr data);
        [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonitorCallback callback, IntPtr data);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo info);
        [DllImport("dxva2.dll")] static extern bool GetNumberOfPhysicalMonitorsFromHMONITOR(IntPtr monitor, out uint count);
        [DllImport("dxva2.dll", CharSet = CharSet.Unicode)] static extern bool GetPhysicalMonitorsFromHMONITOR(IntPtr monitor, uint count, [Out] PhysicalMonitor[] monitors);
        [DllImport("dxva2.dll")] static extern bool DestroyPhysicalMonitors(uint count, PhysicalMonitor[] monitors);
        [DllImport("dxva2.dll")] static extern bool GetMonitorBrightness(IntPtr monitor, out uint minimum, out uint current, out uint maximum);
        [DllImport("dxva2.dll")] static extern bool SetMonitorBrightness(IntPtr monitor, uint value);
        static List<DisplayInfo> Displays(string selected, int? value) {
            var result = new List<DisplayInfo>(); bool changed = false; Exception failure = null;
            MonitorCallback callback = delegate(IntPtr monitor, IntPtr dc, ref Rect rect, IntPtr data) {
                uint count; if (!GetNumberOfPhysicalMonitorsFromHMONITOR(monitor, out count) || count == 0 || count > 16) return true;
                var info = new MonitorInfo { size = Marshal.SizeOf(typeof(MonitorInfo)) };
                if (!GetMonitorInfo(monitor, ref info)) return true;
                var physical = new PhysicalMonitor[count];
                if (!GetPhysicalMonitorsFromHMONITOR(monitor, count, physical)) return true;
                try {
                    for (int i = 0; i < physical.Length; i++) {
                        uint min, current, max;
                        if (!GetMonitorBrightness(physical[i].handle, out min, out current, out max) || max <= min) continue;
                        string id = "ddc:" + info.device + ":" + i;
                        if (selected == id && value.HasValue) {
                            uint target = min + (uint)Math.Round((max - min) * value.Value / 100d);
                            if (!SetMonitorBrightness(physical[i].handle, target)) throw new Exception("BRIGHTNESS_FAILED");
                            if (!GetMonitorBrightness(physical[i].handle, out min, out current, out max) || max <= min) throw new Exception("BRIGHTNESS_FAILED");
                            changed = true;
                        }
                        result.Add(new DisplayInfo { id = id, name = physical[i].name, value = (int)Math.Round((current - min) * 100d / (max - min)) });
                    }
                } catch (Exception error) { failure = error; return false; }
                finally { DestroyPhysicalMonitors(count, physical); }
                return true;
            };
            EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, callback, IntPtr.Zero); GC.KeepAlive(callback);
            if (failure != null) throw failure;
            if (selected != null && !changed) throw new Exception("DISPLAY_CHANGED");
            return result;
        }
        public static DisplayInfo[] Brightness() { return Displays(null, null).ToArray(); }
        public static void SetBrightness(string id, int value) {
            if (value < 5 || value > 100) throw new Exception("INVALID_HOST_REQUEST");
            Displays(id, value);
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct WlanInterface { public Guid guid; [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string description; public uint state; }
        [StructLayout(LayoutKind.Sequential)]
        struct Ssid { public uint length; [MarshalAs(UnmanagedType.ByValArray, SizeConst = 32)] public byte[] bytes; }
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct AvailableNetwork {
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 256)] public string profile;
            public Ssid ssid; public uint bssType, bssCount; public int connectable; public uint reason, phyCount;
            [MarshalAs(UnmanagedType.ByValArray, SizeConst = 8)] public uint[] phyTypes;
            public int morePhyTypes; public uint signal; public int securityEnabled; public uint auth, cipher, flags, reserved;
        }
        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        struct ConnectionParameters {
            public uint mode; [MarshalAs(UnmanagedType.LPWStr)] public string profile;
            public IntPtr ssid, desiredBssids; public uint bssType, flags;
        }
        sealed class WlanClient : IDisposable {
            public IntPtr handle;
            public WlanClient() { uint negotiated; WlanCheck(WlanOpenHandle(2, IntPtr.Zero, out negotiated, out handle)); }
            public void Dispose() { if (handle != IntPtr.Zero) { WlanCloseHandle(handle, IntPtr.Zero); handle = IntPtr.Zero; } }
        }
        [DllImport("wlanapi.dll")] static extern uint WlanOpenHandle(uint version, IntPtr reserved, out uint negotiated, out IntPtr handle);
        [DllImport("wlanapi.dll")] static extern uint WlanCloseHandle(IntPtr handle, IntPtr reserved);
        [DllImport("wlanapi.dll")] static extern void WlanFreeMemory(IntPtr pointer);
        [DllImport("wlanapi.dll")] static extern uint WlanEnumInterfaces(IntPtr handle, IntPtr reserved, out IntPtr interfaces);
        [DllImport("wlanapi.dll")] static extern uint WlanGetAvailableNetworkList(IntPtr handle, ref Guid guid, uint flags, IntPtr reserved, out IntPtr networks);
        [DllImport("wlanapi.dll")] static extern uint WlanScan(IntPtr handle, ref Guid guid, IntPtr ssid, IntPtr data, IntPtr reserved);
        [DllImport("wlanapi.dll", CharSet = CharSet.Unicode)] static extern uint WlanConnect(IntPtr handle, ref Guid guid, ref ConnectionParameters parameters, IntPtr reserved);
        [DllImport("wlanapi.dll")] static extern uint WlanDisconnect(IntPtr handle, ref Guid guid, IntPtr reserved);
        [DllImport("wlanapi.dll")] static extern uint WlanQueryInterface(IntPtr handle, ref Guid guid, uint opcode, IntPtr reserved, out uint size, out IntPtr data, out uint type);
        [DllImport("wlanapi.dll", CharSet = CharSet.Unicode)] static extern uint WlanSetProfile(IntPtr handle, ref Guid guid, uint flags, string xml, string security, bool overwrite, IntPtr reserved, out uint reason);
        static void WlanCheck(uint code) {
            if (code == 0) return;
            throw new Exception(code == 5 ? "WIFI_PERMISSION" : code == 1062 ? "WIFI_SERVICE_UNAVAILABLE" : "WIFI_FAILED");
        }
        static List<WlanInterface> Interfaces(IntPtr handle) {
            IntPtr pointer; WlanCheck(WlanEnumInterfaces(handle, IntPtr.Zero, out pointer));
            try {
                int count = Marshal.ReadInt32(pointer); if (count < 0 || count > 64) throw new Exception("WIFI_FAILED");
                var result = new List<WlanInterface>(); int size = Marshal.SizeOf(typeof(WlanInterface));
                for (int i = 0; i < count; i++) result.Add((WlanInterface)Marshal.PtrToStructure(IntPtr.Add(pointer, 8 + i * size), typeof(WlanInterface)));
                return result;
            } finally { WlanFreeMemory(pointer); }
        }
        static string Hex(byte[] bytes, int length) { return BitConverter.ToString(bytes, 0, length).Replace("-", ""); }
        static List<WifiNetwork> Networks(IntPtr handle, bool scan) {
            var interfaces = Interfaces(handle); if (interfaces.Count == 0) throw new Exception("WIFI_UNAVAILABLE");
            if (scan) {
                foreach (var item in interfaces) { Guid guid = item.guid; WlanCheck(WlanScan(handle, ref guid, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero)); }
                Thread.Sleep(1600);
            }
            var result = new List<WifiNetwork>();
            foreach (var item in interfaces) {
                IntPtr pointer; Guid guid = item.guid;
                WlanCheck(WlanGetAvailableNetworkList(handle, ref guid, 0, IntPtr.Zero, out pointer));
                try {
                    int count = Marshal.ReadInt32(pointer); if (count < 0 || count > 4096) throw new Exception("WIFI_FAILED");
                    int size = Marshal.SizeOf(typeof(AvailableNetwork));
                    for (int i = 0; i < count; i++) {
                        var network = (AvailableNetwork)Marshal.PtrToStructure(IntPtr.Add(pointer, 8 + i * size), typeof(AvailableNetwork));
                        if (network.ssid.length == 0 || network.ssid.length > 32) continue;
                        string hex = Hex(network.ssid.bytes, (int)network.ssid.length);
                        string security = network.securityEnabled == 0 ? "open" : network.auth == 7 && network.cipher == 4 ? "wpa2-personal" : "windows";
                        result.Add(new WifiNetwork {
                            id = guid.ToString() + ":" + hex + ":" + network.auth, interfaceId = guid.ToString(),
                            ssid = Encoding.UTF8.GetString(network.ssid.bytes, 0, (int)network.ssid.length), ssidHex = hex,
                            profile = network.profile, signal = (int)network.signal, security = security,
                            connected = (network.flags & 1) != 0,
                            canConnect = network.bssType == 1 && network.connectable != 0 && (!String.IsNullOrEmpty(network.profile) || security != "windows")
                        });
                    }
                } finally { WlanFreeMemory(pointer); }
            }
            return result.GroupBy(item => item.id).Select(group => group.OrderByDescending(item => item.connected).ThenByDescending(item => !String.IsNullOrEmpty(item.profile)).First())
                .OrderByDescending(item => item.connected).ThenByDescending(item => item.signal).ToList();
        }
        public static WifiNetwork[] WifiNetworks(bool scan) { using (var client = new WlanClient()) return Networks(client.handle, scan).Take(128).ToArray(); }
        static string ProfileXml(WifiNetwork network, string password) {
            var output = new StringBuilder(); var settings = new XmlWriterSettings { OmitXmlDeclaration = true };
            const string ns = "http://www.microsoft.com/networking/WLAN/profile/v1";
            using (var xml = XmlWriter.Create(output, settings)) {
                xml.WriteStartElement("WLANProfile", ns); xml.WriteElementString("name", ns, "Solara-" + network.ssidHex);
                xml.WriteStartElement("SSIDConfig", ns); xml.WriteStartElement("SSID", ns); xml.WriteElementString("hex", ns, network.ssidHex); xml.WriteEndElement(); xml.WriteEndElement();
                xml.WriteElementString("connectionType", ns, "ESS"); xml.WriteElementString("connectionMode", ns, "manual");
                xml.WriteStartElement("MSM", ns); xml.WriteStartElement("security", ns); xml.WriteStartElement("authEncryption", ns);
                xml.WriteElementString("authentication", ns, network.security == "open" ? "open" : "WPA2PSK");
                xml.WriteElementString("encryption", ns, network.security == "open" ? "none" : "AES"); xml.WriteElementString("useOneX", ns, "false"); xml.WriteEndElement();
                if (network.security != "open") {
                    xml.WriteStartElement("sharedKey", ns); xml.WriteElementString("keyType", ns, password.Length == 64 ? "networkKey" : "passPhrase");
                    xml.WriteElementString("protected", ns, "false"); xml.WriteElementString("keyMaterial", ns, password); xml.WriteEndElement();
                }
                xml.WriteEndElement(); xml.WriteEndElement(); xml.WriteEndElement();
            }
            return output.ToString();
        }
        static string CurrentSsid(IntPtr handle, ref Guid guid) {
            uint size, type; IntPtr data;
            uint code = WlanQueryInterface(handle, ref guid, 7, IntPtr.Zero, out size, out data, out type);
            if (code != 0) return null;
            try {
                if (size < 556 || Marshal.ReadInt32(data) != 1) return null;
                int length = Marshal.ReadInt32(data, 520); if (length < 1 || length > 32) return null;
                var bytes = new byte[length]; Marshal.Copy(IntPtr.Add(data, 524), bytes, 0, length); return Hex(bytes, length);
            } finally { WlanFreeMemory(data); }
        }
        public static WifiConnection ConnectWifi(string networkId, string password, bool remember) {
            using (var client = new WlanClient()) {
                var network = Networks(client.handle, false).FirstOrDefault(item => item.id == networkId);
                if (network == null) throw new Exception("WIFI_NETWORK_CHANGED");
                if (!network.canConnect) throw new Exception("WIFI_WINDOWS_REQUIRED");
                bool saved = !String.IsNullOrEmpty(network.profile);
                if (!saved && network.security != "open" && (password == null || password.Length < 8 || password.Length > 64 || password.Length == 64 && !System.Text.RegularExpressions.Regex.IsMatch(password, "^[a-fA-F0-9]{64}$"))) throw new Exception("WIFI_PASSWORD_INVALID");
                string xml = saved ? null : ProfileXml(network, password ?? ""); Guid guid = new Guid(network.interfaceId);
                var parameters = new ConnectionParameters { mode = saved ? 0u : 1u, profile = saved ? network.profile : xml, bssType = 1 };
                WlanCheck(WlanConnect(client.handle, ref guid, ref parameters, IntPtr.Zero));
                bool connected = false;
                for (int i = 0; i < 30; i++) { Thread.Sleep(500); if (CurrentSsid(client.handle, ref guid) == network.ssidHex) { connected = true; break; } }
                if (!connected) throw new Exception("WIFI_CONNECT_FAILED");
                bool remembered = saved;
                if (!saved && remember) { uint reason; remembered = WlanSetProfile(client.handle, ref guid, 2, xml, null, false, IntPtr.Zero, out reason) == 0; }
                return new WifiConnection { connected = connected, remembered = remembered };
            }
        }
        public static void DisconnectWifi(string networkId) {
            using (var client = new WlanClient()) {
                var network = Networks(client.handle, false).FirstOrDefault(value => value.id == networkId && value.connected);
                if (network == null) throw new Exception("WIFI_NETWORK_CHANGED");
                Guid guid = new Guid(network.interfaceId);
                if (CurrentSsid(client.handle, ref guid) != network.ssidHex) throw new Exception("WIFI_NETWORK_CHANGED");
                WlanCheck(WlanDisconnect(client.handle, ref guid, IntPtr.Zero));
            }
        }
    }
}
