import { useId } from 'react';

/**
 * The Clearwise mark inside the app: a processor chip (your PC) with a health
 * pulse cut out of it. Same artwork as build/logo-small.svg, the version
 * drawn for small sizes.
 */
export function Logo({ size = 24 }: { size?: number }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" aria-hidden focusable="false">
      <defs>
        <linearGradient id={`${id}bg`} x1="0.1" y1="0" x2="0.9" y2="1">
          <stop offset="0" stopColor="#3d8bff" />
          <stop offset="0.5" stopColor="#1d5fe0" />
          <stop offset="1" stopColor="#1a3fa8" />
        </linearGradient>
        <mask id={`${id}cut`}>
          <rect width="1024" height="1024" fill="#fff" />
          <path d="M300 540 H410 L462 400 L556 668 L610 520 H724" fill="none" stroke="#000" strokeWidth="84" strokeLinecap="round" strokeLinejoin="round" />
        </mask>
      </defs>
      <rect width="1024" height="1024" rx="230" fill={`url(#${id}bg)`} />
      <g fill="#ffffff">
        <rect x="388" y="118" width="84" height="120" rx="42" />
        <rect x="552" y="118" width="84" height="120" rx="42" />
        <rect x="388" y="786" width="84" height="120" rx="42" />
        <rect x="552" y="786" width="84" height="120" rx="42" />
        <rect x="118" y="388" width="120" height="84" rx="42" />
        <rect x="118" y="552" width="120" height="84" rx="42" />
        <rect x="786" y="388" width="120" height="84" rx="42" />
        <rect x="786" y="552" width="120" height="84" rx="42" />
        <rect x="212" y="212" width="600" height="600" rx="130" mask={`url(#${id}cut)`} />
      </g>
    </svg>
  );
}
