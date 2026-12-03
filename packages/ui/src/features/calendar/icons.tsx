interface IconProps {
  size?: number;
  className?: string;
}

const base = (size: number) => ({
  width: size,
  height: size,
  viewBox: '0 0 16 16',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.5,
  strokeLinecap: 'square' as const,
  strokeLinejoin: 'miter' as const,
  'aria-hidden': true,
  focusable: false,
});

export function IconEvent({ size = 12, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <circle cx="8" cy="8" r="5.5" />
      <path d="M8 4.8v3.4l2.2 1.3" />
    </svg>
  );
}

export function IconNote({ size = 12, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M4 2.5h5l3 3v8H4z" />
      <path d="M9 2.5v3h3" />
      <path d="M6 9h4M6 11h2.5" />
    </svg>
  );
}

export function IconCalendar({ size = 12, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <rect x="2.5" y="3.5" width="11" height="10" />
      <path d="M2.5 6.8h11M5.5 3.5v-1M10.5 3.5v-1" />
      <path d="M5 9.4h2M9 9.4h2M5 11.4h2M9 11.4h2" />
    </svg>
  );
}

export function IconChevronDown({ size = 12, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M4 6.2 8 10l4-3.8" />
    </svg>
  );
}

export function IconChevronLeft({ size = 12, className }: IconProps) {
  return (
    <svg {...base(size)} className={className}>
      <path d="M9.8 3.5 5.3 8l4.5 4.5" />
    </svg>
  );
}
