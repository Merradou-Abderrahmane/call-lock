import { Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import Svg, { Line, Path } from 'react-native-svg'
import { money } from '../call-lock/api'
import type { Point } from './api'

export const coingeckoUrl = 'https://www.coingecko.com/en/api'

export function Header({ badge }: { badge?: string }) {
  return (
    <View style={styles.top}>
      <View style={styles.logo}>
        <Text style={styles.logoText}>⌁</Text>
      </View>
      <Text style={styles.wordmark}>Call Lock</Text>
      {badge ? <Text style={styles.badge}>{badge}</Text> : null}
    </View>
  )
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: 'good' | 'bad' }) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statValue, tone === 'good' && styles.goodText, tone === 'bad' && styles.badText]}>
        {value}
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  )
}

export function Link({ href, children }: { href: string; children: string }) {
  return (
    <Pressable
      accessibilityRole="link"
      style={styles.linkHit}
      onPress={() => void Linking.openURL(href).catch(() => undefined)}
    >
      <Text style={styles.link}>{children}</Text>
    </Pressable>
  )
}

export function Button({
  text,
  onPress,
  secondary,
  disabled,
}: {
  text: string
  onPress: () => void
  secondary?: boolean
  disabled?: boolean
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, secondary && styles.secondary, (disabled || pressed) && styles.quiet]}
    >
      <Text style={[styles.buttonText, secondary && styles.secondaryText]}>{text}</Text>
    </Pressable>
  )
}

/** Hourly closes after the call, with the call price as a dashed baseline. */
export function PeakChart({ series, callPrice }: { series: Point[]; callPrice: number }) {
  if (series.length < 2) return <Text style={styles.caption}>Waiting for more hourly candles.</Text>
  const width = 320
  const height = 110
  const prices = series.map((point) => point.price)
  const floor = Math.min(...prices, callPrice)
  const range = Math.max(...prices, callPrice) - floor || floor * 0.04
  const x = (index: number) => 8 + ((width - 16) * index) / (series.length - 1)
  const y = (price: number) => height - 8 - ((price - floor) / range) * (height - 16)
  const path = series.map((point, index) => `${index ? 'L' : 'M'}${x(index)} ${y(point.price)}`).join(' ')
  const up = series[series.length - 1].price >= callPrice
  return (
    <View>
      <Svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} accessibilityLabel="Price after the call">
        <Line x1={8} x2={width - 8} y1={y(callPrice)} y2={y(callPrice)} stroke="#4a5868" strokeDasharray="4 5" />
        <Path d={path} stroke={up ? '#8fe39a' : '#ff9d92'} strokeWidth={2.2} fill="none" />
      </Svg>
      <Text style={styles.caption}>Dashed line: call price {money(callPrice)} · hourly closes</Text>
    </View>
  )
}

export const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#0e1013' },
  content: { padding: 22, gap: 14, paddingBottom: 28, width: '100%', maxWidth: 620, alignSelf: 'center' },
  top: { flexDirection: 'row', gap: 10, alignItems: 'center', marginBottom: 6 },
  logo: {
    width: 38,
    height: 38,
    borderRadius: 14,
    backgroundColor: '#17354a',
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoText: { color: '#9ecaff', fontSize: 22, fontFamily: 'DMSans_700Bold' },
  wordmark: { color: '#edf3fb', fontSize: 18, fontFamily: 'DMSans_700Bold', flex: 1 },
  badge: {
    color: '#a7cde9',
    backgroundColor: '#1c2c39',
    borderRadius: 12,
    paddingVertical: 7,
    paddingHorizontal: 10,
    fontSize: 10,
    fontFamily: 'DMSans_700Bold',
    letterSpacing: 1.1,
  },
  title: { color: '#edf3fb', fontSize: 34, lineHeight: 39, fontFamily: 'DMSans_700Bold', letterSpacing: -1.2 },
  section: { color: '#edf3fb', fontSize: 19, fontFamily: 'DMSans_700Bold' },
  body: { color: '#bdc7d4', fontSize: 15, lineHeight: 21, fontFamily: 'DMSans_400Regular' },
  caption: { color: '#8e9bab', fontSize: 12, lineHeight: 17, fontFamily: 'DMSans_400Regular' },
  card: { backgroundColor: '#171b22', borderRadius: 24, padding: 16, gap: 10, borderColor: '#2d3641', borderWidth: 1 },
  label: { color: '#bbc8d7', fontSize: 12, lineHeight: 17, fontFamily: 'DMSans_700Bold', letterSpacing: 0.3 },
  input: {
    minHeight: 50,
    color: '#edf3fb',
    backgroundColor: '#202731',
    borderRadius: 14,
    paddingHorizontal: 12,
    fontFamily: 'DMSans_400Regular',
    fontSize: 16,
  },
  multiline: { minHeight: 96, paddingTop: 12, textAlignVertical: 'top' },
  row: { flexDirection: 'row', gap: 8, alignItems: 'center' },
  chip: {
    minHeight: 44,
    borderRadius: 16,
    backgroundColor: '#242c36',
    justifyContent: 'center',
    alignItems: 'center',
    flex: 1,
  },
  activeChip: { backgroundColor: '#153a55', borderColor: '#9ecaff', borderWidth: 1 },
  chipText: { color: '#bdc7d4', fontFamily: 'DMSans_700Bold' },
  activeText: { color: '#b3d6ff' },
  stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  stat: { flexGrow: 1, flexBasis: '22%', backgroundColor: '#1c222b', borderRadius: 16, padding: 10, gap: 2 },
  statValue: { color: '#edf3fb', fontSize: 18, fontFamily: 'DMSans_700Bold', fontVariant: ['tabular-nums'] },
  statLabel: { color: '#8e9bab', fontSize: 11, fontFamily: 'DMSans_700Bold', letterSpacing: 0.3 },
  goodText: { color: '#8fe39a' },
  badText: { color: '#ff9d92' },
  rank: { color: '#6f7d8d', fontSize: 15, fontFamily: 'DMSans_700Bold', width: 26 },
  button: {
    minHeight: 52,
    backgroundColor: '#9ecaff',
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 14,
  },
  secondary: { backgroundColor: '#263444' },
  buttonText: { color: '#06243b', fontFamily: 'DMSans_700Bold', fontSize: 16, textAlign: 'center' },
  secondaryText: { color: '#b3d6ff' },
  quiet: { opacity: 0.55 },
  progress: { color: '#a9d3ff', fontFamily: 'DMSans_700Bold' },
  error: {
    color: '#ffb5ad',
    backgroundColor: '#392325',
    padding: 12,
    borderRadius: 14,
    fontFamily: 'DMSans_400Regular',
  },
  link: { color: '#a7caef', fontSize: 13, fontFamily: 'DMSans_700Bold' },
  linkHit: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' },
})
