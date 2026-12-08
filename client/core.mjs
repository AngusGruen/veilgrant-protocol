import { computeHmac, concat, getAddress, hexlify, keccak256, toBeHex } from 'ethers';
import { poseidon3 } from 'poseidon-lite';

const FIELD = 21888242871839275222246405745257275088548364400416034343698204186575808495617n;
const LIMB = (1n << 128n) - 1n;
export const ZERO_KEY = toBeHex(0, 32);
export const hash = (domain, left, right) => poseidon3([BigInt(domain), BigInt(left), BigInt(right)]);
const field = (value) => (value % FIELD + FIELD) % FIELD;
const random = (size) => hexlify(crypto.getRandomValues(new Uint8Array(size)));
const fieldSecret = () => BigInt(random(31));
const parseLimbs = (commitment) => [BigInt(commitment) >> 128n, BigInt(commitment) & LIMB];

export class Tree {
  constructor(depth, domain) {
    this.width = 1 << depth;
    this.domain = domain;
    this.nodes = Array(this.width * 2).fill(0n);
    for (let index = this.width - 1; index > 0; index--) this.update(index);
  }

  get root() { return this.nodes[1]; }

  update(index) {
    this.nodes[index] = hash(this.domain, this.nodes[index * 2], this.nodes[index * 2 + 1]);
  }

  set(index, value) {
    if (!Number.isInteger(index) || index < 0 || index >= this.width) throw new Error('Invalid Merkle leaf');
    let node = this.width + index;
    this.nodes[node] = BigInt(value);
    while ((node >>= 1) > 0) this.update(node);
  }

  path(index) {
    if (!Number.isInteger(index) || index < 0 || index >= this.width) throw new Error('Invalid Merkle leaf');
    const siblings = [];
    const directions = [];
    for (let node = this.width + index; node > 1; node >>= 1) {
      siblings.push(this.nodes[node ^ 1]);
      directions.push(node & 1);
    }
    return { siblings, directions };
  }
}

export const statusLeaf = (grant, active) => hash(11, grant, active ? 1 : 0);
const nullifierOf = (note) => hash(9, note.secret, note.commitment);

export function signingKey(seed, sequence) {
  const prefix = toBeHex(sequence, 4);
  const secrets = Array.from({ length: 512 }, (_, index) => computeHmac('sha256', seed, concat([prefix, toBeHex(index, 2)])));
  const hashed = secrets.map((value) => keccak256(value));
  const commitment = keccak256(concat(hashed));
  let signed = false;
  return {
    commitment,
    sign(digest) {
      if (signed) throw new Error('This Lamport key already signed');
      signed = true;
      const message = BigInt(digest);
      const pairs = [];
      for (let bit = 0; bit < 256; bit++) {
        const digit = Number((message >> BigInt(bit)) & 1n);
        pairs.push(secrets[bit * 2 + digit], hashed[bit * 2 + (digit ^ 1)]);
      }
      return concat(pairs);
    },
  };
}

function noteFor(commitment, secret, key, balance, index = null, sequence = 0) {
  const [high, low] = parseLimbs(key);
  const blindedKey = hash(6, secret, hash(5, high, low));
  const noteCommitment = hash(8, hash(7, commitment, blindedKey), balance);
  return { secret, key, balance, index, sequence, commitment: noteCommitment, blindedKey };
}

export function createGrant({ chain, pool, recipient, expires, balance, relay }) {
  const grantSecret = fieldSecret();
  const recoverySecret = fieldSecret();
  const recoveryKey = hash(12, recoverySecret, 0);
  const revocationSecret = random(32);
  const agentSeed = random(32);
  const terms = hash(3, BigInt(getAddress(recipient)), expires);
  const commitment = hash(4, grantSecret, hash(10, terms, recoveryKey));
  const initialNote = noteFor(commitment, fieldSecret(), signingKey(agentSeed, 0).commitment, balance);
  const grant = { chain, pool: getAddress(pool), relay: relay ? getAddress(relay) : null, recipient: getAddress(recipient), expires, grantSecret, recoveryKey, commitment, initialNote };
  return {
    owner: { role: 'owner', grant, recoverySecret, revocationSecret },
    agent: { role: 'agent', grant, agentSeed },
    deposit: [commitment, initialNote.blindedKey, keccak256(revocationSecret), balance],
  };
}

export function replayEvents(logs) {
  const grants = new Tree(3, 1);
  const notes = new Tree(4, 2);
  const registered = new Map();
  const slots = new Map();
  const spent = new Map();
  for (const { name, args } of logs) {
    if (name === 'GrantRegistered') {
      const index = Number(args.grantIndex);
      const commitment = args.grantCommitment;
      grants.set(index, statusLeaf(commitment, true));
      notes.set(Number(args.noteIndex), args.noteCommitment);
      const entry = { index, active: true, commitment, firstIndex: Number(args.noteIndex), firstNote: args.noteCommitment };
      registered.set(String(commitment), entry);
      slots.set(index, entry);
    } else if (name === 'GrantRevoked') {
      const entry = slots.get(Number(args.grantIndex));
      if (!entry) throw new Error('Missing grant registration');
      entry.active = false;
      grants.set(entry.index, statusLeaf(entry.commitment, false));
    } else if (name === 'Settled') {
      spent.set(String(args.nullifier), args);
      if (args.changeCommitment !== 0n) notes.set(Number(args.changeIndex), args.changeCommitment);
    }
  }
  return { grants, notes, registered, spent };
}

export function locateNote(grant, state) {
  const registration = state.registered.get(String(grant.commitment));
  if (!registration) return { registration: null, note: null };
  let note = { ...grant.initialNote, index: registration.firstIndex };
  if (note.commitment !== registration.firstNote) throw new Error('The funded note does not match this backup');
  for (;;) {
    const nullifier = nullifierOf(note);
    const settled = state.spent.get(String(nullifier));
    if (!settled) return { registration, note };
    if (settled.changeCommitment === 0n) return { registration, note: null };
    const high = field(settled.sealedHigh - hash(16, note.secret, nullifier));
    const low = field(settled.sealedLow - hash(17, note.secret, nullifier));
    if (high > LIMB || low > LIMB) throw new Error('The change opening is invalid');
    note = noteFor(grant.commitment, hash(15, note.secret, note.commitment), toBeHex((high << 128n) | low, 32),
      note.balance - settled.amount, Number(settled.changeIndex), note.sequence + 1);
    if (note.commitment !== settled.changeCommitment) throw new Error('The change note does not match this backup');
  }
}

export function prepare({ profile, state, amount, recipient, time }) {
  const { grant } = profile;
  const { registration, note } = locateNote(grant, state);
  if (!note) throw new Error('No unspent note was found for this grant');
  const recovery = profile.role === 'owner';
  if (profile.role !== 'agent' && !recovery) throw new Error('Unknown grant role');
  if (recovery && registration.active && time < grant.expires) throw new Error('Revoke the grant or wait for expiry before recovering funds');
  if (!recovery && (!registration.active || time >= grant.expires)) throw new Error('This grant has ended');
  const value = recovery ? note.balance : amount;
  if (value <= 0n || value > note.balance) throw new Error('The payment exceeds the available balance');

  // For an Agent order the recipient is pulled from the grant, not from a caller field.
  const destination = recovery ? getAddress(recipient) : grant.recipient;
  const nullifier = nullifierOf(note);
  const signing = recovery ? null : signingKey(profile.agentSeed, note.sequence);
  if (signing && signing.commitment !== note.key) throw new Error('This Agent key does not own the current note');
  const change = note.balance - value;
  const nextKey = change === 0n ? ZERO_KEY : signingKey(profile.agentSeed, note.sequence + 1).commitment;
  const [nextKeyHigh, nextKeyLow] = parseLimbs(nextKey);
  const nextNote = change === 0n ? 0n : noteFor(grant.commitment, hash(15, note.secret, note.commitment), nextKey, change).commitment;
  const sealedHigh = change === 0n ? 0n : field(nextKeyHigh + hash(16, note.secret, nullifier));
  const sealedLow = change === 0n ? 0n : field(nextKeyLow + hash(17, note.secret, nullifier));
  const ownerTag = recovery ? hash(13, profile.recoverySecret, hash(14, nullifier, BigInt(destination))) : 0n;
  const keyCommitment = recovery ? ZERO_KEY : note.key;
  const [inputKeyHigh, inputKeyLow] = parseLimbs(note.key);
  const [keyHigh, keyLow] = parseLimbs(keyCommitment);
  const grantPath = state.grants.path(registration.index);
  const notePath = state.notes.path(note.index);
  const order = { activeRoot: state.grants.root, noteRoot: state.notes.root, nullifier, nextNote, recipient: destination,
    amount: value, time, keyCommitment, sealedHigh, sealedLow, ownerTag };
  const input = { mode: recovery ? 1 : 0, activeRoot: order.activeRoot, noteRoot: order.noteRoot, nullifier, nextNote,
    recipient: BigInt(destination), amount: value, time, keyHigh, keyLow, sealedHigh, sealedLow, ownerTag, grantSecret: grant.grantSecret,
    policyRecipient: BigInt(grant.recipient), expires: grant.expires, recoveryKey: grant.recoveryKey,
    recoverySecret: recovery ? profile.recoverySecret : 0n, active: registration.active ? 1 : 0, balance: note.balance,
    noteSecret: note.secret, inputKeyHigh, inputKeyLow, nextKeyHigh, nextKeyLow, grantSiblings: grantPath.siblings,
    grantDirections: grantPath.directions, noteSiblings: notePath.siblings, noteDirections: notePath.directions };
  return { order, input, signing };
}

const jsonBigInt = (_, value) => typeof value === 'bigint' ? { integer: value.toString() } : value;
const reviveBigInt = (_, value) => value && typeof value === 'object' && Object.keys(value).length === 1 &&
  typeof value.integer === 'string' ? BigInt(value.integer) : value;
export const encode = (data) => JSON.stringify(data, jsonBigInt);
export const decode = (data) => JSON.parse(data, reviveBigInt);
