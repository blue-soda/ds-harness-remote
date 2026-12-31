import type { SVGProps } from 'react'

type IconProps = SVGProps<SVGSVGElement>

function base(props: IconProps): IconProps {
  return {
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.7,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'aria-hidden': true,
    ...props,
  }
}

export function SunIcon(props: IconProps) {
  return <svg {...base(props)}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2.2M12 19.3v2.2M4.5 12H2.3M21.7 12h-2.2M5.8 5.8 4.2 4.2M19.8 19.8l-1.6-1.6M18.2 5.8l1.6-1.6M4.2 19.8l1.6-1.6" />
  </svg>
}

export function MoonIcon(props: IconProps) {
  return <svg {...base(props)}>
    <path d="M20.5 14.7A8.6 8.6 0 0 1 9.3 3.5a8.6 8.6 0 1 0 11.2 11.2Z" />
  </svg>
}

export function RefreshIcon(props: IconProps) {
  return <svg {...base(props)}>
    <path d="M19.5 9.3A8 8 0 0 0 5 8.4L4 9.8M4.5 14.7A8 8 0 0 0 19 15.6l1-1.4" />
    <path d="M4 5v4.8h4.8M20 19v-4.8h-4.8" />
  </svg>
}

export function TrashIcon(props: IconProps) {
  return <svg {...base(props)}>
    <path d="M4.8 7.2h14.4M9.5 7.2V5.5A1.5 1.5 0 0 1 11 4h2a1.5 1.5 0 0 1 1.5 1.5v1.7M6.8 7.2l.7 11a1.8 1.8 0 0 0 1.8 1.7h5.4a1.8 1.8 0 0 0 1.8-1.7l.7-11M10.2 10.6v5.8M13.8 10.6v5.8" />
  </svg>
}

export function ArrowRightIcon(props: IconProps) {
  return <svg {...base(props)}>
    <path d="M4.5 12h15M13.5 6l6 6-6 6" />
  </svg>
}

export function ArrowUpRightIcon(props: IconProps) {
  return <svg {...base(props)}>
    <path d="M7 17 17 7M8 7h9v9" />
  </svg>
}

export function LockIcon(props: IconProps) {
  return <svg {...base(props)}>
    <rect x="4.8" y="10.3" width="14.4" height="10.2" rx="2.4" />
    <path d="M8.2 10.3V7.8a3.8 3.8 0 0 1 7.6 0v2.5M12 14.2v2.4" />
  </svg>
}

export function MonitorIcon(props: IconProps) {
  return <svg {...base(props)}>
    <rect x="3.2" y="4.6" width="17.6" height="12.2" rx="2.2" />
    <path d="M9 20h6M12 16.8V20M7.2 9.2h5.4M7.2 12.1h3.2" />
  </svg>
}

export function LayersIcon(props: IconProps) {
  return <svg {...base(props)}>
    <path d="m12 3.6 8.4 4.2L12 12 3.6 7.8 12 3.6Z" />
    <path d="m4.8 11.4 7.2 3.6 7.2-3.6M4.8 15.2 12 18.8l7.2-3.6" />
  </svg>
}
