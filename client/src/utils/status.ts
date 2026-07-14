// Presence-status colours, matching the web client's DeskStatus palette.
export function statusColor(status?: string): number {
  switch (status) {
    case 'AWAY':
      return 0xe8a33d
    case 'DO_NOT_DISTURB':
      return 0xe01e5a
    case 'FOCUS_MODE':
      return 0x8b5cf6
    case 'CUSTOM':
      return 0x9aa0a6
    case 'ACTIVE':
    default:
      return 0x2bac76
  }
}

export function statusLabel(status?: string): string {
  switch (status) {
    case 'AWAY':
      return 'Away'
    case 'DO_NOT_DISTURB':
      return 'Do not disturb'
    case 'FOCUS_MODE':
      return 'Focused'
    case 'CUSTOM':
      return 'Custom'
    default:
      return 'Active'
  }
}
