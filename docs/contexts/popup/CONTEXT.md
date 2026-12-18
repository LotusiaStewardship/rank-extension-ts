# popup context contract

Last updated: 2026-12-17

## Responsibility

Owns the extension popup UI and the user settings contract. It presents wallet state, home statistics and trending lists, receive QR code, give and send form, settings, and wallet reveal and restore flows, and communicates with the background through typed messages.

## Owns

- `entrypoints/popup/**`: `App.vue`, `main.ts`, `index.html`, and `style.css`.
- `components/**`: popup layout, header, footer, pages (`Home`, `ReceiveLotus`, `GiveLotus`, `Settings`), forms, buttons, icons, and result components.
- `entrypoints/background/stores/settings.ts`: `settingsStore`, `DefaultExtensionSettings`, and the `Setting` types shared with the content script.

## Invariants

- The popup starts at 380 by 600 pixels on desktop and uses the extension view dimensions on mobile. `App.vue` provides `isDarkMode` and `strokeColor` to the component tree.
- The start surface is one of three: an upgraded v1 wallet (non-empty `local:wallet:seedPhrase` with `local:migration:completed` absent) opens the migration gate before onboarding or the glance; a marked wallet opens the glance; a walletless first run opens onboarding. Continue on the gate writes the marker only, never `popup:initializeWallet`, and opens the glance with the backup flag still false and the v1 keys in place; a failed write leaves the gate with Retry and the recovery phrase import path. Fresh onboarding completion writes the marker too.
- `Main.vue` initializes the wallet by restoring a supplied seed phrase, loading an existing wallet, or generating a new BIP39 mnemonic when none exists. It then loops until `popup:needsUtxoConsolidation` is false, calling `popup:defragWallet`, before showing the pages.
- The layout watches the wallet balance storage item and treats the wallet as initialized only when address, balance, and script payload are present and no consolidation is pending.
- Settings write `Setting` objects to `local:settings:*` items. Defaults are `voteAmount` 100 XPI, `autoBlurPosts` true, `autoHideProfiles` true, `autoHideThreshold` -5000 XPI, `autoHidePositiveVoteToggle` true, `autoHidePositiveVoteThreshold` 50, and `autoHideIfDownvoted` true. Vote amount validation requires at least 1 XPI.
- GiveLotus validates the Lotus address with `WalletTools.isValidAddress` and the amount against the spendable balance, truncates amounts to six decimal places, and sends satoshi units through `popup:sendLotus`.
- Reveal and restore send seed phrases only through explicit user actions: `popup:loadSeedPhrase` for reveal and `popup:initializeWallet` for restore after validation.
- Home reads stats through `authorizedFetch` with the stored authorization header, answers a 401 with a newly signed BlockDataSig authorization header, and refreshes every 5 seconds.
- Settings edits do not write from the popup into the content script directly; they persist through the settings store, and the content script watches those items.

## Contracts

Uses `walletMessaging` for all wallet operations and `instanceMessaging` for registration. Reads and writes `instanceStore` for instance ID, registration status, and authorization headers, and watches `walletStore` storage items. Uses `WalletTools` for address validation and message signing rather than holding the signing key directly.

Requires wallet storage items and typed messages from the `wallet` context, instance helpers and storage from the `instance` context, and exposes the settings storage contract consumed by the `twitter-content` context.

## Open questions

- `components/forms/RegisterInstance.vue` and the `popup:registerInstance` message contract are not wired into any mounted page, so opt-in registration is currently only reachable through the background handler.
- The home stats endpoint and trending endpoints are hardcoded in `Home.vue` rather than read from shared constants.
- The settings locale array in `Settings.vue` contains stale helper text and is marked as not in use.
