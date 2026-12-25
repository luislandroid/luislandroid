// Armazenamento das imagens das plantas na web: IndexedDB (localStorage é pequeno demais).
const DB = 'takeoff-ai';
const STORE = 'images';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const req = fn(db.transaction(STORE, mode).objectStore(STORE));
    req.onsuccess = () => resolve(req.result as T);
    req.onerror = () => reject(req.error);
  });
}

export async function saveImage(id: string, base64Jpeg: string): Promise<string> {
  const ref = `idb:${id}`;
  await tx('readwrite', (s) => s.put(`data:image/jpeg;base64,${base64Jpeg}`, ref));
  return ref;
}

const cache = new Map<string, string>();

export async function loadImageUri(ref: string): Promise<string> {
  if (!ref.startsWith('idb:')) return ref;
  const hit = cache.get(ref);
  if (hit) return hit;
  const data = (await tx<string | undefined>('readonly', (s) => s.get(ref))) ?? '';
  cache.set(ref, data);
  return data;
}

export async function deleteImage(ref: string) {
  cache.delete(ref);
  if (ref.startsWith('idb:')) await tx('readwrite', (s) => s.delete(ref));
}

/** Conteúdo da imagem em base64 (para o backup). */
export async function readImageBase64(ref: string): Promise<string> {
  const uri = await loadImageUri(ref);
  return uri.startsWith('data:') ? uri.slice(uri.indexOf(',') + 1) : '';
}

/** Referência local da imagem da planta, se ela já estiver neste navegador. */
export async function findImage(sheetId: string): Promise<string | null> {
  const ref = `idb:${sheetId}`;
  const data = await tx<string | undefined>('readonly', (s) => s.get(ref));
  return data ? ref : null;
}
