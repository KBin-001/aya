/** AYA V2 design tokens (JS mirror of tokens.scss). */
export const ayaTokens = {
  bgWorkspace: '#FFFFFF',
  bgSidebar: '#F7F8FA',
  bgSecondary: '#F5F6F8',
  bgHover: '#EFF1F4',
  bgSelected: '#EAF2FF',
  textPrimary: '#181D25',
  textSecondary: '#667085',
  textMuted: '#8A94A3',
  border: '#E5E7EB',
  accent: '#2563EB',
  accentHover: '#1D4ED8',
  success: '#16A34A',
  warning: '#D97706',
  error: '#DC2626',
  sidebarWidth: 200,
  sidebarCollapsed: 52,
  topbarHeight: 48,
  statusbarHeight: 28,
  radius: 6,
} as const

export type AyaTokens = typeof ayaTokens
