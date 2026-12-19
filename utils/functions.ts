import type { AuthorizationHeader } from '@/entrypoints/background/modules/instance'
import type { UtxoCache } from '@/entrypoints/background/modules/wallet'
import type {
  ExtensionInstance,
  PostMetaCache,
} from '@/entrypoints/background/stores'
import { HTTP } from './constants'

/**
 * Convert a positive and negative vote count to a minified percentage
 * @param positive - The number of positive votes, in sats
 * @param negative - The number of negative votes, in sats
 * @returns The minified percentage
 */
export function toMinifiedPercent(positive: string, negative: string): number {
  const positiveNum = BigInt(positive)
  const negativeNum = BigInt(negative)
  if (positiveNum === 0n && negativeNum === 0n) {
    return 0
  }
  if (positiveNum === 0n && negativeNum > 0n) {
    return 0
  }
  if (positiveNum > 0n && negativeNum === 0n) {
    return 100
  }
  const total = positiveNum + negativeNum
  const percent = (Number(positiveNum) / Number(total)) * 100
  return percent
}
export const toXPI = (sats: string) =>
  (Number(sats) / 1_000_000).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 6,
  })
export function isSha256(string: string) {
  return !!string.match(/^[a-f0-9]{64}$/)
}
export const toLotusUnits = (sats: string | number) => Number(sats) / 1_000_000
export const toSatoshiUnits = (xpi: string | number) => Number(xpi) * 1_000_000
export const toMinifiedNumber = (
  number: number | string,
  divisor: number = 1,
) => {
  const int = Math.floor(Number(number) / divisor)
  if (int >= 1e9) {
    return `${(int / 1e9).toFixed(1)}B`
  } else if (int >= 1e6) {
    return `${(int / 1e6).toFixed(1)}M`
  } else if (int >= 1e3) {
    return `${(int / 1e3).toFixed(1)}K`
  } else if (int <= -1e3) {
    return `${(int / 1e3).toFixed(1)}K`
  } else if (int <= -1e6) {
    return `${(int / 1e6).toFixed(1)}M`
  } else if (int <= -1e9) {
    return `${(int / 1e9).toFixed(1)}B`
  }
  return `${int}`
}
export const serialize = (cacheData: UtxoCache | PostMetaCache) =>
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  JSON.stringify(Array.from(cacheData.entries() as any))
export const deserialize = (storeData: string) => {
  return new Map(JSON.parse(storeData)) as UtxoCache | PostMetaCache
}
export const newInstance = async (
  runtimeId: string,
): Promise<ExtensionInstance> => {
  const difficulty = 4
  const leadingZeroes = String().padStart(difficulty, '0')
  let nonce = 0
  let instanceId = ''
  let checkpointTime = Date.now()
  const startTime = Date.now()
  while (true) {
    const data = Buffer.from(`${runtimeId}:${startTime}:${nonce}`)
    const computed = await crypto.subtle.digest('SHA-256', data)
    instanceId = Buffer.from(computed).toString('hex')
    if (instanceId.substring(0, difficulty) == leadingZeroes) {
      console.log('mined instance id', instanceId, nonce, startTime)
      break
    }
    const now = Date.now()
    if (now - checkpointTime >= 10_000) {
      const hashrate = (nonce / ((now - startTime) / 1_000)).toFixed(3)
      console.log(`hashrate: ${hashrate}H/s`)
      checkpointTime = now
    }
    nonce++
  }
  return {
    instanceId,
    createdAt: new Date().toISOString(),
    runtimeId,
    startTime: startTime.toString(),
    nonce,
    registered: false,
  }
}
/**
 * Fetch data from a URL with GET method using the provided authorization header
 * @param url - The URL to fetch data from
 * @param header - The authorization header to use
 * @returns The response from the URL
 */
export async function authorizedFetch(
  url: string,
  headers: Record<'Authorization', AuthorizationHeader>,
) {
  const response = await fetch(url, { headers, method: 'GET' })
  // throw the response headers if the request is unauthorized
  // response headers include the WWW-Authenticate header, which contains the BlockDataSig
  // challenge data required to create a new authorization header
  if (response.status === HTTP.UNAUTHORIZED) {
    throw response.headers
  }
  // Any other non-2xx answer is an error, never a success body: callers
  // need to distinguish an API failure from a real response
  if (!response.ok) {
    throw new Error(`request failed with status ${response.status}`)
  }
  return response.json()
}

/**
 * Utility functions
 */
export const Util = {
  /** Sha256 operations */
  sha256: {
    /**
     * Validate a sha256 hash
     * @param str - The sha256 hash to validate
     * @returns Whether the sha256 hash is valid
     */
    validate(str: string) {
      return str.match(/^[a-f0-9]{64}$/)
    },
  },
  /** Base64 operations */
  base64: {
    /**
     * Encodes a string to a base64 encoded string
     * @param str The string to encode
     * @returns The base64 encoded string
     */
    encode(str: string) {
      return Buffer.from(str).toString('base64')
    },
    /**
     * Decodes a base64 encoded string
     * @param str The base64 encoded string to decode
     * @returns The decoded string
     */
    decode(str: string) {
      // Don't validate the string; validation should be handled by the caller
      return Buffer.from(str, 'base64').toString('utf8')
    },
  },
  /** Crypto operations */
  crypto: {
    /**
     * Generates a random UUID
     * @returns The random UUID
     */
    randomUUID(): string {
      return crypto.randomUUID()
    },
  },
}
