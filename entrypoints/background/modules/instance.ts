import type { AuthorizationData } from 'xpi-ts/lib/rank/api'
// isSha256 was previously WXT-auto-imported from the utils layer; naming it
// keeps this module importable outside WXT's generated import map (DEV-556).
import { Util, isSha256 } from '@/utils/functions'
import type { BlockDataSig } from '@/entrypoints/background/stores/instance'
import type { ChainState } from '@/entrypoints/background/stores/wallet'

/** blockhash or blockheight */
// DEV-559 decision (fix): the height digit run is matched in full and then
// validated as a safe integer below, so a wide height parses exactly or the
// challenge is rejected. v1's `\d{1,10}` silently truncated an 11-digit
// height to its first ten digits; that sharp edge was pinned in
// characterization-instance.test.ts until this wave fixed it.
const authenticateParam = /blockhash=([a-f0-9]{64})|blockheight=(\d+)/g
const authorizationHeaderDelimiter = ':::'
const authorizationTTL = 420 // blocks
// `WWW-Authenticate:` header types
export type AuthenticateHeaderPrefix = 'WWW-Authenticate'
export type AuthenticateScheme = 'BlockDataSig'
export type AuthenticateHeader = `${AuthenticateScheme} ${string}`
// `Authorization:` header types
export type AuthorizationHeaderPrefix = 'Authorization'
export type AuthorizationHeader = string
/**
 * Tools for handling instance registration, authenticating API requests, and more
 */
class InstanceTools {
  /**
   * Create an `Authorization:` header payload from an authorization data string and signature
   * @param authDataStr - The `AuthorizationData` object in JSON string format
   * @param signature - The signature of the authorization data string
   * @returns The `Authorization:` header payload
   */
  static toAuthorizationHeader(
    authDataStr: string,
    signature: string,
  ): AuthorizationHeader {
    return Util.base64.encode(
      authDataStr + authorizationHeaderDelimiter + signature,
    )
  }
  /**
   * Validate the `BlockDataSig` object
   * @param blockDataSig - The `BlockDataSig` object
   * @returns `true` if the `BlockDataSig` object is valid, `false` otherwise
   */
  static isValidBlockData(blockDataSig: BlockDataSig): boolean {
    return (
      isSha256(blockDataSig.blockhash) &&
      !isNaN(Number(blockDataSig.blockheight))
    )
  }
  /**
   * Parse the `Authorization:` header to extract the `AuthorizationData` object
   *
   * DEV-559 decision (fix): the payload is the base64 form
   * `toAuthorizationHeader` builds, so the parser decodes it before splitting
   * on the delimiter, and a header the builder produced round-trips through
   * the parser. v1 read the raw pre-base64 form, so a real built header could
   * never be parsed back; that mismatch was pinned as a sharp edge in
   * characterization-instance.test.ts until this wave fixed it. The builder's
   * wire form is unchanged, so what reaches the API is byte-identical to v1.
   * A payload that decodes to non-JSON still throws from JSON.parse (carried
   * v1 behavior, pinned in the same file).
   * @param header - The `Authorization:` header
   * @returns The `AuthorizationData` object
   */
  static parseAuthorizationHeader(
    header: AuthorizationHeader,
  ): AuthorizationData | null {
    const [prefix, data] = header.split(' ') as [
      AuthorizationHeaderPrefix,
      string,
    ]
    if (prefix !== 'Authorization' || !data) {
      return null
    }
    const [authDataStr, signature] = Util.base64
      .decode(data)
      .split(authorizationHeaderDelimiter)
    if (!authDataStr || !signature) {
      return null
    }
    return JSON.parse(authDataStr) as AuthorizationData
  }
  /**
   * Check if the authorization TTL is exceeded
   * @param blockDataSig - The `BlockDataSig` object
   * @param chainState - The `ChainState` object
   * @returns `true` if the authorization TTL is exceeded, `false` otherwise
   */
  static isAuthorizationExpired(
    blockDataSig: BlockDataSig,
    chainState: ChainState,
  ): boolean {
    const authorizationBlockHeight = Number(blockDataSig.blockheight)
    const chainHeight = Number(chainState.tipHeight)
    return chainHeight - authorizationBlockHeight > authorizationTTL
  }
  /**
   * Parse the authenticate header to extract block data
   * @param header - The `WWW-Authenticate:` header containing `BlockDataSig` challenge
   * @returns The `BlockDataSig` object; used in the `Authorization:` signature
   */
  static parseAuthenticateHeader(
    header: AuthenticateHeader,
  ): BlockDataSig | null {
    const [scheme, ...blockDataSig] = header.split(' ') as [
      AuthenticateScheme,
      string[],
    ]
    switch (scheme) {
      case 'BlockDataSig': {
        const [, blockDataSig] = header.split(scheme)
        if (!blockDataSig) {
          return null
        }
        const matches = blockDataSig.match(authenticateParam)
        if (!matches || matches.length !== 2) {
          return null
        }
        const [blockhash, blockheight] = matches.map(match =>
          match.split('=').pop(),
        )
        if (!blockhash || !blockheight) {
          return null
        }
        if (!isSha256(blockhash)) {
          return null
        }
        // DEV-559 decision (fix): reject any height outside the safe-integer
        // range instead of accepting a mangled value. The digit run is matched
        // in full by `authenticateParam`, so an absurd challenge fails closed.
        if (!Number.isSafeInteger(Number(blockheight))) {
          return null
        }
        return { blockhash, blockheight }
      }
      default: {
        return null
      }
    }
  }
}
export { InstanceTools }
