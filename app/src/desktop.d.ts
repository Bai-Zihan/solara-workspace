interface Window {
  solaraDesktop?: {
    readonly isDesktop: boolean;
    hostState?: () => Promise<import("./lib/host-controls").NativeResult<import("./lib/host-controls").ComputerState>>;
    hostAction?: <T>(input: import("./lib/host-controls").HostAction) => Promise<import("./lib/host-controls").NativeResult<T>>;
    openHostSettings?: (target: import("./lib/host-controls").HostSettingsTarget) => Promise<import("./lib/host-controls").NativeResult<boolean>>;
    windowState?: () => Promise<import("./lib/host-controls").NativeResult<{ fullscreen: boolean }>>;
    setFullscreen?: (value: boolean) => Promise<import("./lib/host-controls").NativeResult<{ fullscreen: boolean }>>;
    onHostChanged?: (listener: () => void) => () => void;
    onWindowChanged?: (listener: (value: { fullscreen: boolean }) => void) => () => void;
    getDraft?: (input: { distro: string; path: string }) => Promise<import("../shared/work-state.mjs").EditorDraft | null>;
    putDraft?: (input: import("../shared/work-state.mjs").EditorDraft) => Promise<void>;
    removeDraft?: (input: { distro: string; path: string }) => Promise<void>;
    flushDrafts?: (changes: { distro: string; path: string; draft: import("../shared/work-state.mjs").EditorDraft | null }[]) => { ok: boolean; error?: string };
    getLanguage: () => Promise<"zh-CN" | "en">;
    setLanguage: (language: "zh-CN" | "en") => Promise<void>;
    onLanguageChanged: (listener: (language: "zh-CN" | "en") => void) => () => void;
    aiSettings: () => Promise<{ canRemember: boolean; saved: { provider: "openai" | "deepseek"; model: string }[] }>;
    configureAi: (input: { provider: "openai" | "deepseek"; apiKey?: string; model: string; remember?: boolean; clear?: boolean }) => Promise<{ configured: boolean; model: string }>;
    openLogin: (url: string) => Promise<boolean>;
  };
}
