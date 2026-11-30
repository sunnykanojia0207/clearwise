/** The Clearwise mark (same artwork as build/logo.svg), for use inside the app. */
export function Logo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" aria-hidden focusable="false">
      <defs>
        <linearGradient id="cw-logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#4c9bff" />
          <stop offset="0.55" stopColor="#1f6fe8" />
          <stop offset="1" stopColor="#1546b8" />
        </linearGradient>
      </defs>
      <rect x="32" y="32" width="960" height="960" rx="224" fill="url(#cw-logo-bg)" />
      <g fill="#ffffff" stroke="#ffffff" strokeLinecap="round">
        <circle cx="420" cy="590" r="236" fillOpacity="0.14" strokeWidth="56" />
        <path d="M276 548 A150 150 0 0 1 380 446" fill="none" strokeWidth="44" />
        <circle cx="728" cy="330" r="112" fillOpacity="0.14" strokeWidth="44" />
        <circle cx="770" cy="640" r="58" fillOpacity="0.14" strokeWidth="32" />
      </g>
    </svg>
  );
}
