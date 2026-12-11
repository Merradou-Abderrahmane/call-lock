import { useTheme } from './use-theme'

/** Light-mode counterparts for the dark Call Lock colors. Colors not listed stay the same in both themes. */
const LIGHT: Record<string, string> = {
  '#0e1013': '#f4f6fa',
  '#17354a': '#dbeafe',
  '#9ecaff': '#1d6fd1',
  '#06243b': '#ffffff',
  '#edf3fb': '#0f172a',
  '#a7cde9': '#1e4e79',
  '#1c2c39': '#e0ecf8',
  '#bdc7d4': '#334155',
  '#8e9bab': '#64748b',
  '#171b22': '#ffffff',
  '#2d3641': '#e2e8f0',
  '#bbc8d7': '#475569',
  '#202731': '#f1f5f9',
  '#242c36': '#eef2f7',
  '#153a55': '#dbeafe',
  '#b3d6ff': '#1d4ed8',
  '#1c222b': '#f1f5f9',
  '#8fe39a': '#15803d',
  '#ff9d92': '#dc2626',
  '#6f7d8d': '#94a3b8',
  '#263444': '#e0ecf8',
  '#a9d3ff': '#1d6fd1',
  '#ffb5ad': '#b91c1c',
  '#392325': '#fee2e2',
  '#a7caef': '#1d6fd1',
  '#1c2831': '#eef4fb',
  '#b9f3bc': '#15803d',
  '#8794a3': '#94a3b8',
  '#748190': '#94a3b8',
  '#4a5868': '#94a3b8',
  '#ff938e': '#dc2626',
  '#547287': '#94a3b8',
  '#131920': '#eef2f7',
  '#aebbc9': '#64748b',
  '#12261a': '#dcfce7',
  '#2a1618': '#fee2e2',
  '#2b2412': '#fef3c7',
  '#f5c76b': '#b45309',
  '#1a2233': '#eef2ff',
  '#c4b5fd': '#6d28d9',
}

export type Shade = (hex: string) => string

const dark: Shade = (hex) => hex
const light: Shade = (hex) => LIGHT[hex.toLowerCase()] ?? hex

/** Returns the color for the active theme, given its dark-mode value. */
export function useShade(): Shade {
  return useTheme().isLight ? light : dark
}

/** Builds a style sheet once per theme from its dark-mode colors. */
export function themed<T>(build: (c: Shade) => T): (isLight: boolean) => T {
  const forDark = build(dark)
  const forLight = build(light)
  return (isLight) => (isLight ? forLight : forDark)
}

export function useThemed<T>(pick: (isLight: boolean) => T): T {
  return pick(useTheme().isLight)
}
