import { memo, useId } from "react";

export type LauncherName =
  | "home" | "folder" | "terminal" | "book" | "spark"
  | "apps" | "box" | "settings" | "recycle" | "package" | "activity";

const palettes: Record<LauncherName, [string, string, string, string]> = {
  home: ["#88bcb1", "#386b71", "#f7f1e6", "#b9d1c7"],
  folder: ["#9cbcc7", "#486e8a", "#e4e6ee", "#a7b3cb"],
  terminal: ["#676677", "#292a38", "#eed2ae", "#c5a38f"],
  book: ["#f2e8db", "#c7c3c6", "#7a9a95", "#405f69"],
  spark: ["#8a719d", "#473852", "#e7c9d6", "#a98ab9"],
  apps: ["#d9a099", "#9e596c", "#f4e1ce", "#d9b5a5"],
  box: ["#98acc3", "#526483", "#dbe9e5", "#96b8bf"],
  settings: ["#c3c5ce", "#777d90", "#f0ede9", "#a3adbd"],
  recycle: ["#a8b9c4", "#53677c", "#e9e5e6", "#aab9cc"],
  package: ["#bd9b8e", "#765d71", "#e6d5bc", "#bea58d"],
  activity: ["#627b86", "#303e54", "#c4dfd3", "#80aeb0"]
};

const tile = "M29 6h38c15 0 23 8 23 23v38c0 15-8 23-23 23H29C14 90 6 82 6 67V29C6 14 14 6 29 6Z";

function Artwork({ icon, paint }: { icon: LauncherName; paint: (name: string) => string }) {
  switch (icon) {
    case "activity":
      return <>
        <rect x="17" y="23" width="62" height="50" rx="8" fill="#1e303e" stroke="#b6cbd0" strokeOpacity=".55" />
        <path d="M25 37h46M25 48h46M25 59h46M35 30v36M48 30v36M61 30v36" stroke="#94b8bd" strokeOpacity=".12" />
        <path d="M23 55h10l7-16 10 23 8-17 5 10h10" fill="none" stroke={paint("object")} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="73" cy="55" r="2.5" fill="#e1c6ae" />
      </>;
    case "home":
      return <>
        <path d="M25 52 48 31l23 21v22a4 4 0 0 1-4 4H29a4 4 0 0 1-4-4Z" fill="#274d58" opacity=".24" transform="translate(0 2)" />
        <path d="M28 48 48 31l20 17v25a3 3 0 0 1-3 3H31a3 3 0 0 1-3-3Z" fill={paint("object")} />
        <path d="M48 31v45h17a3 3 0 0 0 3-3V48Z" fill="#c5d7cb" />
        <path d="m21 47 23-22a6 6 0 0 1 8 0l23 22-5 6-22-20-22 20Z" fill="#faf2e7" />
        <path d="m48 33 22 20 5-6-23-22a6 6 0 0 0-4-1.5Z" fill="#e3e4d8" />
        <path d="M41 56a7 7 0 0 1 14 0v20H41Z" fill="#4a7378" />
        <path d="M43 57a5 5 0 0 1 10 0v19H43Z" fill="#34545f" />
        <circle cx="50" cy="66" r="1" fill="#d6c1a5" />
        <path d="M33 76h30" stroke="#fff8ed" strokeWidth="2" strokeLinecap="round" opacity=".7" />
      </>;
    case "folder":
      return <>
        <path d="M10 30v-9a5 5 0 0 1 5-5h23l10 9h32a6 6 0 0 1 6 6v42H10Z" fill="#496781" />
        <path d="M12 28v-6a4 4 0 0 1 4-4h20l10 9h34" fill="none" stroke="#bdd1d7" strokeWidth="1.2" opacity=".65" />
        <rect x="22" y="24" width="53" height="48" rx="4" fill="#c5b6ce" transform="rotate(-7 48 48)" />
        <rect x="21" y="29" width="54" height="43" rx="4" fill="#e8e9e6" transform="rotate(3 48 48)" />
        <path d="M29 38h34M29 43h25" stroke="#aebdc5" strokeWidth="2" strokeLinecap="round" />
        <path d="M12 36h29l9 7h34a5 5 0 0 1 5 6l-5 29a6 6 0 0 1-6 5H18a6 6 0 0 1-6-5L7 42a5 5 0 0 1 5-6Z" fill={paint("tile")} />
        <path d="M12 37h28l9 7h35" fill="none" stroke="#d5e2e2" strokeOpacity=".7" strokeWidth="1.2" />
        <path d="m10 48 4 28a5 5 0 0 0 5 4h58" fill="none" stroke="#d0dce0" strokeOpacity=".24" />
        <rect x="36" y="57" width="25" height="10" rx="3" fill="#385c75" opacity=".58" />
        <path d="M43 62h11" stroke="#d5e3e3" strokeWidth="2.3" strokeLinecap="round" />
      </>;
    case "terminal":
      return <>
        <rect x="15" y="20" width="66" height="58" rx="10" fill="#111b25" opacity=".28" transform="translate(0 2)" />
        <rect x="15" y="18" width="66" height="58" rx="10" fill="#202633" stroke="#b0acbb" strokeOpacity=".32" />
        <path d="M25 19h46a9 9 0 0 1 9 9v5H16v-5a9 9 0 0 1 9-9Z" fill="#555463" />
        <circle cx="25" cy="26" r="2" fill="#dba49b" />
        <circle cx="32" cy="26" r="2" fill="#d0baa0" />
        <circle cx="39" cy="26" r="2" fill="#97b7ac" />
        <path d="m28 44 11 10-11 10" fill="none" stroke={paint("object")} strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" />
        <rect x="49" y="61" width="18" height="4" rx="2" fill="#b9cbc4" />
        <path d="M23 72h50" stroke="#7e8194" strokeOpacity=".28" />
      </>;
    case "book":
      return <>
        <path d="M19 31c10-5 20-4 29 1 9-5 19-6 29-1v43c-10-4-20-3-29 2-9-5-19-6-29-2Z" fill="#8a9293" opacity=".25" transform="translate(0 2)" />
        <path d="M18 28c11-5 21-3 30 2 9-5 19-7 30-2v44c-10-4-20-3-30 2-10-5-20-6-30-2Z" fill={paint("object")} />
        <path d="M23 25c9-2 17 0 25 5v38c-8-5-16-7-25-5Z" fill="#fff7e9" />
        <path d="M48 30c8-5 16-7 25-5v38c-9-2-17 0-25 5Z" fill="#e8e4d9" />
        <path d="M48 32v34" stroke="#b4b4af" strokeWidth="1.2" />
        <path d="M29 35c4 0 8 1 12 3m-12 5c4 0 8 1 12 3m-12 5c4 0 8 1 12 3M55 40c4-2 7-3 11-3m-11 11c4-2 7-3 11-3m-11 11c4-2 7-3 11-3" fill="none" stroke="#a6aaa5" strokeWidth="1.6" strokeLinecap="round" />
        <path d="M61 25h6v20l-3-3-3 3Z" fill="#bd7c7e" />
      </>;
    case "spark":
      return <>
        <ellipse cx="48" cy="50" rx="32" ry="13" transform="rotate(-31 48 50)" fill="none" stroke="#dbc9d7" strokeOpacity=".35" strokeWidth="1.2" />
        <path d="m48 21 23 26-20 27-25-25Z" fill="#a592bf" />
        <path d="m48 21 3 53-25-25Z" fill={paint("object")} />
        <path d="m48 21 23 26-20 6Z" fill="#f1d7cf" />
        <path d="m26 49 25 4v21Z" fill="#90b4b0" />
        <path d="m51 53 20-6-20 27Z" fill="#6d7d9d" />
        <path d="m48 21 3 32 20-6" fill="none" stroke="#fff0e7" strokeOpacity=".55" strokeWidth="1.1" />
        <path d="M23 65c8 3 29-5 44-18" fill="none" stroke="#dac5d8" strokeWidth="1.5" strokeLinecap="round" />
        <circle cx="76" cy="29" r="2.2" fill="#f5d9ba" />
        <path d="M22 34v6m-3-3h6" stroke="#c1d4cc" strokeWidth="1.6" strokeLinecap="round" />
      </>;
    case "apps":
      return <>
        <path d="m28 37-4 36a5 5 0 0 0 5 6h39a5 5 0 0 0 5-6l-4-36Z" fill="#6e394f" opacity=".24" transform="translate(0 2)" />
        <path d="M36 38v-6a12 12 0 0 1 24 0v6" fill="none" stroke="#713e53" strokeOpacity=".65" strokeWidth="5" />
        <path d="m28 36-4 36a5 5 0 0 0 5 6h39a5 5 0 0 0 5-6l-4-36Z" fill={paint("object")} />
        <path d="M28 37h40" stroke="#fff2e2" strokeWidth="1.5" />
        <path d="M36 39v-7a12 12 0 0 1 24 0v7" fill="none" stroke="#f6e5d3" strokeWidth="4" strokeLinecap="round" />
        <path d="M56 45c-12 0-22 9-22 19 11 0 22-7 22-19Z" fill="#ac6b7a" />
        <path d="M44 53c0 9 7 15 15 15 0-9-6-15-15-15Z" fill="#d69a87" />
        <circle cx="49" cy="58" r="3.5" fill="#f8e7cf" />
        <path d="M30 73h35" stroke="#fff4e7" strokeOpacity=".45" strokeLinecap="round" />
      </>;
    case "box":
      return <>
        <path d="m22 63 26-14 26 14-26 16Z" fill="#31435d" opacity=".4" transform="translate(0 3)" />
        <path d="m22 58 26-14 26 14v9L48 82 22 67Z" fill="#8daabd" />
        <path d="m48 73 26-15v9L48 82Z" fill="#546d8b" />
        <path d="m22 58 26-14 26 14-26 15Z" fill="#cfddd9" />
        <path d="m22 44 26-14 26 14v9L48 68 22 53Z" fill="#9ab8c6" />
        <path d="m48 59 26-15v9L48 68Z" fill="#5e7c99" />
        <path d="m22 44 26-14 26 14-26 15Z" fill="#d9e7e2" />
        <path d="m22 30 26-14 26 14v9L48 54 22 39Z" fill="#adc9cf" />
        <path d="m48 45 26-15v9L48 54Z" fill="#6e90a7" />
        <path d="m22 30 26-14 26 14-26 15Z" fill="#edf1e7" />
        <path d="m36 30 12-6 12 6-12 7Z" fill="#8ca9ad" />
        <path d="m23 30 25 15 25-15" fill="none" stroke="#f7f3e8" strokeOpacity=".7" />
        <path d="M28 36v3m0 11v3m0 11v3" stroke="#eef0e7" strokeWidth="2" strokeLinecap="round" opacity=".65" />
      </>;
    case "settings":
      return <>
        <circle cx="48" cy="50" r="31" fill="#353d51" opacity=".25" />
        <circle cx="48" cy="48" r="31" fill={paint("object")} stroke="#fff" strokeOpacity=".5" />
        <circle cx="48" cy="48" r="27" fill="#657182" />
        <g fill="#303c4c">
          {[0, 45, 90, 135, 180, 225, 270, 315].map((angle) => (
            <rect key={angle} x="44" y="21" width="8" height="13" rx="1.4" transform={`rotate(${angle} 48 48)`} />
          ))}
          <circle cx="48" cy="48" r="23" />
        </g>
        <circle cx="48" cy="48" r="19" fill={paint("object")} />
        <circle cx="48" cy="48" r="15" fill="#536571" />
        <circle cx="48" cy="48" r="11" fill="#273b46" />
        <path d="M48 39a9 9 0 0 1 9 9" fill="none" stroke="#8cb4ad" strokeWidth="3" strokeLinecap="round" />
        <circle cx="48" cy="48" r="3.5" fill="#c3d8cc" />
        <path d="m48 48 6-6" stroke="#c3d8cc" strokeWidth="2" strokeLinecap="round" />
      </>;
    case "recycle":
      return <>
        <ellipse cx="48" cy="83" rx="25" ry="4" fill="#1c2c3d" opacity=".22" />
        <path d="m28 28 3-15 25 5 2 22Z" fill="#c6b8d0" />
        <path d="m44 31 14-17 14 13-7 22Z" fill="#e9e6df" />
        <path d="m34 22 9-7 19 24-26 6Z" fill="#f4eee4" />
        <path d="m39 25 11 3 4 9" fill="none" stroke="#bec4c6" strokeWidth="1.5" />
        <path d="m22 31 6 47c1 7 39 7 40 0l6-47Z" fill={paint("tile")} fillOpacity=".88" stroke="#d2dce0" strokeOpacity=".55" strokeWidth="1.2" />
        <ellipse cx="48" cy="31" rx="26" ry="6" fill="#43596b" stroke="#d1dade" strokeWidth="2" />
        <path d="M26 31c9 5 35 5 44 0" fill="none" stroke="#e5e9e6" strokeOpacity=".5" />
        <path d="m31 43 4 31m8-29 1 31m9-31-1 31m11-33-4 31" fill="none" stroke="#d7e1e2" strokeOpacity=".32" strokeWidth="2" strokeLinecap="round" />
        <path d="M40 58c4-6 11-5 16-4-2 8-9 10-16 4Z" fill="#adc9bf" />
      </>;
    case "package":
      return <>
        <path d="M37 32v-6h22v6" fill="none" stroke="#f0ddc7" strokeWidth="5" strokeLinejoin="round" />
        <rect x="20" y="32" width="56" height="43" rx="7" fill="#4d5366" opacity=".3" transform="translate(0 2)" />
        <rect x="20" y="31" width="56" height="43" rx="7" fill={paint("object")} />
        <path d="M20 46h56v7H20Z" fill="#9c807c" />
        <path d="M29 32v41m38-41v41" stroke="#f7e7d2" strokeOpacity=".45" strokeWidth="2" />
        <rect x="41" y="44" width="14" height="12" rx="3" fill="#657e80" />
        <path d="M45 50h6" stroke="#e6e4d8" strokeWidth="2" strokeLinecap="round" />
      </>;
  }
}

export const LauncherIcon = memo(function LauncherIcon({
  icon,
  compact = false
}: {
  icon: LauncherName;
  compact?: boolean;
}) {
  const id = useId();
  const [top, bottom, light, shade] = palettes[icon];
  const paint = (name: string) => `url(#${id}-${name})`;
  const freestanding = icon === "folder" || icon === "recycle";

  return (
    <span className={`launcher-icon${compact ? " compact" : ""}`} aria-hidden="true" data-launcher={icon}>
      <svg className="launcher-art" viewBox="0 0 96 96" fill="none" focusable="false">
        <defs>
          <linearGradient id={`${id}-tile`} x1="17" y1="8" x2="72" y2="91" gradientUnits="userSpaceOnUse">
            <stop stopColor={top} />
            <stop offset="1" stopColor={bottom} />
          </linearGradient>
          <linearGradient id={`${id}-object`} x1="25" y1="24" x2="65" y2="77" gradientUnits="userSpaceOnUse">
            <stop stopColor={light} />
            <stop offset="1" stopColor={shade} />
          </linearGradient>
          <linearGradient id={`${id}-edge`} x1="33" y1="6" x2="66" y2="90" gradientUnits="userSpaceOnUse">
            <stop stopColor="#fff" stopOpacity=".62" />
            <stop offset=".5" stopColor="#fff" stopOpacity=".08" />
            <stop offset="1" stopColor="#101b2a" stopOpacity=".3" />
          </linearGradient>
        </defs>
        {freestanding ? null : <>
          <path d={tile} fill="#101421" fillOpacity=".24" transform="translate(0 2)" />
          <path d={tile} fill={paint("tile")} />
          <path d={tile} stroke={paint("edge")} strokeWidth="1.4" />
          <path d="M28 9h40c11 0 17 5 19 14" fill="none" stroke="#fff" strokeOpacity=".18" strokeWidth="1.3" strokeLinecap="round" />
        </>}
        <Artwork icon={icon} paint={paint} />
      </svg>
    </span>
  );
});
