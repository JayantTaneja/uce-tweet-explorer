// Reads liked and bookmarked posts from X exports into one list, merged by post ID.
// A port of likes_explorer/ingest.py: tools/check compares the two.
//
// Accepted files: the X archive (.zip), like.js or bookmark.js from inside it, and JSON or CSV
// from twitter-web-exporter or anything else with an ID (or URL) and a text column.

export const LIKED = 1, SAVED = 2;
const ARCHIVE_NAME = /^(likes?|bookmarks?)(?:-part(\d+))?\.js$/i;
const TWITTER_EPOCH_MS = 1288834974657n;
const FIRST_SNOWFLAKE = 29700859247n; // Earlier post IDs were sequential and carry no date.

// Python's idea of whitespace and word characters, so both versions hand the model the same text.
const WS = '\\t-\\r\\x1c-\\x20\\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000', W = '\\p{L}\\p{N}_';
const TRIM = new RegExp(`^[${WS}]+|[${WS}]+$`, 'gu'), LINKS = new RegExp(`https?://[^${WS}]+`, 'gu');
const HANDLES = new RegExp(`^([${WS}]*@[${W}]+)+`, 'u'), SPACES = new RegExp(`[${WS}]+`, 'gu');
const HANDLE = new RegExp(`^[${W}]{1,30}$`, 'u'), WORD = new RegExp(`[${W}]`, 'gu');

// X substitutes a notice for the text of posts it can no longer show.
const UNAVAILABLE = /^(you.re unable to view this|this (post|tweet) (is|was|from)\b.*(unavailable|deleted|suspended|no longer)|this (post|tweet) is (unavailable|from a suspended account))/i;

const ID_KEYS = ['id', 'tweetId', 'tweet_id', 'rest_id', 'id_str', 'postId', 'post_id'];
const TEXT_KEYS = ['full_text', 'fullText', 'text', 'content', 'tweet_text', 'Tweet Text', 'Content'];
const HANDLE_KEYS = ['screen_name', 'username', 'handle', 'author_username', 'user_screen_name', 'Screen Name'];
const DATE_KEYS = ['created_at', 'createdAt', 'date', 'Date', 'tweeted_at'];
const URL_KEYS = ['url', 'expandedUrl', 'tweet_url', 'link', 'URL'];

/** A problem the visitor can do something about; its message is shown as it is. */
export class ReadError extends Error {}

const strip = s => s.replace(TRIM, '');
const size = s => { let n = 0; for (const _ of s) n++; return n };
const first = (row, keys) => { for (const k of keys) { const v = row[k]; if (v !== undefined && v !== null && v !== '') return v } return null };
const truthy = v => v === true || ['true', '1'].includes(strip(String(v)).toLowerCase());

/** The text the model reads: no links or leading reply handles, which would drown out the topic. */
export const cleanText = text => strip(text.replace(LINKS, ' ').replace(HANDLES, ' ').replace(SPACES, ' '));

// The browser's own rules for things like &amp;. A textarea never runs or loads what is put in it.
let area;
const unescape = text => text.includes('&') ? text.replace(/&(#[0-9]+;?|#[xX][0-9a-fA-F]+;?|[^\t\n\f <&#;]{1,32};?)/g, m => {
  area ??= document.createElement('textarea'); area.innerHTML = m; return area.value;
}) : text;

function postId(row) {
  const value = first(row, ID_KEYS);
  if (value !== null && /^\d+$/.test(strip(String(value)))) return strip(String(value));
  return String(first(row, URL_KEYS) ?? '').match(/\/status(?:es)?\/(\d+)/)?.[1] ?? null;
}

/** Seconds since 1970, from the ID when it encodes one (exact), else from a date column. */
function postedAt(id, row) {
  const n = BigInt(id);
  if (n >= FIRST_SNOWFLAKE) return Number(((n >> 22n) + TWITTER_EPOCH_MS) / 1000n);
  const raw = strip(String(first(row, DATE_KEYS) ?? ''));
  let m = raw.match(/^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?)? ?(Z|[+-]\d\d:?\d\d)?$/);
  if (!m && (m = raw.match(/^[A-Z][a-z]{2} ([A-Z][a-z]{2}) (\d\d?) (\d\d):(\d\d):(\d\d) ([+-]\d{4}) (\d{4})$/))) {
    const month = 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[1]) / 3 + 1;
    m = [0, m[7], month, m[2], m[3], m[4], m[5], m[6]];
  }
  if (!m) return null;
  const zone = m[7] && m[7] !== 'Z' ? (m[7][0] === '-' ? -1 : 1) * (+m[7].slice(1, 3) * 60 + +m[7].slice(-2)) : 0;
  const ms = Date.UTC(+m[1], m[2] - 1, +m[3], +(m[4] ?? 0), +(m[5] ?? 0), +(m[6] ?? 0)) - zone * 6e4;
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

/**
 * When each post was liked, from when each was written, in the order X's archive lists the likes; null if unclear.
 *
 * The archive runs from the newest like to the oldest, without dates. Nobody can like a post before it is written, so
 * each like is at least as recent as every post further down the list. Most likes are of fresh posts, which keeps this
 * close. That is also the test of the order itself: read the right way, many likes fall soon after the post.
 */
export function likeDates(written) {
  const n = written.length; if (n < 20) return null;
  const newestFirst = times => { const out = new Array(n); let latest = 0; for (let i = n - 1; i >= 0; i--) out[i] = latest = Math.max(latest, times[i]); return out };
  const down = newestFirst(written), up = newestFirst([...written].reverse()).reverse();
  const [a, b] = [down, up].map(dates => dates.reduce((s, t, i) => s + (t - written[i] <= 30 * 86400), 0) / n), best = a >= b ? down : up;
  // A list sorted by post date also looks fresh, but says nothing about when the likes happened.
  return Math.max(a, b) >= .4 && Math.abs(a - b) >= .2 && best.some((t, i) => t !== written[i]) ? best : null;
}

function sourceFromName(name) {
  name = name.toLowerCase();
  const flags = (/bookmark|saved/.test(name) ? SAVED : 0) | (/like|favou?rite/.test(name) ? LIKED : 0);
  return flags === LIKED || flags === SAVED ? flags : 0;
}

const isObject = v => v !== null && typeof v === 'object' && !Array.isArray(v);
// Post IDs written as plain numbers are too long for JavaScript to hold exactly, so read them as text.
const parseJSON = raw => JSON.parse(raw.replace(/"(?:[^"\\]|\\.)*"|-?\d{16,}(?![\d.eE])/g, m => m[0] === '"' ? m : `"${m}"`));

function rowsFromArchiveJS(raw) {
  // Each entry is wrapped, as in {"like": {"tweetId": ...}}.
  return parseJSON(raw.slice(raw.indexOf('['), raw.lastIndexOf(']') + 1)).filter(isObject).map(r => {
    const values = Object.values(r); return values.length === 1 && isObject(values[0]) && Object.keys(values[0]).length ? values[0] : r;
  });
}

function rowsFromJSON(raw) {
  let data = parseJSON(raw);
  if (isObject(data)) data = Object.values(data).find(Array.isArray) ?? [];
  return Array.isArray(data) ? data.filter(isObject) : [];
}

function rowsFromCSV(raw) {
  const rows = []; let row = [], cell = '', quoted = false, i = 0;
  const endRow = () => { row.push(cell); cell = ''; if (row.length > 1 || row[0] !== '') rows.push(row); row = [] };
  for (; i < raw.length; i++) {
    const c = raw[i];
    if (quoted) { if (c !== '"') cell += c; else if (raw[i + 1] === '"') { cell += '"'; i++ } else quoted = false }
    else if (c === '"' && cell === '') quoted = true;
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && raw[i + 1] === '\n') i++; endRow() }
    else cell += c;
  }
  if (cell !== '' || row.length) endRow();
  const [head = [], ...body] = rows;
  // twitter-web-exporter writes line breaks inside cells as a literal \n.
  return body.map(r => Object.fromEntries(head.map((k, j) => [k, r[j]?.replaceAll('\\n', '\n') ?? null]).filter(([k]) => k)));
}

/* Zip files: only the list of contents and the wanted entries are read, so a huge archive is no problem. */
const bytes = async (file, start, end) => new DataView(await file.slice(start, end).arrayBuffer());

async function zipEntries(file) {
  const tail = Math.max(0, file.size - 65557), v = await bytes(file, tail, file.size);
  let end = v.byteLength - 22; while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) throw new ReadError(`${file.name} is not a complete .zip file. Try downloading it again.`);
  let count = v.getUint16(end + 10, true), length = v.getUint32(end + 12, true), start = v.getUint32(end + 16, true);
  if (count === 0xffff || length === 0xffffffff || start === 0xffffffff) { // Zip64, for archives over 4 GB.
    const at = tail + end - 20, locator = await bytes(file, at, at + 20);
    if (locator.getUint32(0, true) !== 0x07064b50) throw new ReadError(`${file.name} could not be read.`);
    const where = Number(locator.getBigUint64(8, true)), big = await bytes(file, where, where + 56);
    [count, length, start] = [32, 40, 48].map(o => Number(big.getBigUint64(o, true)));
  }
  const d = await bytes(file, start, start + length), entries = [], decoder = new TextDecoder();
  for (let i = 0, p = 0; i < count && p + 46 <= d.byteLength; i++) {
    const [nameLength, extraLength, noteLength] = [28, 30, 32].map(o => d.getUint16(p + o, true));
    const e = { name: decoder.decode(new Uint8Array(d.buffer, p + 46, nameLength)), method: d.getUint16(p + 10, true), locked: d.getUint16(p + 8, true) & 1,
      packed: d.getUint32(p + 20, true), full: d.getUint32(p + 24, true), start: d.getUint32(p + 42, true) };
    for (let x = p + 46 + nameLength, stop = x + extraLength; x + 4 <= stop;) {
      const id = d.getUint16(x, true), n = d.getUint16(x + 2, true); let o = x + 4;
      if (id === 1) for (const k of ['full', 'packed', 'start']) if (e[k] === 0xffffffff) { e[k] = Number(d.getBigUint64(o, true)); o += 8 }
      x += 4 + n;
    }
    entries.push(e); p += 46 + nameLength + extraLength + noteLength;
  }
  return entries;
}

async function zipText(file, e) {
  if (e.locked) throw new ReadError(`${file.name} is password protected.`);
  const h = await bytes(file, e.start, e.start + 30), from = e.start + 30 + h.getUint16(26, true) + h.getUint16(28, true);
  const data = file.slice(from, from + e.packed);
  if (e.method === 0) return data.text();
  if (e.method !== 8) throw new ReadError(`${file.name} uses a kind of compression this page can't read.`);
  return new Response(data.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
}

/** [name, text, which archive it is from] for every readable export in the chosen files. */
async function documents(files) {
  const out = [];
  for (const file of files) {
    if (/\.zip$/i.test(file.name)) {
      const wanted = (await zipEntries(file)).map(e => [e.name.split('/').pop(), e]).filter(([name]) => ARCHIVE_NAME.test(name));
      if (!wanted.length) throw new ReadError(`${file.name} has no likes or bookmarks in it. Choose the .zip that X sent you.`);
      for (const [name, e] of wanted) out.push([name, await zipText(file, e), file]);
    } else if (/\.(json|csv)$/i.test(file.name) || ARCHIVE_NAME.test(file.name)) out.push([file.name, await file.text(), null]);
    else throw new ReadError(`${file.name} is not a file this page can use. Choose the .zip from X, or like.js from inside it.`);
  }
  return out;
}

/** Returns { posts, report }. `assume` labels rows whose file does not say liked or saved. */
export async function loadPosts(files, assume = 0) {
  const posts = new Map(), report = { files: [], noId: 0, unlabelled: [] }, orders = new Map();
  for (let [name, raw, archive] of await documents(files)) {
    raw = raw.replace(/^\ufeff/, ''); let rows;
    try { rows = /\.js$/i.test(name) ? rowsFromArchiveJS(raw) : /\.csv$/i.test(name) ? rowsFromCSV(raw) : rowsFromJSON(raw) }
    catch { throw new ReadError(`${name} could not be read. It may be damaged or not an X export.`) }
    const byName = sourceFromName(name), listed = []; let used = 0, unlabelled = 0;
    for (const row of rows) {
      const id = postId(row);
      if (id === null) { report.noId++; continue }
      const source = (byName | (truthy(row.favorited) ? LIKED : 0) | (truthy(row.bookmarked) ? SAVED : 0)) || assume;
      if (!source) { unlabelled++; continue }
      used++; listed.push(id);
      let text = strip(unescape(String(first(row, TEXT_KEYS) ?? '')));
      if (UNAVAILABLE.test(text)) text = '';
      const handle = String(first(row, HANDLE_KEYS) ?? '').replace(/^@+/, '');
      let post = posts.get(id);
      if (!post) posts.set(id, post = { id, text: '', handle: '', source: 0, posted: postedAt(id, row), liked: null });
      post.source |= source;
      // Archives shorten long posts, so keep the fullest version seen (links do not count).
      if (!post.text || size(cleanText(text)) > size(cleanText(post.text))) post.text = text;
      post.handle ||= HANDLE.test(handle) ? handle : '';
    }
    report.files.push([name, used]);
    const part = ARCHIVE_NAME.exec(name);
    if (part && byName === LIKED) { if (!orders.has(archive)) orders.set(archive, []); orders.get(archive).push([+(part[2] ?? 0), listed]) }
    if (unlabelled) report.unlabelled.push([name, unlabelled]);
  }
  for (const parts of orders.values()) {
    const ids = parts.sort((a, b) => a[0] - b[0]).flatMap(p => p[1]).filter(id => BigInt(id) >= FIRST_SNOWFLAKE);
    likeDates(ids.map(id => posts.get(id).posted))?.forEach((when, i) => { posts.get(ids[i]).liked ??= when });
  }
  const order = [...posts.values()].map(p => [BigInt(p.id), p]).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0).map(x => x[1]);
  for (const p of order) { p.clean = cleanText(p.text); p.readable = (p.clean.match(WORD)?.length ?? 0) >= 3 }
  return { posts: order, report };
}
