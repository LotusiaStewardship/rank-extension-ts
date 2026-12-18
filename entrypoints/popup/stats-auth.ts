/**
 * The BlockDataSig challenge/response composition behind the Home page's
 * authenticated wallet stats (DEV-559).
 *
 * The RANK API answers an unauthenticated stats request with 401 plus a
 * `WWW-Authenticate: BlockDataSig` challenge. The popup parses the
 * challenge, builds the authorization data payload
 * `{ instanceId, scriptPayload, blockhash, blockheight }`, signs it with
 * the wallet signing key, and stores the resulting base64 `Authorization:`
 * header for reuse until the API rejects it again. The signing key is
 * injected as a function so this composition stays unit testable without
 * key material or messaging. The signer this module receives fetches the
 * WIF from the background over the extension's own channel and signs in
 * the popup context; key material is never persisted here.
 */
import { InstanceTools } from '@/entrypoints/background/modules/instance'
import type { BlockDataSig } from '@/entrypoints/background/stores/instance'

/** Signs a payload string with the wallet signing key; may resolve asynchronously */
export type StatsSigner = (payload: string) => string | Promise<string>

/**
 * Build the authorization data payload for a challenge
 * @param blockData - The BlockDataSig challenge data (blockhash and blockheight)
 * @param instanceId - The mined instance id
 * @param scriptPayload - The wallet's 20-byte P2PKH script payload
 * @returns The payload as a JSON string, in the field order the API expects
 */
export const statsAuthPayload = (
  blockData: BlockDataSig,
  instanceId: string,
  scriptPayload: string,
): string => JSON.stringify({ instanceId, scriptPayload, ...blockData })

/**
 * Build the full `Authorization:` header value for a challenge
 * @param blockData - The BlockDataSig challenge data (blockhash and blockheight)
 * @param instanceId - The mined instance id
 * @param scriptPayload - The wallet's 20-byte P2PKH script payload
 * @param sign - The signing key holder; signs the exact payload string
 * @returns The base64 header value `toAuthorizationHeader` produces
 */
export const statsAuthorizationHeader = async (
  blockData: BlockDataSig,
  instanceId: string,
  scriptPayload: string,
  sign: StatsSigner,
): Promise<string> => {
  const payload = statsAuthPayload(blockData, instanceId, scriptPayload)
  return InstanceTools.toAuthorizationHeader(payload, await sign(payload))
}
