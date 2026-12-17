export type Device = {
  ip: string
  mac: string
  interface_name: string
  state: string
  hostname: string | null
  custom_name: string | null
  trusted: boolean
  notes: string | null
  category: string | null
  first_seen: string | null
  last_seen: string | null
}

export type NetworkSnapshot = {
  interface_name: string | null
  interface_kind: string | null
  ipv4: string | null
  gateway: string | null
  prefix_length: number | null
  devices: Device[]
  scanned_at: string
  note: string | null
}

export type Page = 'dashboard' | 'devices' | 'map' | 'access' | 'speed' | 'tools' | 'activity' | 'notifications' | 'settings'

export const isDesktop = () => '__TAURI_INTERNALS__' in window
