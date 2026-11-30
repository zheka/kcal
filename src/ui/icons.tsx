/** Line icons drawn on a 24 × 24 grid, in the current text colour. */

const props = {
  width: 24,
  height: 24,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  'stroke-width': 2.5,
  'stroke-linecap': 'round',
  'aria-hidden': true,
} as const;

export function CloseIcon() {
  return (
    <svg {...props}>
      <path d="M6 6 L18 18 M18 6 L6 18" />
    </svg>
  );
}

export function MenuIcon() {
  return (
    <svg {...props}>
      <path d="M4 7 H20 M4 12 H20 M4 17 H20" />
    </svg>
  );
}

export function ChevronLeftIcon() {
  return (
    <svg {...props}>
      <path d="M15 5 L8 12 L15 19" />
    </svg>
  );
}

export function ChevronRightIcon() {
  return (
    <svg {...props}>
      <path d="M9 5 L16 12 L9 19" />
    </svg>
  );
}

/** A barcode in a scanner's frame. */
export function BarcodeIcon() {
  return (
    <svg {...props} stroke-width={2}>
      <path d="M3 8 V4 H7 M17 4 H21 V8 M21 16 V20 H17 M7 20 H3 V16" />
      <path d="M7 8 V16 M10.5 8 V16 M14 8 V16 M17 8 V16" />
    </svg>
  );
}

/** A calendar with today's day marked. */
export function TodayIcon() {
  return (
    <svg {...props} stroke-width={2}>
      <rect x="4" y="5" width="16" height="15" rx="2" />
      <path d="M4 10 H20 M8 3 V7 M16 3 V7" />
      <rect x="13" y="13" width="4" height="4" rx="0.5" fill="currentColor" stroke="none" />
    </svg>
  );
}
