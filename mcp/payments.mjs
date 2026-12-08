import { Contract, Transaction, formatUnits, getAddress, parseUnits } from 'ethers';
import { locateNote, prepare } from '../client/core.mjs';
import { signatureFor, signatureRecordKey } from '../client/journal.mjs';
import { prove } from '../client/prove.mjs';
import { readState, withBudgetTime } from '../client/state.mjs';

const order = '(uint256 activeRoot,uint256 noteRoot,uint256 nullifier,uint256 nextNote,address recipient,uint64 amount,uint48 time,bytes32 keyCommitment,uint256 sealedHigh,uint256 sealedLow,uint256 ownerTag)';
const abi = [
  'function activeRoot() view returns (uint256)', 'function noteRoot() view returns (uint256)',
  `function orderDigest(${order} order) view returns (bytes32)`,
  `function spend(${order} order,(uint256[2] a,uint256[2][2] b,uint256[2] c) proof,bytes signature)`,
  'event GrantRegistered(uint256 grantIndex,uint256 grantCommitment,uint256 noteIndex,uint256 noteCommitment)',
  'event GrantRevoked(uint256 grantIndex,uint256 newActiveRoot)',
  'event Settled(uint256 indexed nullifier,address recipient,uint64 amount,uint256 changeCommitment,uint256 changeIndex,uint256 sealedHigh,uint256 sealedLow,bool recovery)',
];

export function createPayments({ provider, deployment, profile, relay, journal, sendEnabled }) {
  if (relay && getAddress(relay.address) !== getAddress(profile.grant.relay)) throw new Error('The relay wallet differs from the sending wallet chosen in the App.');
  const pool = new Contract(deployment.pool, abi, provider);
  const { grant } = profile;
  let queue = Promise.resolve();
  const snapshot = () => readState(pool, provider, deployment.fromBlock);
  const amountText = (value) => formatUnits(value, 6);
  const identify = (record, receipt) => ({ requestId: record.id, amountVtusd: record.amount, recipient: grant.recipient,
    state: receipt ? (receipt.status === 1 ? 'confirmed' : 'reverted') : 'pending', hash: record.hash });

  function serial(task) {
    const next = queue.then(task);
    queue = next.catch(() => {});
    return next;
  }

  async function prepareAmount(amount) {
    if (!/^\d{1,14}(\.\d{1,6})?$/.test(amount) || parseUnits(amount, 6) <= 0n || parseUnits(amount, 6) >= 1n << 64n) {
      throw new Error('Use a positive vtUSD amount with up to six decimal places.');
    }
    const units = parseUnits(amount, 6);
    const state = await snapshot();
    const plan = prepare({ profile, state, amount: units, time: withBudgetTime(grant, state.time) });
    return { units, plan };
  }

  async function access() {
    const state = await snapshot();
    const { registration, note } = locateNote(grant, state);
    const status = !registration ? 'awaiting funds' : !registration.active ? 'revoked' :
      state.time >= grant.expires ? 'expired' : !note ? 'fully spent' : 'active';
    return { network: 'Sepolia', status, remainingVtusd: amountText(note?.balance ?? 0n), recipient: grant.recipient,
      expiresAt: new Date(Number(grant.expires) * 1000).toISOString(), sendingWallet: grant.relay, canSend: sendEnabled };
  }

  async function preview(amount) {
    const { units, plan } = await prepareAmount(amount);
    return { status: 'within budget', amountVtusd: amountText(units), recipient: plan.order.recipient,
      remainingVtusd: amountText(plan.input.balance - units), canSend: sendEnabled };
  }

  async function broadcast(record) {
    const receipt = await provider.getTransactionReceipt(record.hash);
    if (receipt) return identify(record, receipt);
    const pending = await provider.getTransaction(record.hash);
    if (pending) return identify(record, null);
    const currentNonce = await provider.getTransactionCount(relay.address, 'latest');
    if (currentNonce > record.nonce) throw new Error('The relay nonce changed without a matching receipt. Check the transaction before continuing.');
    try {
      await provider.broadcastTransaction(record.raw);
    } catch {
      if (!await provider.getTransaction(record.hash) && !await provider.getTransactionReceipt(record.hash)) {
        throw new Error('Broadcast could not be confirmed. Retry the same request ID to check or resend that exact transaction.');
      }
    }
    return identify(record, await provider.getTransactionReceipt(record.hash));
  }

  const recordKey = (id) => `${grant.commitment}:${id}`;

  function submit({ requestId, amount }) {
    return serial(async () => {
      if (!sendEnabled || !relay || !journal) throw new Error('Sending is disabled. Enable Sepolia sending in the local connection settings.');
      const id = recordKey(requestId);
      const recorded = journal.record(id);
      if (recorded) {
        if (recorded.amount !== amountText(parseUnits(amount, 6))) throw new Error('This request ID belongs to a different payment amount.');
        return broadcast(recorded);
      }
      for (const previous of journal.records()) {
        if (!await provider.getTransactionReceipt(previous.hash)) throw new Error('Resolve the relay’s pending payment with its original request ID first.');
      }
      const { units, plan } = await prepareAmount(amount);
      const digest = await pool.orderDigest(plan.order);
      const signature = await signatureFor(journal, signatureRecordKey(grant, plan.order.keyCommitment), digest, plan.signing.sign);
      const proof = await prove(plan.input);
      const spend = pool.connect(relay).spend;
      await spend.staticCall(plan.order, proof, signature);
      const populated = await relay.populateTransaction(await spend.populateTransaction(plan.order, proof, signature));
      if (BigInt(populated.chainId) !== BigInt(deployment.chain)) throw new Error('The relay chain changed before signing.');
      const raw = await relay.signTransaction(populated);
      const tx = Transaction.from(raw);
      const row = { id: requestId, amount: amountText(units), nonce: tx.nonce, raw, hash: tx.hash };
      await journal.savePayment(id, row);
      return broadcast(row);
    });
  }

  async function paymentStatus(requestId) {
    const row = journal?.record(recordKey(requestId));
    return row ? identify(row, await provider.getTransactionReceipt(row.hash)) : { requestId, state: 'unknown' };
  }

  return { access, preview, submit, paymentStatus, idle: () => queue };
}
