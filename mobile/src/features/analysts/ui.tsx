import { useState } from 'react'
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import Svg, { Line, Path } from 'react-native-svg'
import { assetUrl, money } from '../call-lock/api'
import type { Platform, Point } from './api'
import { themed, useShade, useThemed } from '@/features/shell/data-access/use-palette'

export const coingeckoUrl = 'https://www.coingecko.com/en/api'

export function Header({ badge }: { badge?: string }) {
  const styles = useStyles()
  const shade = useShade()
  return (
    <View style={styles.top}>
      <View style={styles.logo}>
        <Ionicons name="lock-closed" size={18} color={shade('#9ecaff')} />
      </View>
      <Text style={styles.wordmark}>Call Lock</Text>
      {badge ? <Text style={styles.badge}>{badge}</Text> : null}
    </View>
  )
}

type IconName = keyof typeof Ionicons.glyphMap

export function Stat({
  label,
  value,
  tone,
  icon,
  accent,
}: {
  label: string
  value: string
  tone?: 'good' | 'bad'
  icon?: IconName
  accent?: string
}) {
  const styles = useStyles()
  const shade = useShade()
  const color = tone === 'good' ? shade('#8fe39a') : tone === 'bad' ? shade('#ff9d92') : shade(accent ?? '#9ecaff')
  return (
    <View style={styles.stat}>
      {icon ? <Ionicons name={icon} size={14} color={color} /> : null}
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        style={[styles.statValue, tone === 'good' && styles.goodText, tone === 'bad' && styles.badText]}
      >
        {value}
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  )
}

export function Link({ href, children }: { href: string; children: string }) {
  const styles = useStyles()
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
  const styles = useStyles()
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

const swatches = ['#7c5cff', '#2f80ed', '#0aa5b8', '#16a36a', '#e08a00', '#e0457b', '#8a5cf6']

/** A steady color picked from a name, for letter badges. */
export function swatch(seed: string) {
  let hash = 0
  for (const char of seed) hash = (hash * 31 + char.charCodeAt(0)) >>> 0
  return swatches[hash % swatches.length]
}

/** A round picture with a colored letter badge when there is none or it fails to load. */
function Picture({ uri, seed, size }: { uri?: string | null; seed: string; size: number }) {
  const [failed, setFailed] = useState(false)
  const letter =
    seed
      .replace(/[^a-z0-9]/gi, '')
      .charAt(0)
      .toUpperCase() || '?'
  if (uri && !failed) {
    return (
      <Image
        accessibilityIgnoresInvertColors
        source={{ uri }}
        onError={() => setFailed(true)}
        style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: swatch(seed) }}
      />
    )
  }
  return (
    <View
      style={{
        width: size,
        height: size,
        borderRadius: size / 2,
        backgroundColor: swatch(seed),
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <Text style={{ color: '#ffffff', fontFamily: 'DMSans_700Bold', fontSize: size * 0.42 }}>{letter}</Text>
    </View>
  )
}

export const platformColor: Record<Platform, string> = { telegram: '#2aabee', x: '#111418' }

/** An analyst's profile picture with a Telegram or X mark in the corner. */
export function Avatar({
  uri,
  handle,
  platform,
  size = 44,
}: {
  uri?: string | null
  handle: string
  platform: Platform
  size?: number
}) {
  const shade = useShade()
  const mark = Math.round(size * 0.42)
  return (
    <View style={{ width: size, height: size }}>
      <Picture uri={assetUrl(uri)} seed={handle} size={size} />
      <View
        style={{
          position: 'absolute',
          right: -3,
          bottom: -3,
          width: mark,
          height: mark,
          borderRadius: mark / 2,
          backgroundColor: platformColor[platform],
          borderColor: shade('#171b22'),
          borderWidth: 2,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Ionicons name={platform === 'x' ? 'logo-x' : 'paper-plane'} size={mark * 0.52} color="#ffffff" />
      </View>
    </View>
  )
}

/** A coin's logo, or its first letter on a colored badge. */
export function CoinLogo({ uri, symbol, size = 36 }: { uri?: string | null; symbol: string; size?: number }) {
  return <Picture uri={uri} seed={symbol} size={size} />
}

/** A small rounded label with an optional icon. */
export function Pill({
  text,
  icon,
  tone = 'info',
}: {
  text: string
  icon?: IconName
  tone?: 'info' | 'good' | 'bad' | 'warn' | 'muted'
}) {
  const styles = useStyles()
  const shade = useShade()
  const colors = {
    info: ['#153a55', '#b3d6ff'],
    good: ['#12261a', '#8fe39a'],
    bad: ['#2a1618', '#ff9d92'],
    warn: ['#2b2412', '#f5c76b'],
    muted: ['#242c36', '#bdc7d4'],
  }[tone]
  return (
    <View style={[styles.pill, { backgroundColor: shade(colors[0]) }]}>
      {icon ? <Ionicons name={icon} size={12} color={shade(colors[1])} /> : null}
      <Text style={[styles.pillText, { color: shade(colors[1]) }]}>{text}</Text>
    </View>
  )
}

/** Hourly closes after the call, with the call price as a dashed baseline. */
export function PeakChart({ series, callPrice }: { series: Point[]; callPrice: number }) {
  const styles = useStyles()
  const shade = useShade()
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
        <Line
          x1={8}
          x2={width - 8}
          y1={y(callPrice)}
          y2={y(callPrice)}
          stroke={shade('#4a5868')}
          strokeDasharray="4 5"
        />
        <Path d={path} stroke={up ? shade('#8fe39a') : shade('#ff9d92')} strokeWidth={2.2} fill="none" />
      </Svg>
      <Text style={styles.caption}>Dashed line: call price {money(callPrice)} · hourly closes</Text>
    </View>
  )
}

const pickStyles = themed((c) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: c('#0e1013') },
    content: { padding: 22, gap: 14, paddingBottom: 28, width: '100%', maxWidth: 620, alignSelf: 'center' },
    top: { flexDirection: 'row', gap: 10, alignItems: 'center', marginBottom: 6 },
    logo: {
      width: 38,
      height: 38,
      borderRadius: 14,
      backgroundColor: c('#17354a'),
      alignItems: 'center',
      justifyContent: 'center',
    },
    logoText: { color: c('#9ecaff'), fontSize: 22, fontFamily: 'DMSans_700Bold' },
    wordmark: { color: c('#edf3fb'), fontSize: 18, fontFamily: 'DMSans_700Bold', flex: 1 },
    badge: {
      color: c('#a7cde9'),
      backgroundColor: c('#1c2c39'),
      borderRadius: 12,
      paddingVertical: 7,
      paddingHorizontal: 10,
      fontSize: 10,
      fontFamily: 'DMSans_700Bold',
      letterSpacing: 1.1,
    },
    title: { color: c('#edf3fb'), fontSize: 34, lineHeight: 39, fontFamily: 'DMSans_700Bold', letterSpacing: -1.2 },
    section: { color: c('#edf3fb'), fontSize: 19, fontFamily: 'DMSans_700Bold' },
    body: { color: c('#bdc7d4'), fontSize: 15, lineHeight: 21, fontFamily: 'DMSans_400Regular' },
    caption: { color: c('#8e9bab'), fontSize: 12, lineHeight: 17, fontFamily: 'DMSans_400Regular' },
    card: {
      backgroundColor: c('#171b22'),
      borderRadius: 24,
      padding: 16,
      gap: 10,
      borderColor: c('#2d3641'),
      borderWidth: 1,
    },
    label: { color: c('#bbc8d7'), fontSize: 12, lineHeight: 17, fontFamily: 'DMSans_700Bold', letterSpacing: 0.3 },
    input: {
      minHeight: 50,
      color: c('#edf3fb'),
      backgroundColor: c('#202731'),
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
      backgroundColor: c('#242c36'),
      justifyContent: 'center',
      alignItems: 'center',
      flex: 1,
    },
    activeChip: { backgroundColor: c('#153a55'), borderColor: c('#9ecaff'), borderWidth: 1 },
    chipText: { color: c('#bdc7d4'), fontFamily: 'DMSans_700Bold' },
    activeText: { color: c('#b3d6ff') },
    stats: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    stat: { flexGrow: 1, flexBasis: '22%', backgroundColor: c('#1c222b'), borderRadius: 16, padding: 10, gap: 2 },
    statValue: { color: c('#edf3fb'), fontSize: 18, fontFamily: 'DMSans_700Bold', fontVariant: ['tabular-nums'] },
    statLabel: { color: c('#8e9bab'), fontSize: 11, fontFamily: 'DMSans_700Bold', letterSpacing: 0.3 },
    goodText: { color: c('#8fe39a') },
    badText: { color: c('#ff9d92') },
    rank: { color: c('#8e9bab'), fontSize: 17, fontFamily: 'DMSans_700Bold', textAlign: 'center' },
    rankBox: { width: 34, alignItems: 'center', gap: 1 },
    button: {
      minHeight: 52,
      backgroundColor: c('#9ecaff'),
      borderRadius: 26,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 14,
    },
    secondary: { backgroundColor: c('#263444') },
    buttonText: { color: c('#06243b'), fontFamily: 'DMSans_700Bold', fontSize: 16, textAlign: 'center' },
    secondaryText: { color: c('#b3d6ff') },
    quiet: { opacity: 0.55 },
    progress: { color: c('#a9d3ff'), fontFamily: 'DMSans_700Bold' },
    error: {
      color: c('#ffb5ad'),
      backgroundColor: c('#392325'),
      padding: 12,
      borderRadius: 14,
      fontFamily: 'DMSans_400Regular',
    },
    link: { color: c('#a7caef'), fontSize: 13, fontFamily: 'DMSans_700Bold' },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: 10,
      paddingVertical: 4,
      paddingHorizontal: 8,
      alignSelf: 'flex-start',
    },
    pillText: { fontSize: 11, fontFamily: 'DMSans_700Bold', letterSpacing: 0.3 },
    linkHit: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' },
  }),
)

export function useStyles() {
  return useThemed(pickStyles)
}
