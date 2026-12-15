# Architecture decision records

One file per decision, immutable once accepted. Start from `0000-template.md`.

No local ADRs are recorded in this repository yet. Protocol decisions that
this repository implements are recorded in the Lotusia monorepo and referenced
from the code:

| ADR | Status | Decision |
|---|---|---|
| `monorepo/docs/adrs/003-chain-specific-replay-protection.md` | Accepted | Chain-specific SIGHASH fork ID (`CHAIN_FORK_ID`) for replay protection. |
| `monorepo/docs/adrs/004-split-marker-replay-protection.md` | Accepted | Split marker and chain anchor stacked on the 2nd Kings gate for two-way replay protection. |

Add a local ADR when this repository makes a decision that changes its own
context boundaries, contracts, storage format, or build and release process.
