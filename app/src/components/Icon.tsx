import type { SVGProps } from "react";

type IconName =
  | "apps" | "terminal" | "book" | "spark" | "home" | "folder" | "package"
  | "box" | "settings" | "trash" | "recycle" | "wifi" | "volume" | "battery" | "power"
  | "cpu" | "memory" | "disk" | "network" | "play" | "refresh" | "chevron"
  | "shield" | "send" | "code" | "list" | "close" | "minimize" | "maximize"
  | "plus" | "windows" | "calendar" | "arrow-left" | "arrow-right" | "arrow-up"
  | "grid" | "search" | "more" | "star" | "recent" | "desktop" | "document"
  | "download" | "image" | "music" | "video" | "archive" | "rename" | "copy" | "info" | "globe"
  | "bluetooth" | "airplane" | "sun" | "muted" | "fullscreen" | "fullscreen-exit";

const paths: Record<IconName, React.ReactNode> = {
  bluetooth: <><path d="m7 7 10 10-5 4V3l5 4L7 17" /></>,
  airplane: <><path d="m21 3-7 18-3-8-8-3Z" /><path d="m11 13 6-6" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" /></>,
  muted: <><path d="M4 10h4l5-4v12l-5-4H4zM17 10l4 4m0-4-4 4" /></>,
  fullscreen: <path d="M8 3H3v5m13-5h5v5M3 16v5h5m8 0h5v-5" />,
  "fullscreen-exit": <path d="M3 8h5V3m8 0v5h5M8 21v-5H3m18 0h-5v5" />,
  globe: <><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></>,
  apps: <><circle cx="8" cy="8" r="2"/><circle cx="16" cy="8" r="2"/><circle cx="8" cy="16" r="2"/><circle cx="16" cy="16" r="2"/></>,
  terminal: <><path d="m7 8 4 4-4 4"/><path d="M13 16h5"/></>,
  book: <><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21.5z"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5a2.5 2.5 0 0 1 2.5 2.5z"/></>,
  spark: <><path d="m12 3 1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6z"/><path d="m19 15 .8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></>,
  home: <><path d="m3 11 9-8 9 8"/><path d="M5 10v10h14V10"/><path d="M9 20v-6h6v6"/></>,
  folder: <path d="M3 6h7l2 2h9v11H3z"/>,
  package: <><path d="m12 3 9 5-9 5-9-5z"/><path d="m3 8 9 5 9-5"/><path d="M12 13v9"/><path d="M3 8v9l9 5 9-5V8"/></>,
  box: <><path d="m4 7 8-4 8 4-8 4z"/><path d="M4 7v10l8 4 8-4V7"/><path d="M12 11v10"/></>,
  settings: <><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1-2.8 2.8-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6v.2h-4V21a1.7 1.7 0 0 0-1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1L4.2 17l.1-.1a1.7 1.7 0 0 0 .3-1.9A1.7 1.7 0 0 0 3 14H2.8v-4H3a1.7 1.7 0 0 0 1.6-1 1.7 1.7 0 0 0-.3-1.9L4.2 7 7 4.2l.1.1a1.7 1.7 0 0 0 1.9.3A1.7 1.7 0 0 0 10 3V2.8h4V3a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1L19.8 7l-.1.1a1.7 1.7 0 0 0-.3 1.9 1.7 1.7 0 0 0 1.6 1h.2v4H21a1.7 1.7 0 0 0-1.6 1z"/></>,
  trash: <><path d="M4 7h16"/><path d="M9 3h6l1 4H8z"/><path d="m6 7 1 14h10l1-14"/><path d="M10 11v6M14 11v6"/></>,
  recycle: <><path d="m8 7 2.5-4L13 7"/><path d="M10.5 4h3a3 3 0 0 1 2.6 1.5L18 8.8"/><path d="m17.5 8.5 4 .2-2 3.5"/><path d="m20.5 9.7-1.8 3.1a3 3 0 0 1-2.6 1.5h-3.7"/><path d="m13 18-2.5 4L8 18"/><path d="M10.5 21h-3a3 3 0 0 1-2.6-1.5L3 16.2"/><path d="m4 16.5-4-.2 2-3.5"/><path d="m1 15.3 1.8-3.1a3 3 0 0 1 2.6-1.5H9"/></>,
  wifi: <><path d="M3 9a14 14 0 0 1 18 0"/><path d="M6 12.5a9 9 0 0 1 12 0"/><path d="M9.5 16a4 4 0 0 1 5 0"/><circle cx="12" cy="20" r="1"/></>,
  volume: <><path d="M4 10h4l5-4v12l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6"/><path d="M18.5 6.5a8 8 0 0 1 0 11"/></>,
  battery: <><rect x="4" y="6" width="15" height="12" rx="2"/><path d="M21 10v4"/><path d="M7 9h8v6H7z"/></>,
  power: <><path d="M12 2v10"/><path d="M6.2 5.8a8 8 0 1 0 11.6 0"/></>,
  cpu: <><rect x="7" y="7" width="10" height="10" rx="2"/><path d="M9 1v3M15 1v3M9 20v3M15 20v3M1 9h3M1 15h3M20 9h3M20 15h3"/></>,
  memory: <><rect x="3" y="7" width="18" height="10" rx="2"/><path d="M7 10v4M11 10v4M15 10v4M19 10v4M6 4v3M18 4v3M6 17v3M18 17v3"/></>,
  disk: <><ellipse cx="12" cy="6" rx="8" ry="3"/><path d="M4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6"/><path d="M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3"/></>,
  network: <><circle cx="12" cy="5" r="2"/><circle cx="5" cy="19" r="2"/><circle cx="19" cy="19" r="2"/><path d="m12 7-7 10M12 7l7 10M7 19h10"/></>,
  play: <path d="m8 5 11 7-11 7z"/>,
  refresh: <><path d="M20 6v5h-5"/><path d="M19 11a7 7 0 1 0 1 5"/></>,
  chevron: <path d="m9 6 6 6-6 6"/>,
  shield: <><path d="M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6z"/><path d="M12 8v5M12 16h.01"/></>,
  send: <><path d="m3 3 18 9-18 9 4-9z"/><path d="M7 12h14"/></>,
  code: <><path d="m9 7-5 5 5 5M15 7l5 5-5 5"/></>,
  list: <><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4" cy="6" r="1"/><circle cx="4" cy="12" r="1"/><circle cx="4" cy="18" r="1"/></>,
  close: <path d="m6 6 12 12M18 6 6 18"/>,
  minimize: <path d="M5 12h14"/>,
  maximize: <rect x="5" y="5" width="14" height="14" rx="1"/>,
  plus: <path d="M12 5v14M5 12h14"/>,
  windows: <><rect x="4" y="7" width="12" height="11" rx="1.5"/><path d="M8 7V5.5A1.5 1.5 0 0 1 9.5 4H19a1 1 0 0 1 1 1v9.5a1.5 1.5 0 0 1-1.5 1.5H16"/></>,
  calendar: <><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/><path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01"/></>
  ,
  "arrow-left": <><path d="m15 5-7 7 7 7"/><path d="M8 12h12"/></>,
  "arrow-right": <><path d="m9 5 7 7-7 7"/><path d="M4 12h12"/></>,
  "arrow-up": <><path d="m5 14 7-7 7 7"/><path d="M12 7v13"/></>,
  grid: <><rect x="4" y="4" width="6" height="6" rx="1"/><rect x="14" y="4" width="6" height="6" rx="1"/><rect x="4" y="14" width="6" height="6" rx="1"/><rect x="14" y="14" width="6" height="6" rx="1"/></>,
  search: <><circle cx="11" cy="11" r="7"/><path d="m16 16 5 5"/></>,
  more: <><circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/></>,
  star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-2.9-5.6 2.9 1.1-6.2L3 9.6l6.2-.9z"/>,
  recent: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/><path d="M4 4v5h5"/></>,
  desktop: <><rect x="3" y="4" width="18" height="13" rx="2"/><path d="M8 21h8M12 17v4"/></>,
  document: <><path d="M6 3h8l4 4v14H6z"/><path d="M14 3v5h5M9 12h6M9 16h6"/></>,
  download: <><path d="M12 3v12"/><path d="m7 10 5 5 5-5"/><path d="M4 20h16"/></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8" cy="9" r="2"/><path d="m4 17 5-5 4 4 3-3 4 4"/></>,
  music: <><path d="M9 18V5l10-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="16" cy="16" r="3"/></>,
  video: <><rect x="3" y="5" width="14" height="14" rx="2"/><path d="m17 10 4-3v10l-4-3z"/></>,
  archive: <><path d="M6 3h12v18H6z"/><path d="M10 3v4h4V3M10 10h4M10 14h4M10 18h4"/></>,
  rename: <><path d="M4 20h16"/><path d="m6 16 1-4L16 3l4 4-9 9z"/><path d="m14 5 4 4"/></>,
  copy: <><rect x="8" y="8" width="11" height="11" rx="2"/><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3"/></>,
  info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7h.01"/></>
};

export function Icon({ name, ...props }: SVGProps<SVGSVGElement> & { name: IconName }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>
      {paths[name]}
    </svg>
  );
}
