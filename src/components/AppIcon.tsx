import { type ReactNode, useId } from 'react'
import type { AppId } from '~/lib/apps'

// The pictures of the dock, 64×64: a gradient (top, bottom) and what is drawn on it. They keep their
// colors in every theme, like the icons of the apps on the start page.
const ART: Record<AppId, { from: string; to: string; art: ReactNode }> = {
  files: {
    from: '#eaf3fb',
    to: '#bcd6ec',
    art: (
      <>
        <path fill="#2f78bd" d="M11 20a4 4 0 0 1 4-4h11l5 6h18a4 4 0 0 1 4 4v20H11z" />
        <path fill="#fff" d="M17 25h30v14H17z" />
        <path fill="#58a6ea" d="M11 31h42v15a4 4 0 0 1-4 4H15a4 4 0 0 1-4-4z" />
        <path fill="#8cc6f7" d="M11 31h42v2.5H11z" />
      </>
    ),
  },
  units: {
    from: '#1f6a66',
    to: '#0e3a40',
    art: (
      <>
        <path fill="#e9c46a" d="M22 14h20v13H22z" />
        <path fill="#e07a5f" d="M11 29h20v13H11z" />
        <path fill="#a6dcd2" d="M33 29h20v13H33z" />
        <path stroke="#000" strokeOpacity=".27" strokeWidth="2" d="M27 16v9M32 16v9M37 16v9M16 31v9M21 31v9M26 31v9M38 31v9M43 31v9M48 31v9" />
        <path fill="#f4f7f9" d="M8 44h48l-5 9H13z" />
      </>
    ),
  },
  disks: {
    from: '#4a5563',
    to: '#252d38',
    art: (
      <>
        <rect x="14" y="9" width="36" height="46" rx="5" fill="#d5dce4" />
        <circle cx="32" cy="27" r="14" fill="#8b97a6" />
        <circle cx="32" cy="27" r="11" fill="#eef2f6" />
        <circle cx="32" cy="27" r="3.5" fill="#4a5563" />
        <path stroke="#e07a5f" strokeWidth="4" strokeLinecap="round" d="M43 46L35 31" />
        <circle cx="20" cy="49" r="2.5" fill="#3fb950" />
      </>
    ),
  },
  backups: {
    from: '#3fae76',
    to: '#17633f',
    art: (
      <>
        <path fill="#fff" d="M32 9l19 7v14c0 13-8 21-19 25-11-4-19-12-19-25V16z" />
        <path fill="#d3e9dd" d="M32 9l19 7v14c0 13-8 21-19 25z" />
        <path fill="none" stroke="#1d7a4d" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" d="M24 25v8h8M25 32a10 10 0 1 1 2 6" />
      </>
    ),
  },
  system: {
    from: '#f3a25f',
    to: '#c8553d',
    art: (
      <>
        <path fill="#fff" d="M32 11l15 16h-9v14H26V27h-9z" />
        <path fill="#fff" fillOpacity=".55" d="M26 44h12v4H26zM26 51h12v3H26z" />
      </>
    ),
  },
  network: {
    from: '#54b3dc',
    to: '#1c5f96',
    art: (
      <>
        <circle cx="32" cy="32" r="19" fill="#e8f5fc" />
        <path fill="none" stroke="#2478ab" strokeWidth="2.5" d="M13 32h38M32 13c12 10 12 28 0 38M32 13c-12 10-12 28 0 38M17 21h30M17 43h30" />
        <circle cx="47" cy="19" r="6" fill="#e9c46a" />
        <circle cx="17" cy="45" r="6" fill="#e07a5f" />
      </>
    ),
  },
  terminal: {
    from: '#39434f',
    to: '#0d1218',
    art: (
      <>
        <rect x="8" y="12" width="48" height="40" rx="6" fill="#05080b" />
        <path fill="#5b6675" d="M14 12h36a6 6 0 0 1 6 6v2H8v-2a6 6 0 0 1 6-6z" />
        <path fill="none" stroke="#a6dcd2" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" d="M17 28l7 6-7 6" />
        <path stroke="#fff" strokeWidth="4" strokeLinecap="round" d="M30 41h12" />
      </>
    ),
  },
  settings: {
    from: '#e3e8ee',
    to: '#a3aebb',
    art: (
      <>
        <g fill="#465260">
          {[0, 45, 90, 135].map((a) => (
            <rect key={a} x="27" y="10" width="10" height="44" rx="3" transform={`rotate(${a} 32 32)`} />
          ))}
          <circle cx="32" cy="32" r="16" />
        </g>
        <circle cx="32" cy="32" r="8" fill="#d5dce4" />
        <circle cx="32" cy="32" r="4" fill="#4f9d92" />
      </>
    ),
  },
}

export function AppIcon({ id, className }: { id: AppId; className?: string }) {
  const gradient = useId()
  const { from, to, art } = ART[id]
  return (
    <svg viewBox="0 0 64 64" className={className} aria-hidden="true">
      <defs>
        <linearGradient id={gradient} x2="0" y2="1">
          <stop style={{ stopColor: from }} />
          <stop offset="1" style={{ stopColor: to }} />
        </linearGradient>
      </defs>
      <path fill={`url(#${gradient})`} d="M0 0h64v64H0z" />
      {art}
    </svg>
  )
}
