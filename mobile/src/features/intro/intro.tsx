import { useRef, useState, useSyncExternalStore } from 'react'
import {
  Modal,
  Pressable,
  ScrollView,
  type ScrollViewInstance,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native'
import Ionicons from '@expo/vector-icons/Ionicons'
import { SafeAreaView } from 'react-native-safe-area-context'
import { DMSans_400Regular, DMSans_700Bold, useFonts } from '@expo-google-fonts/dm-sans'
import { createMMKV } from 'react-native-mmkv'
import { Button } from '@/features/analysts/ui'
import { themed, useShade, useThemed } from '@/features/shell/data-access/use-palette'

const storage = createMMKV({ id: 'call-lock' })
const seenKey = 'intro-seen'
const listeners = new Set<() => void>()
let open = !storage.getBoolean(seenKey)

function set(next: boolean) {
  open = next
  listeners.forEach((listener) => listener())
}

/** Opens the intro again, for the How it works row in Settings. */
export function showIntro() {
  set(true)
}

function closeIntro() {
  storage.set(seenKey, true)
  set(false)
}

const pages: { icon: keyof typeof Ionicons.glyphMap; color: string; title: string; text: string }[] = [
  {
    icon: 'people',
    color: '#9ecaff',
    title: 'Add an analyst',
    text: 'Paste a public Telegram channel or an X account. Call Lock reads the token calls they post.',
  },
  {
    icon: 'podium',
    color: '#f5c76b',
    title: 'See who calls it right',
    text: 'Every call is priced with CoinGecko data and scored: did it hit its target, how far did it run, where did it close. The leaderboard ranks analysts by hit rate.',
  },
  {
    icon: 'lock-closed',
    color: '#8fe39a',
    title: 'Lock your own call',
    text: 'Set your entry, targets and stop, then sign them with your Solana wallet before the move. Nobody can edit the call after that.',
  },
]

export function Intro() {
  const visible = useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => open,
  )
  // Wait for DM Sans, or the first launch lays text out in the fallback font and clips it.
  const [fontsLoaded, fontError] = useFonts({ DMSans_400Regular, DMSans_700Bold })
  const styles = useThemed(pickStyles)
  const shade = useShade()
  const { width } = useWindowDimensions()
  const scroller = useRef<ScrollViewInstance>(null)
  const [page, setPage] = useState(0)
  const last = page === pages.length - 1

  const go = (next: number) => {
    scroller.current?.scrollTo({ x: next * width, animated: true })
    setPage(next)
  }
  const finish = () => {
    closeIntro()
    setPage(0)
    scroller.current?.scrollTo({ x: 0, animated: false })
  }

  return (
    <Modal
      visible={visible && (fontsLoaded || !!fontError)}
      animationType="fade"
      onRequestClose={finish}
      statusBarTranslucent
    >
      <SafeAreaView style={styles.safe}>
        <View style={styles.top}>
          <View style={styles.brand}>
            <View style={styles.logo}>
              <Ionicons name="lock-closed" size={16} color={shade('#9ecaff')} />
            </View>
            <Text style={styles.brandText}>Call Lock</Text>
          </View>
          {last ? null : (
            <Pressable accessibilityRole="button" onPress={finish} hitSlop={12}>
              <Text style={styles.skip}>Skip</Text>
            </Pressable>
          )}
        </View>
        <ScrollView
          ref={scroller}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(event) => setPage(Math.round(event.nativeEvent.contentOffset.x / width))}
          style={{ flex: 1 }}
        >
          {pages.map((item, index) => (
            <View key={item.title} style={[styles.page, { width }]}>
              <View style={[styles.circle, { backgroundColor: shade('#171b22') }]}>
                <Ionicons name={item.icon} size={64} color={shade(item.color)} />
              </View>
              <Text style={styles.step}>
                STEP {index + 1} OF {pages.length}
              </Text>
              <Text style={styles.title}>{item.title}</Text>
              <Text style={styles.text}>{item.text}</Text>
            </View>
          ))}
        </ScrollView>
        <View style={styles.bottom}>
          <View style={styles.dots}>
            {pages.map((item, index) => (
              <View key={item.title} style={[styles.dot, index === page && styles.dotOn]} />
            ))}
          </View>
          <Button text={last ? 'Get started' : 'Next'} onPress={() => (last ? finish() : go(page + 1))} />
          <Text style={styles.credit}>Data by CoinGecko API</Text>
        </View>
      </SafeAreaView>
    </Modal>
  )
}

const pickStyles = themed((c) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: c('#0e1013') },
    top: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 24,
      paddingTop: 12,
      minHeight: 48,
    },
    brand: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    logo: {
      width: 32,
      height: 32,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c('#153a55'),
    },
    brandText: { color: c('#edf3fb'), fontSize: 18, fontFamily: 'DMSans_700Bold' },
    skip: { color: c('#9ecaff'), fontSize: 16, fontFamily: 'DMSans_700Bold' },
    page: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, gap: 14 },
    circle: {
      width: 144,
      height: 144,
      borderRadius: 72,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 18,
    },
    step: { color: c('#8e9bab'), fontSize: 12, letterSpacing: 1.2, fontFamily: 'DMSans_700Bold' },
    title: {
      color: c('#edf3fb'),
      fontSize: 30,
      lineHeight: 36,
      textAlign: 'center',
      fontFamily: 'DMSans_700Bold',
      letterSpacing: -0.8,
    },
    text: { color: c('#bdc7d4'), fontSize: 16, lineHeight: 24, textAlign: 'center', fontFamily: 'DMSans_400Regular' },
    bottom: { paddingHorizontal: 24, paddingBottom: 24, gap: 16 },
    dots: { flexDirection: 'row', justifyContent: 'center', gap: 8 },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c('#2d3641') },
    dotOn: { width: 24, backgroundColor: c('#9ecaff') },
    credit: { color: c('#6f7d8d'), fontSize: 12, textAlign: 'center', fontFamily: 'DMSans_400Regular' },
  }),
)
