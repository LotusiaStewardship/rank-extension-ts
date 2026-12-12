# Security Policy

## Scope

This repository is the RANK browser extension. Unlike a read-only web
front end, it holds key material locally: a BIP39 seed phrase, the
derived signing keys, and the wallet's UTXO cache live in browser
storage on the user's machine. The highest-impact issue here is
anything that can move funds, leak the seed phrase or a signing key,
forge the instance proof-of-work or its BlockDataSig authentication
against the RANK API, or drive a curation vote the user did not make.

Protocol-level vulnerabilities (consensus rules, chain validation)
belong with the protocol: follow `lotusd/DISCLOSURE_POLICY.md` in the
stewardship monorepo.

## Reporting

Do not open a public issue for a vulnerability.

Use GitHub's private advisory flow:
<https://github.com/LotusiaStewardship/rank-extension-ts/security/advisories/new>

Include the affected surface (popup, background worker, content script,
or build pipeline), a reproduction, and the impact you believe it has.
We aim to acknowledge within 7 days and to agree a disclosure date with
you before publishing.
