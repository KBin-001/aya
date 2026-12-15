import {
  Home,
  Terminal,
  ScrollText,
  Folder,
  Activity,
  Monitor,
  Wrench,
  Settings,
  Package,
  Cpu,
  LayoutGrid,
  Globe,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Lock,
  Unlock,
  Usb,
  Wifi,
  ChevronDown,
  ChevronRight,
  type LucideIcon,
} from 'lucide-react'

const ICON_MAP: Record<string, LucideIcon> = {
  home: Home,
  terminal: Terminal,
  scrollText: ScrollText,
  folder: Folder,
  activity: Activity,
  monitor: Monitor,
  wrench: Wrench,
  settings: Settings,
  package: Package,
  cpu: Cpu,
  layout: LayoutGrid,
  globe: Globe,
  panelLeftClose: PanelLeftClose,
  panelLeftOpen: PanelLeftOpen,
  search: Search,
  lock: Lock,
  unlock: Unlock,
  usb: Usb,
  wifi: Wifi,
  chevronDown: ChevronDown,
  chevronRight: ChevronRight,
}

export function NavIcon(props: {
  name: string
  size?: number
  strokeWidth?: number
  className?: string
}) {
  const Icon = ICON_MAP[props.name] || Home
  return (
    <Icon
      size={props.size ?? 16}
      strokeWidth={props.strokeWidth ?? 1.75}
      className={props.className}
      aria-hidden
    />
  )
}
