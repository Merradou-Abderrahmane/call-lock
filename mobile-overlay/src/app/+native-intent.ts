export function redirectSystemPath({ path }: { path: string }) {
  if (/^expo-sharing(?:[/?]|$)/.test(path)) return "/call-lock";
  try {
    return new URL(path).hostname === "expo-sharing" ? "/call-lock" : path;
  } catch {
    return path;
  }
}
