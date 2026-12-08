import { memo, useId } from "react";

export type LauncherName =
  | "home" | "folder" | "terminal" | "book" | "spark"
  | "apps" | "box" | "settings" | "recycle" | "package" | "activity" | "browser" | "editor";

function gearOutline() {
  const points = Array.from({ length: 12 }, (_, tooth) => [-14, -9, 9, 14].map((offset, index) => {
    const angle = (tooth * 30 + offset - 90) * Math.PI / 180;
    const radius = index === 1 || index === 2 ? 42 : 34;
    return { x: 48 + Math.cos(angle) * radius, y: 48 + Math.sin(angle) * radius };
  })).flat();
  // Round the silhouette itself, without an extruded edge or a rendering filter.
  return points.map((point, index) => {
    const previous = points[(index + points.length - 1) % points.length];
    const next = points[(index + 1) % points.length];
    const incoming = Math.hypot(previous.x - point.x, previous.y - point.y);
    const outgoing = Math.hypot(next.x - point.x, next.y - point.y);
    const cut = Math.min(1.2, incoming / 4, outgoing / 4);
    const start = { x: point.x + (previous.x - point.x) * cut / incoming, y: point.y + (previous.y - point.y) * cut / incoming };
    const end = { x: point.x + (next.x - point.x) * cut / outgoing, y: point.y + (next.y - point.y) * cut / outgoing };
    return `${index ? "L" : "M"}${start.x.toFixed(2)} ${start.y.toFixed(2)}Q${point.x.toFixed(2)} ${point.y.toFixed(2)} ${end.x.toFixed(2)} ${end.y.toFixed(2)}`;
  }).join(" ") + "Z";
}

const gear = gearOutline();
const gearOpening = "M29 28Q48 16 67 28Q70 30 67 33L57 42Q48 37 39 42L29 33Q26 30 29 28Z";
const folderBack = "M8 36V25A11 11 0 0 1 19 14h17c6 0 8 3 12 8l3 3h27a10 10 0 0 1 10 10v41H8Z";
const folderFront = "M7 46a9 9 0 0 1 9-9h64a9 9 0 0 1 9 9v28a9 9 0 0 1-9 9H16a9 9 0 0 1-9-9Z";

function Artwork({ icon, paint }: { icon: LauncherName; paint: (name: string) => string }) {
  switch (icon) {
    case "home": return <>
      <path d={folderBack} fill={paint("back")} />
      <path d="m24 30 49-4a3 3 0 0 1 3 3v39H24Z" fill={paint("paper")} />
      <rect x="17" y="34" width="65" height="36" rx="3" fill="var(--launcher-paper-shade)" />
      <path d={folderFront} fill={paint("body")} />
      <path d="M11 47a5 5 0 0 1 5-5h64" stroke="var(--launcher-label)" strokeOpacity=".25" strokeWidth="1" strokeLinecap="round" />
      <path d="m30 57 16-13a3 3 0 0 1 4 0l16 13-3 4-15-12-15 12Z" fill={paint("paper")} />
      <path d="m36 57 12-9 12 9v15a2 2 0 0 1-2 2H38a2 2 0 0 1-2-2Z" fill={paint("paper")} />
      <path d="M45 62h7v12h-7Z" fill="var(--launcher-color)" />
      <rect x="39" y="59" width="3" height="4" rx=".6" fill="var(--launcher-color)" fillOpacity=".7" />
    </>;
    case "folder": return <>
      <path d={folderBack} fill={paint("back")} />
      <path d="m24 30 51-4a3 3 0 0 1 3 3v40H24Z" fill={paint("paper")} />
      <rect x="17" y="34" width="67" height="39" rx="3" fill={paint("paper")} />
      <path d={folderFront} fill={paint("body")} />
      <rect x="62" y="69" width="20" height="5" rx="2" fill="var(--launcher-label)" />
    </>;
    case "terminal": return <>
      <rect x="8" y="16" width="80" height="64" rx="8" fill={paint("surface")} stroke="var(--launcher-rim)" strokeWidth="2" />
      <path d="m20 29 11 7-11 7m17 5h11" fill="none" stroke="var(--launcher-paper)" strokeWidth="3.3" strokeLinecap="round" strokeLinejoin="round" />
    </>;
    case "book": return <>
      <path d="M8 25c15-4 28-2 40 4 12-6 25-8 40-4v52a3 3 0 0 1-3 3c-13-2-25 0-37 6-12-6-24-8-37-6a3 3 0 0 1-3-3Z" fill={paint("body")} />
      <path d="M12 23c13-2 25 0 36 6 11-6 23-8 36-6v53c-13-2-25 0-36 6-11-6-23-8-36-6Z" fill="var(--launcher-paper-shade)" />
      <path d="M14 19c12-1 23 2 34 8 11-6 22-9 34-8v54c-12-1-23 1-34 7-11-6-22-8-34-7Z" fill={paint("paper")} />
      <path d="M46 28h4v49l-2 1-2-1Z" fill="var(--launcher-line)" fillOpacity=".18" />
      <path d="M16 76c11 0 21 2 30 7m4 0c9-5 19-7 30-7" stroke="var(--launcher-line)" strokeOpacity=".35" strokeWidth="1" />
      <path d="M23 32c6 0 11 2 17 5m-17 6c6 0 11 2 17 5m-17 6c6 0 10 2 15 4" fill="none" stroke="var(--launcher-line)" strokeWidth="1.6" strokeLinecap="round" />
      <path d="m57 39 3 2 4-6m-7 15 3 2 4-6m-7 15 3 2 4-6m5-21 6-1m-6 12 6-1m-6 12 6-1" fill="none" stroke="var(--launcher-color)" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="m67 20 7-1v17l-3-2-4 3Z" fill={paint("body")} />
    </>;
    case "spark": return <>
      <path d="M42 13h27a17 17 0 0 1 17 17v17a16 16 0 0 1-12 16l1 10-13-9H42a17 17 0 0 1-17-17V30a17 17 0 0 1 17-17Z" fill={paint("paper")} />
      <path d="M48 25h22m-22 7h15" stroke="var(--launcher-line)" strokeOpacity=".5" strokeWidth="2" strokeLinecap="round" />
      <path d="M26 31h26a19 19 0 0 1 19 19v13a18 18 0 0 1-18 18H32L17 89l2-11A18 18 0 0 1 8 62V50a19 19 0 0 1 18-19Z" fill={paint("body")} />
      <path d="M13 50a14 14 0 0 1 14-14h25" stroke="var(--launcher-label)" strokeOpacity=".35" strokeWidth="1" strokeLinecap="round" />
      <path d="M39 41c3 10 6 13 16 16-10 3-13 6-16 16-3-10-6-13-16-16 10-3 13-6 16-16Z" fill="var(--launcher-mark)" />
      <path d="m57 41 2 4 4 2-4 2-2 4-2-4-4-2 4-2Z" fill="var(--launcher-label)" />
    </>;
    case "apps": return <>
      <path d="M31 30V24a17 17 0 0 1 34 0v6" stroke="var(--launcher-color)" strokeWidth="3.5" />
      <path d="M20 27h56l5 50a6 6 0 0 1-6 7H21a6 6 0 0 1-6-7Z" fill={paint("body")} />
      <path d="m20 29 4 9-5 39 8 6H21a5 5 0 0 1-5-6Z" fill="var(--launcher-color)" fillOpacity=".55" />
      <path d="M23 31h50" stroke="var(--launcher-label)" strokeOpacity=".35" strokeWidth="1" />
      <path d="M34 32v-8a14 14 0 0 1 28 0v8" stroke="var(--launcher-paper)" strokeWidth="3" strokeLinecap="round" />
      <circle cx="34" cy="33" r="2" fill="var(--launcher-color)" /><circle cx="62" cy="33" r="2" fill="var(--launcher-color)" />
      <rect x="42" y="44" width="23" height="26" rx="3" fill="var(--launcher-label)" transform="rotate(9 53 57)" />
      <rect x="29" y="48" width="25" height="27" rx="3" fill={paint("paper")} />
      <path d="m35 58 5 4-5 4m9 0h5" fill="none" stroke="var(--launcher-color)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
      <path d="m58 53 2 3 4 1-4 2-2 3-1-3-3-2 3-1Z" fill="var(--launcher-paper)" />
    </>;
    case "box": return <>
      <rect x="8" y="16" width="72" height="30" rx="4" fill={paint("body")} />
      <path d="M13 20h62m-62 22h62" stroke="var(--launcher-label)" strokeOpacity=".4" strokeWidth="1" strokeLinecap="round" />
      <path d="M19 24v14m10-14v14m10-14v14m10-14v14m12-17v20m10-20v20" stroke="var(--launcher-paper)" strokeOpacity=".5" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M59 31h4m6 0h4" stroke="var(--launcher-paper)" strokeWidth="2" strokeLinecap="round" />
      <rect x="16" y="50" width="72" height="31" rx="4" fill={paint("metal")} />
      <path d="M21 54h62m-62 23h62" stroke="var(--launcher-paper)" strokeOpacity=".7" strokeWidth="1" strokeLinecap="round" />
      <path d="M27 58v15m10-15v15m10-15v15m10-15v15m12-18v21m10-21v21" stroke="var(--launcher-line)" strokeOpacity=".65" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M67 65h4m6 0h4" stroke="var(--launcher-color)" strokeWidth="2" strokeLinecap="round" />
      <rect x="23" y="47" width="4" height="3" rx=".5" fill="var(--launcher-line)" /><rect x="67" y="47" width="4" height="3" rx=".5" fill="var(--launcher-line)" />
    </>;
    case "settings": return <>
      <path d={gear} fill={paint("metal")} mask={paint("gear-cuts")} />
      <circle cx="48" cy="48" r="10" fill="var(--launcher-hub)" />
    </>;
    case "recycle": return <>
      <ellipse cx="48" cy="34" rx="28" ry="6" fill="var(--launcher-line)" />
      <path d="m27 39 4-26 28 4-2 28Z" fill={paint("paper")} />
      <path d="m45 41 10-27 17 6 5 11-7 16Z" fill="var(--launcher-paper-shade)" />
      <path d="m72 20-2 10 7 1Z" fill="var(--launcher-paper)" />
      <path d="m36 22 15 2m-16 5 14 2m7-6 7 3" stroke="var(--launcher-line)" strokeOpacity=".3" strokeWidth="1.2" strokeLinecap="round" />
      <path d="m20 34 7 44c2 10 40 10 42 0l7-44c-9 7-47 7-56 0Z" fill={paint("metal")} />
      <path d="m29 43 5 34m4-32 2 34m8-34v35m10-35-2 34m11-36-5 34" stroke="var(--launcher-line)" strokeOpacity=".48" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M24 48c13 5 35 5 48 0M25 56c13 5 33 5 46 0M27 64c12 5 30 5 42 0M28 72c12 5 28 5 40 0M29 78c11 5 27 5 38 0" fill="none" stroke="var(--launcher-line)" strokeOpacity=".38" strokeWidth="1.2" />
      <path d="M20 34c9 7 47 7 56 0" stroke="var(--launcher-paper)" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M30 79c8 4 28 4 36 0" stroke="var(--launcher-paper)" strokeOpacity=".65" strokeWidth="1.4" strokeLinecap="round" />
    </>;
    case "package": return <>
      <path d="M29 10a18 18 0 1 0 5 35l32 33a7 7 0 0 0 10-10L44 35a18 18 0 0 0-6-21l-1 14-10 4-8-8 4-13Z" fill={paint("metal")} />
      <path d="m40 43 24 25" stroke="var(--launcher-paper)" strokeOpacity=".55" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="71" cy="73" r="2.5" fill="var(--launcher-line)" />
      <g transform="rotate(40 48 48)">
        <path d="M45 25h6v36h-6Z" fill={paint("metal")} />
        <path d="M44 9h8l2 13-3 5h-6l-3-5Z" fill={paint("metal")} />
        <path d="M46 29v26" stroke="var(--launcher-paper)" strokeOpacity=".7" strokeWidth="1.2" />
        <path d="M43 57h10l4 8-2 17a5 5 0 0 1-5 4h-4a5 5 0 0 1-5-4l-2-17Z" fill={paint("body")} />
        <path d="M44 68v11m8-11v11" stroke="var(--launcher-label)" strokeOpacity=".55" strokeWidth="1.5" strokeLinecap="round" />
        <path d="M42 61h12" stroke="var(--launcher-paper-shade)" strokeWidth="2.4" strokeLinecap="round" />
      </g>
    </>;
    case "activity": return <>
      <rect x="10" y="12" width="76" height="73" rx="8" fill={paint("surface")} stroke="var(--launcher-rim)" strokeWidth="1.3" />
      <path d="M17 31h62M17 47h62M17 63h62m-46-44v59m15-59v59m15-59v59" stroke="var(--launcher-rim)" strokeOpacity=".16" strokeWidth="1" />
      <path d="m17 66 7-2 6 3 6-19 6 10 6-30 7 30 6-6 6 10 6-19 6 5v30H17Z" fill={paint("body")} fillOpacity=".6" />
      <path d="m17 66 7-2 6 3 6-19 6 10 6-30 7 30 6-6 6 10 6-19 6 5" fill="none" stroke="var(--launcher-trace)" strokeWidth="2.3" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="48" cy="28" r="2.8" fill="var(--launcher-rim)" />
    </>;
  }
}

export const LauncherIcon = memo(function LauncherIcon({ icon, compact = false }: { icon: LauncherName; compact?: boolean }) {
  const id = useId();
  if (icon === "browser" || icon === "editor") return <span className={`launcher-icon launcher-native${compact ? " compact" : ""}`} aria-hidden="true" data-launcher={icon} data-icon-style="native">
    <img src={`/app-icons/${icon === "browser" ? "firefox" : "vscode"}.png`} alt="" draggable={false} />
  </span>;
  const paint = (name: string) => `url(#${id}-${name})`;
  return (
    <span className={`launcher-icon${compact ? " compact" : ""}`} aria-hidden="true" data-launcher={icon} data-icon-style="classic">
      <svg className="launcher-art" viewBox="0 0 96 96" fill="none" focusable="false">
        <defs>
          <linearGradient id={`${id}-body`} x1="18" y1="30" x2="70" y2="84" gradientUnits="userSpaceOnUse">
            <stop stopColor="var(--launcher-face)" /><stop offset="1" stopColor="var(--launcher-color)" />
          </linearGradient>
          <linearGradient id={`${id}-back`} x1="18" y1="14" x2="70" y2="76" gradientUnits="userSpaceOnUse">
            <stop stopColor="var(--launcher-back)" /><stop offset="1" stopColor="var(--launcher-color)" />
          </linearGradient>
          <linearGradient id={`${id}-paper`} x1="30" y1="28" x2="48" y2="78" gradientUnits="userSpaceOnUse">
            <stop stopColor="var(--launcher-paper)" /><stop offset="1" stopColor="var(--launcher-paper-shade)" />
          </linearGradient>
          <linearGradient id={`${id}-surface`} x1="20" y1="20" x2="80" y2="80" gradientUnits="userSpaceOnUse">
            <stop stopColor="var(--launcher-surface)" /><stop offset="1" stopColor="#1c1b22" />
          </linearGradient>
          <linearGradient id={`${id}-metal`} x1="22" y1="18" x2="72" y2="86" gradientUnits="userSpaceOnUse">
            <stop stopColor="var(--launcher-metal)" /><stop offset="1" stopColor="var(--launcher-metal-shade)" />
          </linearGradient>
          {icon === "settings" && <mask id={`${id}-gear-cuts`} maskUnits="userSpaceOnUse" x="0" y="0" width="96" height="96">
            <rect width="96" height="96" fill="white" />
            {[0, 120, 240].map(angle => <path key={angle} d={gearOpening} transform={`rotate(${angle} 48 48)`} fill="black" />)}
          </mask>}
        </defs>
        <Artwork icon={icon} paint={paint} />
      </svg>
    </span>
  );
});
