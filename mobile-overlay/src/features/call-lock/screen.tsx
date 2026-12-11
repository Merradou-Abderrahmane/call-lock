import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Pressable,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { getAddMemoInstruction } from '@solana-program/memo'
import { useMobileWallet } from '@wallet-ui/react-native-kit'
import { useIncomingShare } from 'expo-sharing'
import * as SecureStore from 'expo-secure-store'
import { notificationAsync, NotificationFeedbackType } from 'expo-haptics'
import { DMSans_400Regular, DMSans_700Bold, useFonts } from '@expo-google-fonts/dm-sans'
import {
  confirm,
  getCall,
  getReplay,
  money,
  prepare,
  readSharedText,
  type Challenge,
  type Pending,
  type Published,
  type Replay,
  type Terms,
} from './api'
import Ionicons from '@expo/vector-icons/Ionicons'
import { CoinLogo } from '../analysts/ui'
import { ReplayChart } from './replay-chart'
import { memoMatchesNetwork, network } from './network'
import { useAppCluster } from '@/features/cluster/data-access/cluster-provider'
import { themed, useShade, useThemed } from '@/features/shell/data-access/use-palette'

const SOL = 'So11111111111111111111111111111111111111112'
const receiptKey = 'call-lock-receipt'
const submittedKey = 'call-lock-pending'
const brandUrl = 'https://www.coingecko.com/en/api'
const outcomes: Record<string, string> = {
  open: 'Call active',
  no_entry: 'Entry untouched',
  stopped: 'Stop observed',
  targets_complete: 'All targets observed',
  expired: 'Expired after entry',
  ambiguous: 'Ambiguous sequence',
  insufficient_data: 'Incomplete market evidence',
  needs_review: 'Needs review',
}
const defaultDraft = { mint: '', low: '', high: '', targets: '', stop: '' }
type Phase = 'connect' | 'prepare' | 'sign' | 'confirm' | 'replay'
const activity: Record<Phase, string> = {
  connect: 'Connecting wallet…',
  prepare: 'Finding a market pool…',
  sign: 'Waiting for wallet…',
  confirm: `Checking ${network.name} confirmation…`,
  replay: 'Fetching CoinGecko candles…',
}
function describeError(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.'
}

export function CallLockScreen() {
  const styles = useThemed(pickStyles)
  const shade = useShade()
  const { account, chain, connect, sendTransactions } = useMobileWallet()
  const { cluster: appCluster, setCluster, updateClusterUrl } = useAppCluster()
  const { sharedPayloads, clearSharedPayloads } = useIncomingShare()
  const [fontReady, fontError] = useFonts({ DMSans_400Regular, DMSans_700Bold })
  const [draft, setDraft] = useState(defaultDraft)
  const [hours, setHours] = useState(168)
  const [source, setSource] = useState('')
  const [challenge, setChallenge] = useState<Challenge | null>(null)
  const [pending, setPending] = useState<Pending | null>(null)
  const [published, setPublished] = useState<Published | null>(null)
  const [replay, setReplay] = useState<Replay | null>(null)
  const [restored, setRestored] = useState(false)
  const [phase, setPhase] = useState<Phase | null>(null)
  const [error, setError] = useState('')
  const operation = useRef(false)
  const sharedText = sharedPayloads.find(
    (payload) => !payload.shareType || payload.shareType === 'text' || payload.shareType === 'url',
  )?.value

  // Apply an incoming share once while rendering, then release it from the share store.
  // A pending transaction stays visible until the user resolves it.
  const [appliedShare, setAppliedShare] = useState<string | null>(null)
  if (!sharedText && appliedShare !== null) setAppliedShare(null)
  if (restored && sharedText && sharedText !== appliedShare && !phase && !pending) {
    setAppliedShare(sharedText)
    setSource(sharedText.slice(0, 1000))
    setDraft(readSharedText(sharedText))
    setPublished(null)
    setChallenge(null)
    setReplay(null)
    setError('')
  }

  // A local QA build points the template's Localhost cluster at the loopback test validator.
  useEffect(() => {
    if (!network.rpcUrl || appCluster.id === network.chain) return
    updateClusterUrl(network.chain, network.rpcUrl)
    setCluster(network.chain)
  }, [appCluster.id, setCluster, updateClusterUrl])

  useEffect(() => {
    if (sharedText && sharedText === appliedShare) clearSharedPayloads()
  }, [sharedText, appliedShare, clearSharedPayloads])

  useEffect(() => {
    let current = true
    async function restore() {
      const [signed, lastId] = await Promise.all([
        SecureStore.getItemAsync(submittedKey),
        SecureStore.getItemAsync(receiptKey),
      ])
      if (!current || operation.current) return
      if (signed) {
        setPending(JSON.parse(signed) as Pending)
      } else if (lastId) {
        const lastCall = await getCall(lastId)
        if (current && !operation.current) setPublished(lastCall)
      }
    }
    void restore()
      .catch(() => undefined)
      .finally(() => {
        if (current) setRestored(true)
      })
    return () => {
      current = false
    }
    // A new share replaces the visible draft, but a pending transaction remains recoverable.
  }, [])

  async function run(kind: Phase, work: () => Promise<void>) {
    if (operation.current) return
    operation.current = true
    setPhase(kind)
    setError('')
    try {
      await work()
    } catch (failure) {
      setError(describeError(failure))
    } finally {
      operation.current = false
      setPhase(null)
    }
  }

  async function submitConfirmation(item: Pending) {
    const result = await confirm(item)
    if ('status' in result) {
      setError(`Submitted to ${network.name}. Check confirmation in a moment.`)
      return
    }
    setPending(null)
    setChallenge(null)
    setPublished(result)
    void SecureStore.setItemAsync(receiptKey, result.id)
      .then(() => SecureStore.deleteItemAsync(submittedKey))
      .catch(() => undefined)
    void notificationAsync(NotificationFeedbackType.Success).catch(() => undefined)
  }

  function validateDraft(): Terms {
    const entryLow = Number(draft.low)
    const entryHigh = draft.high.trim() ? Number(draft.high) : entryLow
    const targets = draft.targets.split(',').map((value) => Number(value.trim()))
    const stop = draft.stop.trim() ? Number(draft.stop) : null
    const valid = (value: number) => Number.isFinite(value) && value > 0
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(draft.mint.trim()))
      throw new Error('Enter the token’s Solana mint address.')
    if (!valid(entryLow) || !valid(entryHigh) || entryLow > entryHigh) throw new Error('Enter a valid USD entry range.')
    if (
      targets.length > 3 ||
      targets.some((target, index) => !valid(target) || target <= (index ? targets[index - 1] : entryHigh))
    )
      throw new Error('Enter one to three increasing targets above the entry.')
    if (stop !== null && (!valid(stop) || stop >= entryLow))
      throw new Error('The optional stop must be below the entry range.')
    return { mint: draft.mint.trim(), entryLow, entryHigh, targets, stop, hours }
  }

  function onPrepare() {
    Keyboard.dismiss()
    void run(account ? 'prepare' : 'connect', async () => {
      validateDraft()
      if (!account) {
        await connect()
        return
      }
      if (chain !== network.chain) throw new Error(`Switch the app wallet network to ${network.name}.`)
      const prepared = await prepare(validateDraft(), account.address.toString())
      if (!memoMatchesNetwork(prepared.memo)) {
        throw new Error(`The Call Lock API prepared a call for another network. Expected ${network.name}.`)
      }
      setChallenge(prepared)
    })
  }

  function sign() {
    if (!challenge) return
    void run('sign', async () => {
      if (chain !== network.chain || account?.address.toString() !== challenge.wallet) {
        setChallenge(null)
        throw new Error(`Reconnect the prepared wallet on ${network.name} and review the call again.`)
      }
      if (Date.now() >= challenge.expiresAt) {
        setChallenge(null)
        throw new Error('This signing request expired. Review the call again.')
      }
      const signature = await sendTransactions([getAddMemoInstruction({ memo: challenge.memo })])
      const item = { id: challenge.id, signature }
      setPending(item)
      await SecureStore.setItemAsync(submittedKey, JSON.stringify(item)).catch(() => undefined)
      setPhase('confirm')
      await submitConfirmation(item)
    })
  }

  function reset() {
    setChallenge(null)
    setPublished(null)
    setReplay(null)
    setSource('')
    setDraft(defaultDraft)
    setError('')
    void SecureStore.deleteItemAsync(receiptKey).catch(() => undefined)
  }

  const priceField = (label: string, key: keyof typeof defaultDraft, placeholder: string, numeric = false) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={draft[key]}
        placeholder={placeholder}
        placeholderTextColor={shade('#8794a3')}
        editable={!phase}
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType={numeric ? 'decimal-pad' : 'default'}
        onChangeText={(value) => setDraft((old) => ({ ...old, [key]: value }))}
        style={styles.input}
      />
    </View>
  )

  if (!fontReady && !fontError)
    return (
      <View style={styles.loading}>
        <ActivityIndicator color={shade('#9ecaff')} />
      </View>
    )
  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.safe} behavior="height">
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.content}>
          <View style={styles.top}>
            <View style={styles.logo}>
              <Ionicons name="lock-closed" size={18} color={shade('#9ecaff')} />
            </View>
            <Text style={styles.wordmark}>Call Lock</Text>
            <Text style={styles.network}>{network.badge}</Text>
          </View>
          <Text style={styles.title}>
            {published
              ? 'Call locked.'
              : pending
                ? 'Check your lock.'
                : challenge
                  ? 'Review the call.'
                  : 'Lock a spot call.'}
          </Text>
          {phase && (
            <Text accessibilityLiveRegion="polite" style={styles.progress}>
              {activity[phase]}
            </Text>
          )}
          {!!error && (
            <Text accessibilityLiveRegion="polite" style={styles.error}>
              {error}
            </Text>
          )}

          {published ? (
            <>
              <TermsCard challenge={published}>
                <Text style={styles.good}>{network.verified}</Text>
                <TransactionLink signature={published.signature} />
              </TermsCard>
              <View style={styles.card}>
                <Text style={styles.section}>Market replay</Text>
                <Text style={styles.body}>Hourly USD closes. Intrahour touches are outside this model.</Text>
                {replay && (
                  <>
                    <Text style={styles.good}>{outcomes[replay.status] ?? 'Awaiting market evidence'}</Text>
                    <ReplayChart key={replay.asOf} replay={replay} terms={published.terms} />
                  </>
                )}
                <Button
                  text={replay ? 'Refresh replay' : 'Load replay'}
                  secondary
                  disabled={!!phase}
                  onPress={() => void run('replay', async () => setReplay(await getReplay(published.id)))}
                />
              </View>
              <Button
                text="Share call"
                disabled={!!phase}
                onPress={() =>
                  void Share.share({
                    message: `Call Lock · ${published.market.name}\nEntry ${money(published.terms.entryLow)}–${money(published.terms.entryHigh)}\nTargets ${published.terms.targets.map(money).join(' / ')}\n${network.explorer(published.signature) ?? `Local test validator signature ${published.signature} (QA only)`}\nData by CoinGecko API`,
                  }).catch((failure) => setError(describeError(failure)))
                }
              />
              <Button text="New call" secondary disabled={!!phase} onPress={reset} />
            </>
          ) : pending ? (
            <View style={styles.card}>
              <Text style={styles.body}>
                Your wallet submitted the transaction. You can check it again without signing twice.
              </Text>
              <TransactionLink signature={pending.signature} />
              <Button
                text="Check confirmation"
                disabled={!!phase}
                onPress={() => void run('confirm', () => submitConfirmation(pending))}
              />
              <Button
                text="Dismiss local recovery"
                secondary
                disabled={!!phase}
                onPress={() => {
                  setPending(null)
                  setChallenge(null)
                  setError('')
                  void SecureStore.deleteItemAsync(submittedKey).catch(() => undefined)
                }}
              />
            </View>
          ) : challenge ? (
            <>
              <TermsCard challenge={challenge}>
                <Text style={styles.body}>
                  The signed Memo commits these levels on {network.name}. Your wallet pays the network fee.
                </Text>
              </TermsCard>
              <Button text="Approve in wallet" disabled={!!phase} onPress={sign} />
              <Button text="Edit levels" secondary disabled={!!phase} onPress={() => setChallenge(null)} />
            </>
          ) : (
            <>
              <Text style={styles.body}>
                Share a message from another app or enter the levels here. Confirm the numbers before signing.
              </Text>
              {source ? (
                <View style={styles.source}>
                  <Text style={styles.label}>SHARED MESSAGE</Text>
                  <Text style={styles.body} numberOfLines={3}>
                    {source}
                  </Text>
                </View>
              ) : null}
              <View style={styles.card}>
                {priceField('Token mint', 'mint', 'Paste the Solana mint')}
                <Button
                  text="Use SOL"
                  secondary
                  disabled={!!phase}
                  onPress={() => setDraft((old) => ({ ...old, mint: SOL }))}
                />
                <View style={styles.row}>
                  {priceField('Entry low · USD', 'low', '0.00', true)}
                  {priceField('Entry high · optional', 'high', 'Same as low', true)}
                </View>
                {priceField('Targets · USD', 'targets', 'Separate up to three with commas')}
                {priceField('Stop · optional', 'stop', '0.00', true)}
                <Text style={styles.label}>CALL DURATION</Text>
                <View style={styles.row}>
                  {[24, 72, 168].map((value) => (
                    <Pressable
                      key={value}
                      accessibilityRole="button"
                      accessibilityState={{ selected: hours === value }}
                      disabled={!!phase}
                      onPress={() => setHours(value)}
                      style={[styles.chip, hours === value && styles.activeChip]}
                    >
                      <Text style={[styles.label, hours === value && styles.activeText]}>
                        {value / 24} day{value === 24 ? '' : 's'}
                      </Text>
                    </Pressable>
                  ))}
                </View>
              </View>
              <Button
                text={account ? 'Review call' : 'Connect wallet'}
                disabled={!!phase || !restored}
                onPress={onPrepare}
              />
            </>
          )}
          {network.rpcUrl ? (
            <Text accessibilityRole="text" style={styles.error}>
              Local QA build: calls are signed on a local test validator, not devnet. Market data may be a QA fixture.
            </Text>
          ) : null}
          <Link href={brandUrl}>Data by CoinGecko API</Link>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

function TermsCard({ challenge, children }: { challenge: Challenge; children: ReactNode }) {
  const styles = useThemed(pickStyles)
  const { terms, market } = challenge
  return (
    <View style={styles.card}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <CoinLogo uri={market.image} symbol={market.name.split(' / ')[0]} />
        <Text style={[styles.section, { flex: 1 }]}>{market.name}</Text>
      </View>
      <Text selectable style={styles.body}>
        {terms.mint}
      </Text>
      <Text style={styles.metric}>
        {money(terms.entryLow)}
        {terms.entryLow < terms.entryHigh ? `–${money(terms.entryHigh)}` : ''}
      </Text>
      <Text style={styles.label}>ENTRY RANGE · USD</Text>
      <Text style={styles.body}>Targets {terms.targets.map(money).join(' / ')}</Text>
      <Text style={styles.body}>
        Stop {terms.stop === null ? 'omitted' : money(terms.stop)} · {terms.hours / 24}d duration
      </Text>
      {children}
    </View>
  )
}

function TransactionLink({ signature }: { signature: string }) {
  const styles = useThemed(pickStyles)
  const href = network.explorer(signature)
  return href ? (
    <Link href={href}>View transaction</Link>
  ) : (
    <Text selectable style={styles.body}>
      Local signature {signature}
    </Text>
  )
}

function Link({ href, children }: { href: string; children: string }) {
  const styles = useThemed(pickStyles)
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

function Button({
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
  const styles = useThemed(pickStyles)
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.button, secondary && styles.secondary, (disabled || pressed) && styles.quiet]}
    >
      <Text style={[styles.buttonText, secondary && styles.activeText]}>{text}</Text>
    </Pressable>
  )
}

const pickStyles = themed((c) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: c('#0e1013') },
    loading: { flex: 1, backgroundColor: c('#0e1013'), justifyContent: 'center' },
    content: { padding: 22, gap: 14, paddingBottom: 28, width: '100%', maxWidth: 620, alignSelf: 'center' },
    top: { flexDirection: 'row', gap: 10, alignItems: 'center', marginBottom: 10 },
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
    network: {
      color: c('#a7cde9'),
      backgroundColor: c('#1c2c39'),
      borderRadius: 12,
      paddingVertical: 7,
      paddingHorizontal: 10,
      fontSize: 10,
      fontFamily: 'DMSans_700Bold',
      letterSpacing: 1.1,
    },
    title: { color: c('#edf3fb'), fontSize: 38, lineHeight: 43, fontFamily: 'DMSans_700Bold', letterSpacing: -1.5 },
    section: { color: c('#edf3fb'), fontSize: 21, fontFamily: 'DMSans_700Bold' },
    body: { color: c('#bdc7d4'), fontSize: 15, lineHeight: 21, fontFamily: 'DMSans_400Regular' },
    card: {
      backgroundColor: c('#171b22'),
      borderRadius: 28,
      padding: 17,
      gap: 12,
      borderColor: c('#2d3641'),
      borderWidth: 1,
    },
    source: { backgroundColor: c('#1c2831'), padding: 14, borderRadius: 20, gap: 4 },
    field: { minWidth: 0, gap: 5, flexGrow: 1, flexBasis: 0 },
    label: { color: c('#bbc8d7'), fontSize: 12, lineHeight: 17, fontFamily: 'DMSans_700Bold', letterSpacing: 0.3 },
    input: {
      minHeight: 50,
      color: c('#edf3fb'),
      backgroundColor: c('#202731'),
      borderRadius: 14,
      paddingHorizontal: 12,
      fontFamily: 'DMSans_400Regular',
      fontSize: 16,
      fontVariant: ['tabular-nums'],
    },
    row: { flexDirection: 'row', gap: 8 },
    chip: {
      minHeight: 48,
      borderRadius: 16,
      backgroundColor: c('#242c36'),
      justifyContent: 'center',
      alignItems: 'center',
      flex: 1,
    },
    activeChip: { backgroundColor: c('#153a55'), borderColor: c('#9ecaff'), borderWidth: 1 },
    activeText: { color: c('#b3d6ff') },
    button: {
      minHeight: 52,
      backgroundColor: c('#9ecaff'),
      borderRadius: 26,
      justifyContent: 'center',
      alignItems: 'center',
      paddingHorizontal: 12,
    },
    secondary: { backgroundColor: c('#263444') },
    buttonText: { color: c('#06243b'), fontFamily: 'DMSans_700Bold', fontSize: 16, textAlign: 'center' },
    quiet: { opacity: 0.55 },
    progress: { color: c('#a9d3ff'), fontFamily: 'DMSans_700Bold' },
    error: {
      color: c('#ffb5ad'),
      backgroundColor: c('#392325'),
      padding: 12,
      borderRadius: 14,
      fontFamily: 'DMSans_400Regular',
    },
    good: { color: c('#b9f3bc'), fontSize: 15, fontFamily: 'DMSans_700Bold' },
    metric: { color: c('#edf3fb'), fontSize: 30, fontFamily: 'DMSans_700Bold', fontVariant: ['tabular-nums'] },
    link: { color: c('#a7caef'), fontSize: 13, fontFamily: 'DMSans_700Bold' },
    linkHit: { minHeight: 44, alignSelf: 'flex-start', justifyContent: 'center' },
  }),
)
