# Chrome Web Store listing draft (extension version 2.0.0)

Prepared for the v2.0.0 release. Everything under "Listing copy" is
store-ready text: plain US English, no internal identifiers, no
decorative characters. The submission itself, the version tag, and any
announcement are Steward acts; this draft prepares them, it does not
publish.

## Item identity

- Name: Lotusia
- Version: 2.0.0
- Summary (short description, also the manifest description):

    Your RANK votes and reveals on X. A wallet-based reputation layer
    for social media with no public ranks.

## Listing copy: detailed description

Lotusia is a community reputation system for social media, powered by
Lotus (XPI). While you browse X (Twitter), posts and profiles carry a
reputation score voted by the community. Readers see it. Posters earn
it.

What the extension does:

- Shows post and profile reputation while you browse X (Twitter), with
  avatar badges and optional blur or hiding for low-ranked content.
- Lets you vote from your own wallet: Endorse or Flag a post. A vote is
  a real transaction on the Lotus blockchain, so the record is public
  and permanent.
- Includes a Lotus wallet: receive, send, and consolidate funds. Your
  seed phrase is created on your device and stays in your browser.
- Connects to the Lotusia dashboard at web.lotusia.org, which shows
  the extension's connection state.

Voting costs Lotus. The amount per vote is yours to set in the
extension settings, and each vote burns it as part of the transaction.
Votes are signed on your device with your keys.

How your data is handled:

- Your seed phrase and keys are stored in your browser's local
  extension storage. They are never sent to us.
- The extension sends your wallet's public script hash to the Lotusia
  API to load rankings and your vote history.
- Votes you cast are public transactions on the Lotus blockchain.

A seed phrase is required to vote. The extension generates one on
first use, and restoring an existing phrase is supported.

## Category

Primary: Social and Communication. The single purpose is social media
reputation; the wallet exists to power the votes. If the dashboard's
category list differs at submission time, prefer the closest social
category over a finance category.

## Single purpose statement

This extension has one purpose: a community reputation system for
social media, together with the Lotus wallet that signs its votes.

## Screenshots checklist

Chrome Web Store screenshots, at least one, 1280 by 800 recommended:

1. Popup, Home tab: wallet stats and the top profiles list.
2. Popup, Send tab: a completed send with its transaction id.
3. Popup, Receive tab: the address and QR code.
4. Popup, Settings: the vote amount and content filtering controls
   (do not reveal the seed phrase in any screenshot).
5. X (Twitter) timeline: a post with the reputation badge and the
   Endorse and Flag controls.
6. X (Twitter) timeline: a blurred low-ranked post with its reveal
   control.
7. web.lotusia.org with the dashboard showing the extension as
   connected.

Store icon: the build ships the icon set (16, 32, 48, 96, 128 pixel
PNG); the 128 pixel icon is the listing icon.

## Permissions justifications

Reviewer-facing text for the dashboard's permission prompts. The entries
below cover every permission, host permission, content script, and
externally connectable origin in the built Chrome manifest:

- storage: wallet state, settings, and vote history are stored locally
  in the browser.
- sidePanel: opens the workspace side panel on the active tab when you
  choose Open workspace from the popup. The side panel holds the wallet,
  votes, and settings.
- Host permission `*://rank.lotusia.org/api/v1/*`: fetches post and
  profile rankings and submits registration.
- Host permission `*://chronik.lotusia.org/*`: reads chain state and
  broadcasts vote and send transactions.
- Content script on `https://*.x.com/*` and `https://x.com/*`
  (document_end): reads post and profile identity from the page to show
  reputation and to place the vote controls.
- Content script on `https://web.lotusia.org/*` (document_start):
  answers the dashboard's presence handshake.
- Externally connectable for `https://web.lotusia.org/*` only: the
  dashboard connects to the extension to show live presence. The protocol
  carries version numbers and capability flags only.

## Data disclosures draft

For the dashboard's data usage form:

- Website content: read from visited pages to compute what to show
  (reputation, blur, badges). Not sent to the developer.
- User activity: votes are public blockchain transactions initiated by
  the user.
- Personal data: none collected. Authentication data: none collected;
  API authentication uses signatures created on the user's device.
- Data sold or transferred: never. Data used for unrelated purposes:
  never.

## Build artifacts

Produced by the normal pipeline from this branch:

- .output/chrome-mv3.zip, the Chrome Web Store upload.
- .output/firefox-mv3.zip, the Firefox upload (AMO review is a
  separate listing; the same copy applies, minus the store category
  specifics).

The Firefox build currently warns that new extensions need the data
collection declaration and an explicit extension id for Manifest V3.
Both are submission-time decisions for the Steward; neither blocks the
Chrome listing.

## Submission checklist (Steward acts)

1. Upload .output/chrome-mv3.zip with the listing copy above.
2. Complete the data disclosures and permission justifications.
3. Upload .output/firefox-mv3.zip to AMO with the id and data
   collection decisions.
4. Tag and announce per the release process.
