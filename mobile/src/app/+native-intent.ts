export function redirectSystemPath({ path }: { path: string }) {
  if (/^expo-sharing(?:[/?]|$)/.test(path)) return '/analysts'
  try {
    return new URL(path).hostname === 'expo-sharing' ? '/analysts' : path
  } catch {
    return path
  }
}
