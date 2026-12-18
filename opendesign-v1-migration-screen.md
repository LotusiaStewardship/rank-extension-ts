You are designing one new popup screen for the Lotusia RANK browser extension: the v1 wallet detected migration screen. It sits at 380x600, before the onboarding flow entirely: a migrated wallet supersedes onboarding, so this screen is the first thing an upgrading v1 user sees, and a fresh user never sees it.

Design it on @lotusia/ui and @lotusia/theme 0.13.0. Use the semantic tokens and the published components. Do not invent a new visual language. The direction is the hybrid broadsheet: editorial headers and mono figures over a utility body, hairlines, no gradients on actions, light and dark.

## Placement and flow

The popup's existing surface gate detects v1 data (a wallet from the old extension, kept in place after migration). This screen gates everything: no wallet actions, no onboarding steps, until it resolves. The user presses Continue, the migration runs, and the popup opens the glance directly. A failed migration stays on this screen with a retry and the import path available.

## The screen, 380x600

The glance's header (the Lotusia RANK wordmark left, the balance badge right, which reads empty until the migration lands). Then a serif title, a short quiet lede saying what was found and what will happen: the existing v1 wallet moves to the new extension, nothing is spent, nothing is sent, the v1 data stays in place. A summary block in the mono-figure style listing what migrates: the wallet and balance, the recovery phrase, the registered instance, and the votes. New v2 settings start at their defaults. Then a primary Continue action and a quiet line that the old extension data is left untouched.

## States

1. Detected, ready: the summary above, Continue primary.
2. Migrating: the action locks, a quiet "Migrating" status with the mono figures still standing.
3. Done: a short confirmation ("Your wallet is ready." style) and the popup proceeds to the glance; the frame shows the state as it hands off.
4. Failed: an inline notice in the warning tone, "Nothing was changed. Your v1 wallet is untouched." with Retry and a quiet link to import from the recovery phrase instead.

## Voice

US English. No em dashes. No public ranks, no counts, no sentiment. The screen never says a v1 user's money is at risk; the migration is presented as moving the wallet into the new extension. Use XPI for the unit.

## Accessibility

44px minimum touch height. The focus ring from the design model. The migrating and done states are announced politely.

## Frames

1. Detected, light, ready with the summary and Continue.
2. Detected, dark, ready.
3. Migrating, light.
4. Done, light.
5. Failed, light, with Retry and the import link.

Use the same sample wallet as the approved mockup: 12,480 XPI, address lotus:qrx7k3...4wp2. Keep names and handles fictional. Do not produce code. List any design model gap in the notes.
