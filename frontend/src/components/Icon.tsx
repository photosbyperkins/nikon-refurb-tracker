import type { ReactNode } from "react";

/** Line drawings on a 20-unit grid: 1.6 stroke, flat ends, sharp corners. */
const DRAWINGS = {
  // Places
  deals: (
    <>
      <path d="M2.8 10.6V2.8h7.8l6.8 6.8-7.8 7.8z" />
      <path d="M6 6h1.7v1.7H6z" />
    </>
  ),
  watch: (
    <>
      <circle cx="10" cy="10" r="4.4" />
      <path d="M10 1.6v4M10 14.4v4M1.6 10h4M14.4 10h4" />
    </>
  ),
  alerts: <path d="M2.6 14.6h14.8M4.6 14.6V8.4L7.4 3.6h5.2l2.8 4.8v6.2M8 17.4h4" />,
  settings: (
    <path d="M2.4 5.4h6M12.8 5.4h4.8M8.4 3h4.4v4.8H8.4zM2.4 14.6h2.4M9.2 14.6h8.4M4.8 12.2h4.4V17H4.8z" />
  ),

  // Actions
  search: (
    <>
      <circle cx="8.6" cy="8.6" r="5.4" />
      <path d="m12.6 12.6 5 5" />
    </>
  ),
  scan: <path d="M16.8 10a6.8 6.8 0 1 1-2.2-5M15 1.6v3.8h-3.8" />,
  pause: <path d="M5 3.4h3v13.2H5zM12 3.4h3v13.2h-3z" />,
  play: <path d="M5.4 3 16.4 10 5.4 17z" />,
  muted: (
    <path d="M4.6 12V8.4l2-3.4M9 3.6h3.6l2.8 4.8v3.4M2.6 14.6H13M8 17.4h4M2.6 2.6l14.8 14.8" />
  ),
  add: <path d="M10 3.2v13.6M3.2 10h13.6" />,
  edit: <path d="M12.6 3.6l3.8 3.8-9 9H3.6v-3.8zM10.4 5.8l3.8 3.8" />,
  remove: <path d="M3 5.4h14M7.4 5.4V2.8h5.2v2.6M4.8 5.4l.8 11.8h8.8l.8-11.8" />,
  close: <path d="m4.4 4.4 11.2 11.2M15.6 4.4 4.4 15.6" />,
  done: <path d="m3.4 10.6 4.4 4.4 8.8-9.8" />,
  history: <path d="M2.8 2.8v14.4h14.4M5.8 13.2l3.2-4 2.8 2.4 4.6-6" />,
  open: <path d="M11.4 3h5.6v5.6M17 3l-7.6 7.6M8 4.6H3v12.4h12.4v-5" />,
  snooze: (
    <path d="M10 3.4a6.8 6.8 0 1 0 0 13.4 6.8 6.8 0 0 0 0-13.4M10 6.4v4l2.8 1.8M2.4 4.8l2.8-2.4M17.6 4.8l-2.8-2.4" />
  ),
  save: <path d="M10 2.6v9.6M6 8.4l4 4 4-4M3 13.8V17h14v-3.2" />,
  load: <path d="M10 12.4V2.8M6 6.8l4-4 4 4M3 13.8V17h14v-3.2" />,
  reset: <path d="M3.2 10a6.8 6.8 0 1 0 2.2-5M5 1.6v3.8h3.8" />,
  radar: (
    <>
      <path d="M10 10 15.6 4.4M17.4 10A7.4 7.4 0 1 1 10 2.6M13.6 10A3.6 3.6 0 1 1 10 6.4" />
    </>
  ),
  send: <path d="M2.8 9.4 17.2 2.8 11.6 17.2 9 11z" />,

  // States
  warning: <path d="M10 2.8 18 17H2zM10 8v4.4M10 14v1.4" />,
  sale: <path d="M11.4 2 4.6 11.2h4.2L8.2 18l7.2-9.8h-4.4z" />,
  lowest: <path d="M10 2.8v9.4M6 8.4l4 4 4-4M3.4 16.6h13.2" />,
  up: <path d="M10 16.6V3.8M5.4 8.4 10 3.8l4.6 4.6" />,
  down: <path d="M10 3.4v12.8M5.4 11.6 10 16.2l4.6-4.6" />,
  sun: (
    <>
      <circle cx="10" cy="10" r="3.4" />
      <path d="M10 1.4v2.4M10 16.2v2.4M1.4 10h2.4M16.2 10h2.4M4 4l1.6 1.6M14.4 14.4 16 16M4 16l1.6-1.6M14.4 5.6 16 4" />
    </>
  ),
  moon: <path d="M8.2 2.8a7.4 7.4 0 1 0 9 9A6.4 6.4 0 0 1 8.2 2.8z" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof DRAWINGS;

/** Decorative by default: the control or text beside it carries the name. */
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg className="icon" viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
      {DRAWINGS[name]}
    </svg>
  );
}
