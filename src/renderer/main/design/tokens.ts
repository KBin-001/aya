/** AYA V2 design tokens (JS mirror of tokens.scss). */
export const ayaTokens = {
  bgWorkspace: '#FFFFFF',
  bgSidebar: '#F7F8FA',
  bgSecondary: '#F5F6F8',
  bgHover: '#EFF1F4',
  bgSelected: '#EAF2FF',
  textPrimary: '#181D25',
  textSecondary: '#4B5565',
  textMuted: '#8A94A3',
  border: '#E5E7EB',
  accent: '#2563EB',
  accentHover: '#1D4ED8',
  success: '#16A34A',
  warning: '#D97706',
  error: '#DC2626',
  sidebarWidth: 216,
  sidebarCollapsed: 56,
  topbarHeight: 54,
  statusbarHeight: 30,
  navItemHeight: 42,
  controlHeight: 34,
  radius: 8,
  pagePad: 28,
  sectionGap: 24,
} as const

export type AyaTokens = typeof ayaTokens
