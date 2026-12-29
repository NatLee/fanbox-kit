/** Small line drawings used only inside the panel. */
const paths = {
  code: 'M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16',
  plus: 'M5 12h14M12 5v14',
  space: 'M4 9v6h16V9',
  previous: 'M15 5l-7 7 7 7',
  firstPage: 'M5 5v14 M18 5l-7 7 7 7',
  lastPage: 'M19 5v14 M6 5l7 7-7 7',
  here: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M3 9h18 M7 6.5h.1 M10 6.5h.1',
  jobs: 'M12 3v12m-5-5 5 5 5-5 M4 14v5a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-5',
  queue: 'M4 5h1m4 0h11M4 12h1m4 0h11M4 19h1m4 0h11',
  settings:
    'M3 7h3m6 0h9 M3 17h9m6 0h3 M12 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0 M18 17a3 3 0 1 1-6 0 3 3 0 0 1 6 0',
  close: 'M6 6l12 12M6 18 18 6',
  post: 'M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6m-6 4h4',
  creator: 'M3 7a2 2 0 0 1 2-2h5l3 3h6a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z M3 10h18',
  creators: 'M5 3h14v18l-7-5-7 5z M9 8h6',
  star: 'M12 3l3 6 6 .8-4.5 4.6 1 6.2-5.5-3-5.5 3 1-6.2L3 9.8 9 9z',
  bolt: 'M14 2 4 14h7l-1 8 10-12h-7z',
  tag: 'M10 4 6 20m12-16-4 16M4 9h17M3 15h17',
  supporting: 'M12 20 4 12C-2 5 7 0 12 7c5-7 14-2 8 5Z',
  following:
    'M2 20c0-7 14-7 14 0 M13 8a4 4 0 1 1-8 0 4 4 0 0 1 8 0 M17 5a4 4 0 0 1 0 7m1 3q4 1 4 5',
  calendar: 'M4 5h16v16H4z M8 3v4m8-4v4M4 10h16 M8 14h1m3 0h1m-5 3h1',
  pause: 'M8 5v14M16 5v14',
  play: 'M6 4l13 8-13 8z',
  stop: 'M6 6h12v12H6z',
  retry: 'M4 10a8 8 0 1 1 1 7 M4 4v6h6',
  image: 'M3 4h18v16H3z M3 17l5-5 4 4 4-5 5 6M11 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0',
  file: 'M9 13l6-6a2 2 0 0 1 3 3l-8 8a4 4 0 1 1-6-6l9-9a6 6 0 0 1 8 9L11 22',
  archive: 'M3 4h18v5H3zm2 5v11h14V9m-9 4h4',
  split: 'M3 5h7v15H3zM14 5h7v15h-7zM3 9h7m4 0h7',
  scan: 'M10 3a7 7 0 1 0 0 14a7 7 0 1 0 0-14M15 15l6 6M7 8h6m-6 4h4',
  audio: 'M9 18V6l11-3v12M9 18a3 2.5 0 1 1-3-2.5h3M20 15a3 2.5 0 1 1-3-2.5h3',
  filter: 'M3 5h18l-7 8v5l-4 2v-7z',
  shield: 'M12 3 4 6v5c0 5 4 8 8 10 4-2 8-5 8-10V6z M8.5 12l2.5 2.5 4.5-5',
  theme: 'M20 14A8.5 8.5 0 0 1 10 4a8.5 8.5 0 1 0 10 10Z',
  keyboard:
    'M2 5h20v14H2z M6 9h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1 M6 12h.1m3.9 0h.1m3.9 0h.1m3.9 0h.1 M9 15h6',
  history: 'M4 10a8 8 0 1 1 1 7 M4 4v6h6 M12 8v5l3 2',
  naming: 'M4 7V4h16v3M12 4v16M8 20h8',
  check: 'M5 12l5 5L20 7',
  cover: 'M7 4h14v12H7z M3 8v12h14 M7 13l5-5 4 4 2-2 3 3',
  link: 'M9 15l6-6 M10 7l2-2a5 5 0 0 1 7 7l-2 2 M14 17l-2 2a5 5 0 0 1-7-7l2-2',
  comment: 'M4 18V6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H9l-5 4z M8 9h8 M8 13h4',
  pulse: 'M2 12h5l3-8 4 16 3-8h5',
  clock: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v5l3 2',
  error: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0 M12 7v6m0 3h.1',
  meter: 'M3 18a10 10 0 1 1 18 0 M12 14l4-5 M4 18h16',
  next: 'M9 5l7 7-7 7',
} as const;

export type SymbolName = keyof typeof paths;

export function Icon({ name, size = 18 }: { name: SymbolName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.9"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

/** The extension's toolbox with the artist's cat ears and star pin. */
export function Brand() {
  return (
    <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
      <g stroke="#442517" stroke-width="2" stroke-linejoin="round">
        <path fill="#542b18" d="M3 18 4 4q0-2 2-1l10 8h4l10-8q2-1 2 1l1 14z" />
        <path stroke="none" fill="#ff821b" d="M6 7l6 5H6zm24 0-6 5h6z" />
        <rect
          x="13"
          y="6"
          width="10"
          height="11"
          rx="3"
          fill="none"
          stroke="var(--ink)"
          stroke-width="2.5"
        />
        <rect x="2" y="11" width="32" height="22" rx="6" fill="#ffbc2b" />
        <path d="M16 15h4v7h4l-6 7-6-7h4z" stroke="none" fill="#442517" />
        <path
          d="m30 6 1.4 4.5L36 12l-4.6 1.5L30 18l-1.5-4.5L24 12l4.5-1.5z"
          stroke-width="1.2"
          fill="#ffdc5c"
        />
      </g>
    </svg>
  );
}
