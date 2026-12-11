import { Stack } from 'expo-router'
import { useShade } from '@/features/shell/data-access/use-palette'

export default function AnalystsLayout() {
  const shade = useShade()
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: shade('#0e1013') } }} />
}
