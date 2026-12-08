# Veilgrant Protocol

[![Veilgrant. Pay in private. Your agent signs with a post-quantum key.](assets/veilgrant-banner.png)](https://veilgrant.com/)

[Website](https://veilgrant.com/) · [X @AngusGruen](https://x.com/AngusGruen) · [Sepolia workspace](https://veilgrant.com/app/)

Veilgrant lets an owner give an Agent a funded payment budget on Ethereum. The owner chooses a recipient, a budget and an expiry. When the Agent pays, the pool verifies that a valid grant covers the payment without receiving the funding wallet address, the grant commitment or the commitment of the note being spent in that payment call.

This repository covers the recoverable V2 protocol deployed on Sepolia.

Connect an agent through the [local MCP server](mcp/README.md) to read its budget, preview payments, spend authorized test vtUSD and check receipts.

## How the funding wallet stays out of a payment

1. **The owner funds a grant.** The browser turns the grant terms and local secrets into Poseidon commitments. The pool records the grant and the funded note as Merkle tree leaves. The funding transaction is public and identifies the funding wallet and deposit amount.
2. **The Agent signs and proves the payment.** The Agent signs the order with a one-time Lamport key. The Groth16 proof shows that an active grant and an eligible funded note exist in the trees, the payment goes to the allowed recipient before expiry, and the amount fits the note balance. The private witness supplies the secrets, the old note balance and the Merkle paths. A public one-time nullifier lets the pool reject a second spend of that note without publishing which note produced it.
3. **A separate relay sends the transaction.** The relay is the public transaction sender and pays gas. The pool checks the Lamport signature, the proof, current grant state and prior use of the nullifier or signing key. It then transfers the test asset to the approved recipient. Any remaining balance moves into a new note commitment. After revocation or expiry, the owner can use a separate recovery secret to prove a withdrawal of the remaining funds.

The payment exposes the relay, recipient, amount, timing and proof inputs such as the tree roots and nullifier. Funding, revocation and recovery also leave public traces. Reusing the funding wallet as relay, funding the relay from a linked wallet, or using distinctive amounts and timing can help observers correlate activity. The Sepolia checks measure direct field exposure in recorded transactions. Anonymity remains unmeasured.

Lamport protects the Agent's application-level signature. The proof uses Groth16 with a single-party test setup, and the relay uses Ethereum's usual transaction authentication. One-time signing keys require durable state to avoid reuse across different payment orders. The test pool has eight grant slots and sixteen note slots.

## Sepolia verification

| What to inspect | On-chain record |
| --- | --- |
| Funded grant pool | [Pool contract](https://sepolia.etherscan.io/address/0x6D7D26697B2B36A7D8e0CD23741f32d6A77c3a0D) |
| Groth16 verifier | [Verifier contract](https://sepolia.etherscan.io/address/0xe2Ca338C6EE78d66EAF07F291B5EE5001c517Dcc) |
| A relay paid 20 vtUSD | [Confirmed payment](https://sepolia.etherscan.io/tx/0xd96cbd9dd0c0b3f4b91e0e01e42ad2bcdb2bba694c8ecf1520b81f74f1fbd9e2) |
| The Agent used a fresh key to pay another 30 vtUSD | [Confirmed payment](https://sepolia.etherscan.io/tx/0x6a19131d139d120e5a27c9d8b91aeec2ed4838bb05fad43114666988d7c57959) |
| The same order was submitted again | [Reverted](https://sepolia.etherscan.io/tx/0x16cf22675c0582a831c826048b1d0afbd3382491104a09d3ee7b8686ebdd7d89) |
| An Agent tried to pay after revocation | [Reverted](https://sepolia.etherscan.io/tx/0x41ba211af3d0af9aa46a3063a8bbab19d75232ec38b5624e8344da1bbf595a7f) |
| The owner recovered 50 vtUSD after revocation | [Confirmed recovery](https://sepolia.etherscan.io/tx/0x12b1ec78703baf61abb5aedbea43b2f6c7385b3a6dfbdb4ef1ff426981e217ee) |
| The owner recovered 100 vtUSD after expiry | [Confirmed recovery](https://sepolia.etherscan.io/tx/0x4d0571653d7601ee335c5984a81dfdd673127c4d5eec29f72ae42658b1275061) |

Run the read-only check with Node.js 22 or later. It uses a public Sepolia RPC and needs no wallet or gas.

```sh
npm ci
npm run verify:sepolia
```

The check compares the published proving artifacts to the [deployment manifest](deployments/sepolia-v2.json), recompiles the pool and verifier to compare their creation bytecode with the deployment transactions, and checks the Poseidon deployment bytecode. It validates 25 receipts and five settlements, and inspects three successful payment calls for the absence of the tested funding addresses and original grant and note commitments. Set `VEILGRANT_VERIFY_RPC` to use another Sepolia RPC that can read historical balances.

## Source and proving artifacts

| File | What to review |
| --- | --- |
| [RecoverableGrantPool.sol](contracts/RecoverableGrantPool.sol) | Settlement, revocation, recovery, Lamport verification and nullifier checks. |
| [exit.circom](circuits/exit.circom) | Proof of grant and note membership, policy, balance, change and recovery. The `main` declaration enumerates the public inputs. |
| [V2Verifier.sol](contracts/V2Verifier.sol) | The generated Solidity verifier used by the deployed pool. |
| [core.mjs](client/core.mjs) | Grant creation, one-time keys, note reconstruction and proof inputs. |
| [prove.mjs](client/prove.mjs) and [journal.mjs](client/journal.mjs) | Local proof generation and browser signing state for safe retries of the same order. |
| [proving/](proving/) | The Sepolia witness generator, public proving key and verification key. |

The historical [PrivateGrantPool.sol](contracts/PrivateGrantPool.sol) supplies the Poseidon interface at the original compiler path. The released source bytes are preserved so the compiler metadata can be reproduced. The generated verifier retains its upstream header and [GPL license text](LICENSES/GPL-3.0.txt). [snarkjs 0.7.6 source](https://github.com/iden3/snarkjs/tree/v0.7.6)
