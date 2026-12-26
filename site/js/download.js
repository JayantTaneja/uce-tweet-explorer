// Downloads large files in parts and keeps the parts, so an interrupted visit picks up where it stopped
// and the next visit downloads nothing.
const STORE = 'uce-model-1', PART = 16 * 2 ** 20, AT_ONCE = 4;

const store = async () => { try { return await caches.open(STORE) } catch { return null } }; // Not available in some private windows.
const parts = file => Array.from({ length: Math.ceil(file.size / PART) }, (_, i) => ({ start: i * PART, end: Math.min(file.size, (i + 1) * PART), key: `${file.url}?part=${i}-${PART}-${file.sha256.slice(0, 12)}` }));
const wait = ms => new Promise(r => setTimeout(r, ms));

/** How many bytes of these files are already kept in this browser. */
export async function kept(files) {
  const s = await store(); if (!s) return 0;
  const have = new Set((await s.keys()).map(r => r.url));
  return files.flatMap(parts).filter(p => have.has(p.key)).reduce((n, p) => n + p.end - p.start, 0);
}

/** Drops kept parts that belong to none of these files, such as an earlier release's. */
export async function tidy(files) {
  const s = await store(), wanted = new Set(files.flatMap(parts).map(p => p.key));
  for (const r of await s?.keys() ?? []) if (!wanted.has(r.url)) await s.delete(r);
}

export const forget = () => caches.delete(STORE);

async function fetchPart(file, p, into, progress) {
  for (let attempt = 0; ; attempt++) {
    let got = 0;
    try {
      const whole = p.start === 0 && p.end === file.size, r = await fetch(file.url, whole ? {} : { headers: { Range: `bytes=${p.start}-${p.end - 1}` } });
      if (!r.ok || (!whole && r.status !== 206)) throw new Error(`The server answered ${r.status}`);
      for (const reader = r.body.getReader(); ;) {
        const { done, value } = await reader.read(); if (done) break;
        if (got + value.length > p.end - p.start) throw new Error('More data than expected');
        into.set(value, p.start + got); got += value.length; progress(value.length);
      }
      if (got !== p.end - p.start) throw new Error('The connection closed early');
      return;
    } catch (e) { progress(-got); if (attempt === 4) throw e; await wait(500 * 2 ** attempt) }
  }
}

/** The file's bytes. `progress` is told about each batch of bytes as it arrives, from either place. */
export async function download(file, progress = () => {}) {
  const s = await store(), into = new Uint8Array(file.size), todo = parts(file), all = [...todo];
  const work = async () => {
    for (let p; (p = todo.shift());) {
      const saved = await s?.match(p.key);
      if (saved) { const b = new Uint8Array(await saved.arrayBuffer()); if (b.length === p.end - p.start) { into.set(b, p.start); progress(b.length); continue } }
      await fetchPart(file, p, into, progress);
      try { await s?.put(p.key, new Response(into.slice(p.start, p.end))) } catch { /* No room to keep it; it still works this time. */ }
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  const sum = [...new Uint8Array(await crypto.subtle.digest('SHA-256', into))].map(b => b.toString(16).padStart(2, '0')).join('');
  if (sum !== file.sha256) { for (const p of all) await s?.delete(p.key); throw new Error('A model file arrived damaged. Try again to download a fresh copy.') }
  return into;
}
