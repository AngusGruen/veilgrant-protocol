export function signatureRecordKey(grant, noteKey) {
  return `${grant.chain}:${grant.pool.toLowerCase()}:${noteKey}`;
}

// The same committed digest can be retried with fresh roots and proof inputs.
export async function signatureFor(journal, key, digest, sign) {
  const record = await journal.transact(key, (existing) => {
    if (existing && existing.digest !== digest) throw new Error('This one-time key is reserved for another payment. Retry its original amount.');
    if (existing?.signature) return existing;
    return { digest, signature: sign(digest) };
  });
  return record.signature;
}

export function browserJournal() {
  const database = new Promise((resolve, reject) => {
    const request = indexedDB.open('veilgrant-ots', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('orders');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

  return {
    async transact(key, update) {
      const db = await database;
      return new Promise((resolve, reject) => {
        const tx = db.transaction('orders', 'readwrite', { durability: 'strict' });
        const store = tx.objectStore('orders');
        const lookup = store.get(key);
        let record;
        let cause;
        lookup.onsuccess = () => {
          try {
            record = update(lookup.result);
            store.put(record, key);
          } catch (error) {
            cause = error;
            tx.abort();
          }
        };
        tx.oncomplete = () => resolve(record);
        tx.onabort = () => reject(cause ?? tx.error ?? new Error('The signing journal could not be saved'));
      });
    },
  };
}
