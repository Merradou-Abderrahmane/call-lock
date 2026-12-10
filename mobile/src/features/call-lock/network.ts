import type { SolanaClusterId } from '@wallet-ui/react-native-kit'

// Call Lock publishes on Solana devnet. A QA build can target a loopback test validator instead by
// setting EXPO_PUBLIC_CALL_LOCK_CLUSTER=localnet; that build labels every result as a local test.
export type CallLockNetwork = {
  chain: SolanaClusterId
  memoLabel: 'devnet' | 'localnet'
  badge: string
  name: string
  rpcUrl: string | null
  verified: string
  explorer: (signature: string) => string | null
}

const devnet: CallLockNetwork = {
  chain: 'solana:devnet' as SolanaClusterId,
  memoLabel: 'devnet',
  badge: 'DEVNET',
  name: 'devnet',
  rpcUrl: null,
  verified: '✓ Verified on Solana devnet',
  explorer: (signature) => `https://explorer.solana.com/tx/${signature}?cluster=devnet`,
}

function localRpc(value: string | undefined) {
  const url = value ?? 'http://127.0.0.1:8899'
  if (!/^http:\/\/127\.0\.0\.1:\d+\/?$/.test(url)) {
    throw new Error('EXPO_PUBLIC_CALL_LOCK_LOCAL_RPC must be an http://127.0.0.1 URL.')
  }
  return url.replace(/\/$/, '')
}

export const network: CallLockNetwork =
  process.env.EXPO_PUBLIC_CALL_LOCK_CLUSTER === 'localnet'
    ? {
        chain: 'solana:localnet' as SolanaClusterId,
        memoLabel: 'localnet',
        badge: 'LOCAL QA',
        name: 'the local test validator',
        rpcUrl: localRpc(process.env.EXPO_PUBLIC_CALL_LOCK_LOCAL_RPC),
        verified: '✓ Confirmed on a local test validator (QA only, not devnet)',
        explorer: () => null,
      }
    : devnet

export function memoMatchesNetwork(memo: string) {
  return memo.startsWith(`Call Lock v1 | ${network.memoLabel} | `)
}
