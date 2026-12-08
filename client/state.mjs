import { replayEvents } from './core.mjs';

export async function readState(pool, provider, fromBlock) {
  const head = await provider.getBlock('latest');
  const address = await pool.getAddress();
  const topics = ['GrantRegistered', 'GrantRevoked', 'Settled'].map((name) => pool.interface.getEvent(name).topicHash);
  const logs = [];
  for (let from = Number(fromBlock); from <= head.number; from += 1500) {
    const hits = await provider.getLogs({ address, fromBlock: from, toBlock: Math.min(from + 1499, head.number), topics: [topics] });
    logs.push(...hits);
  }
  logs.sort((a, b) => a.blockNumber - b.blockNumber || a.index - b.index);
  const state = replayEvents(logs.map((log) => pool.interface.parseLog(log)));
  const [activeRoot, noteRoot] = await Promise.all([
    pool.activeRoot({ blockTag: head.number }), pool.noteRoot({ blockTag: head.number }),
  ]);
  if (state.grants.root !== activeRoot || state.notes.root !== noteRoot) throw new Error('Pool history is incomplete. Try another Sepolia RPC.');
  return { ...state, time: BigInt(head.timestamp) };
}

export function withBudgetTime(grant, now) {
  return grant.expires - 1n < now + 420n ? grant.expires - 1n : now + 420n;
}
