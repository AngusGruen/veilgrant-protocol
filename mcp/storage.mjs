import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';

export async function openJournal(directory) {
  await mkdir(directory, { recursive: true, mode: 0o700 });
  const lockPath = join(directory, 'relay.lock');
  const recordPath = join(directory, 'journal.json');
  const lock = await open(lockPath, 'wx', 0o600).catch((error) => {
    if (error.code === 'EEXIST') throw new Error('This relay already has a signer or an unresolved signer lock.');
    throw error;
  });
  let state;
  async function close() {
    await lock.close();
    await unlink(lockPath);
  }
  try {
    await lock.writeFile(String(process.pid) + '\n');
    state = await readFile(recordPath, 'utf8').then(JSON.parse, (error) => {
      if (error.code !== 'ENOENT') throw error;
      return { version: 1, signatures: {}, payments: {} };
    });
    if (state.version !== 1 || !state.signatures || !state.payments) throw new Error('The signing journal is invalid.');
  } catch (error) {
    await close();
    throw error;
  }
  async function persist(next) {
    const temporary = join(directory, '.' + randomUUID() + '.tmp');
    const file = await open(temporary, 'wx', 0o600);
    try {
      try {
        await file.writeFile(JSON.stringify(next) + '\n');
        await file.sync();
      } finally {
        await file.close();
      }
      await rename(temporary, recordPath);
      state = next;
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
    }
  }
  return {
    close,
    records: () => Object.values(state.payments),
    record: (id) => Object.hasOwn(state.payments, id) ? state.payments[id] : undefined,
    async savePayment(id, row) {
      await persist({ ...state, payments: { ...state.payments, [id]: row } });
    },
    async transact(key, update) {
      const row = update(state.signatures[key]);
      await persist({ ...state, signatures: { ...state.signatures, [key]: row } });
      return row;
    },
  };
}
