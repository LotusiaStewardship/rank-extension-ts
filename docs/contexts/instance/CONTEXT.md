# instance context contract

Last updated: 2026-12-15

## Responsibility

Owns the extension instance identity and its relationship with the Lotusia Stewardship backend: instance creation, opt-in registration, BlockDataSig request authorization, and the wallet-scoped post and profile metadata caches.

## Owns

- `entrypoints/background/modules/instance.ts`: `InstanceTools` for BlockDataSig header parsing and authorization header encoding.
- `entrypoints/background/stores/instance.ts`: `instanceStore`, `ExtensionInstance`, `BlockDataSig`, `PostMeta`, `ProfileMeta`, and cache read and write helpers.
- `entrypoints/background/messaging/instance.ts`: `InstanceMessaging` with `popup:registerInstance`.
- Instance helpers in `utils/functions.ts`: `newInstance` and `authorizedFetch`.
- The registration handler and `registerInstance` fetch in `entrypoints/background/index.ts`.

## Invariants

- `newInstance(runtimeId)` mines `instanceId` as SHA-256 of `${runtimeId}:${startTime}:${nonce}` with four leading hexadecimal zeros, then records `createdAt`, `runtimeId`, `startTime`, `nonce`, and `registered: false`.
- Instance state is stored under `local:instance:*` keys (`instanceId`, `createdAt`, `runtimeId`, `startTime`, `nonce`, `registered`, `authorizationHeader`). The registration flag uses the storage key `local:instance:optin`.
- A wallet initialization creates an instance only when `instanceStore.getInstanceId()` is empty, and clears `authorizationHeader` on wallet initialization.
- BlockDataSig parsing requires a `WWW-Authenticate` header with scheme `BlockDataSig` carrying a 64-hex `blockhash` and numeric `blockheight`. An authorization header is base64 of `<authData JSON>:::<signature>`, and authorization expires after 420 blocks from `chainState.tipHeight`.
- Registration POSTs to `https://rank.lotusia.org/api/v1/instance/register` with the stored instance fields, the wallet `scriptPayload`, and the provided signature; the caller sets the registered flag from the opt-in answer before the request.
- Post metadata is keyed by `platform:profileId:postId` in memory and `local:instance:<scriptPayload>:postMetaCache:<platform>:<profileId>:<postId>` in storage; profile metadata uses `platform:profileId` and `profileMetaCache` storage keys.

## Contracts

Provides `InstanceTools` (`parseAuthenticateHeader`, `parseAuthorizationHeader`, `isValidBlockData`, `isAuthorizationExpired`, `toAuthorizationHeader`) to the popup home page for API authorization. Provides `instanceStore` accessors and watchers to the popup and content script. Provides `newInstance` to background wallet initialization and the internal registration handler. Receives `popup:registerInstance` from the popup; the background validates the sender ID before using the message.

Requires the wallet signing key to sign authorization data (through the popup) and the wallet `scriptPayload` as the cache namespace and registration identity. Depends on the RANK API response shape for metadata caches.

## Open questions

- The `popup:registerInstance` message has a handler and a form component (`components/forms/RegisterInstance.vue`), but no mounted popup component currently sends it.
- `getPostMetaCache` loads cached post entries by scanning `browser.storage.local.getKeys()`, while `getPostMeta` reads through `getItem` with an in-memory map; their key reconstruction differs and should be checked before relying on bulk cache loading.
- The registration fetch ignores non-JSON error responses and does not expose its result to the popup.
