// Acesso ao IndexedDB: um registro por lançamento, alimento, receita, favorito, meta, refeição e medição.
// Só o que mudou é gravado, então o tempo de salvar não cresce com o histórico.
import { KEY, LISTS, clean, cleanProfile, emptyState } from './logic.js';

const NAME = 'fitnutri';
const VERSION = 2; // 2: refeições próprias e medidas corporais.
const STORES = ['meta', ...LISTS];

const done = (request) => new Promise((resolve, reject) => {
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});

export function openDb() {
  const request = indexedDB.open(NAME, VERSION);
  request.onupgradeneeded = () => {
    for (const store of STORES) if (!request.result.objectStoreNames.contains(store)) request.result.createObjectStore(store);
  };
  return done(request).then((db) => {
    db.onversionchange = () => db.close();
    return db;
  });
}

export async function readRaw(db) {
  const tx = db.transaction(STORES, 'readonly');
  const lists = await Promise.all(LISTS.map((name) => done(tx.objectStore(name).getAll())));
  const lastBackup = await done(tx.objectStore('meta').get('lastBackup'));
  const profile = await done(tx.objectStore('meta').get('profile'));
  return { ...emptyState(), lastBackup: lastBackup ?? null, ...(profile ? { profile } : {}), ...Object.fromEntries(LISTS.map((name, i) => [name, lists[i]])) };
}

// Lança erro se algum registro estiver corrompido, para a tela nunca gravar por cima dele.
export async function readState(db) {
  const raw = await readRaw(db);
  raw.profile = cleanProfile(raw.profile);
  for (const name of LISTS) raw[name] = raw[name].map(clean[name]);
  return raw;
}

// Uma única transação: ou tudo entra, ou nada muda.
function run(db, fn) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORES, 'readwrite', { durability: 'strict' });
    tx.oncomplete = () => resolve();
    tx.onabort = () => reject(tx.error ?? new Error('Gravação cancelada'));
    fn(tx);
  });
}

// ops: { store, put: registro } | { store, del: chave } | { meta: chave, value }
export const apply = (db, ops) => run(db, (tx) => {
  for (const op of ops) {
    if (op.meta) tx.objectStore('meta').put(op.value, op.meta);
    else if (op.put) tx.objectStore(op.store).put(op.put, op.put[KEY[op.store]]);
    else tx.objectStore(op.store).delete(op.del);
  }
});

export const replaceAll = (db, state) => run(db, (tx) => {
  for (const store of STORES) tx.objectStore(store).clear();
  tx.objectStore('meta').put(state.lastBackup, 'lastBackup');
  tx.objectStore('meta').put(state.profile, 'profile');
  for (const name of LISTS) for (const r of state[name]) tx.objectStore(name).put(r, r[KEY[name]]);
});
