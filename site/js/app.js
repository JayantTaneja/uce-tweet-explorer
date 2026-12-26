// The page around the dashboard: choosing files, showing progress, and opening or saving the result.
import { loadPosts, ReadError } from './archive.js';
import { forget, kept, tidy } from './download.js';
import { FILES, TOTAL, useLocalCopy } from './files.js';
import { describeChip } from './chip.js';
import { fillPage } from './insights.js';

const $ = id => document.getElementById(id), nf = new Intl.NumberFormat('en'), num = n => nf.format(n), count = (n, one, many = one + 's') => `${num(n)} ${n === 1 ? one : many}`;
const mb = n => `${num(Math.round(n / 1e6))} MB`, say = text => { $('say').textContent = text };
const minutes = s => s < 50 ? 'less than a minute' : s < 5400 ? `about ${count(Math.max(1, Math.round(s / 60)), 'minute')}` : `about ${count(Math.round(s / 3600), 'hour')}`;
const query = new URLSearchParams(location.search), local = query.has('local') && ['localhost', '127.0.0.1'].includes(location.hostname); if (local) useLocalCopy();
// Typical posts a second, used until this device's own speed is known. An ordinary laptop's graphics chip, and one processor core.
const SPEED = { webgpu: 15, dedicated: 40, wasm: 1 }, SLOW_CHOICE = { webgpu: 2000, wasm: 500 };
let posts = [], device = 'wasm', worker = null, payload = null;

const show = part => { for (const id of ['choose', 'ready', 'busy']) $(id).hidden = id !== part; $('problem').hidden = true };
function problem(text, button, action) {
  $('what').textContent = text; $('problem').hidden = false; $('retry').hidden = !button;
  if (button) { $('retry').textContent = button; $('retry').onclick = action }
}

// Adding ?cpu to the address skips the graphics chip, for when it misbehaves.
const gpu = (async () => { try { return query.has('cpu') ? null : await navigator.gpu?.requestAdapter() ?? null } catch { return null } })();
const chip = gpu.then(describeChip);
chip.then(c => {
  if (!c.name) return;
  $('using').textContent = `This browser is using ${c.name}${c.shared ? ', which is built into the processor.' : '.'}`; $('using').hidden = false;
  $('switch').hidden = !c.maybeFaster;
});
async function showStored() { const n = await kept(Object.values(FILES)); $('forget').hidden = !n; return n }

/* Choosing files */
async function open(files) {
  if (!files.length || worker) return;
  show('choose'); say('Reading your files');
  try {
    let { posts: found, report } = await loadPosts(files);
    // A lone file that doesn't say what it holds: likes are by far the likelier.
    let guessed = false; if (!found.length && report.unlabelled.length) { ({ posts: found, report } = await loadPosts(files, 1)); guessed = true }
    const readable = found.filter(p => p.readable);
    if (readable.length < 5) throw new ReadError(found.length ? 'There are too few posts with text here to explore. It takes at least 5.' : 'No liked or bookmarked posts were found in that file.');
    posts = found; device = await gpu ? 'webgpu' : 'wasm';
    const saved = found.filter(p => p.source & 2).length, liked = found.filter(p => p.source & 1).length;
    $('found').textContent = [liked && count(liked, 'liked post'), saved && count(saved, 'bookmark')].filter(Boolean).join(' and ');
    const missing = found.length - readable.length;
    $('detail').textContent = [missing ? `${num(missing)} of them ${missing === 1 ? 'has' : 'have'} no text to read, only images, links or posts that are gone.` : '', guessed ? 'The file doesn’t say what these posts are, so they are treated as likes.' : ''].filter(Boolean).join(' ');
    const steps = [500, 2000, 5000, 10000, 20000].filter(n => n < readable.length * .8), slow = readable.length > SLOW_CHOICE[device];
    $('howmany').hidden = !slow || !steps.length;
    $('limit').replaceChildren(...[...(slow ? steps : []), 0].map(n => Object.assign(document.createElement('option'), { value: n, textContent: n ? `the newest ${num(n)} posts` : `all ${num(readable.length)} posts` })));
    $('limit').value = 0; await plan(); show('ready'); $('found').focus(); say('');
  } catch (e) {
    say(''); if (!(e instanceof ReadError)) console.error(e);
    problem(e instanceof ReadError ? e.message : 'That file could not be read. Choose the .zip that X sent you.');
  }
}
// Post IDs grow with time, so the newest posts are the last ones.
const chosen = () => { const n = +$('limit').value; if (!n) return posts; const readable = posts.filter(p => p.readable); return posts.slice(posts.indexOf(readable[readable.length - n])) };
async function plan() {
  const n = chosen().filter(p => p.readable).length, left = TOTAL - await showStored(), { name, dedicated, maybeFaster, risky } = await chip, time = minutes(n / SPEED[device === 'webgpu' && dedicated ? 'dedicated' : device]);
  $('plan').textContent = (left > 1e6 ? `First, ${mb(left)} of model files will download. ` : 'The model is already downloaded. ') +
    (device === 'webgpu' ? `Reading ${count(n, 'post')} should then take ${time}.` : `This browser can’t use your graphics chip, so reading ${count(n, 'post')} should take ${time}. A recent Chrome or Edge is usually much faster.`);
  const how = Object.assign(document.createElement('button'), { className: 'link', textContent: 'How to switch', onclick: () => { $('switch').open = true; $('hardware').scrollIntoView({ block: 'center' }) } });
  $('chip').replaceChildren(...[risky && 'Phones, tablets and Safari may run out of memory. If this fails, try Chrome or Edge on a computer. ', device === 'webgpu' && name && `Using ${name}. `, ...(device === 'webgpu' && maybeFaster ? ['An NVIDIA or AMD card, if you have one, would be faster. ', how] : [])].filter(Boolean));
}

/* Running the model */
const leaving = e => e.preventDefault();
function stop() { worker?.terminate(); worker = null; removeEventListener('beforeunload', leaving) }
function start() {
  const list = chosen().map(({ id, text, handle, source, posted, liked, clean, readable }) => ({ id, text, handle, source, posted, liked, clean, readable }));
  show('busy'); addEventListener('beforeunload', leaving);
  const at = (doing, part, left = '') => { if ($('doing').textContent !== doing) { $('doing').textContent = doing; say(doing) } if (part == null) $('bar').removeAttribute('value'); else $('bar').value = part; $('left').textContent = left };
  at('Getting the model', null); $('doing').focus();
  // Speed changes with whatever else the device is doing, so the time left comes from the last half minute.
  let recent = [{ share: 0, seconds: 0 }];
  const left = m => { recent.push(m); while (recent.length > 2 && m.seconds - recent[1].seconds > 30) recent.shift(); const [a] = recent; return (1 - m.share) * (m.seconds - a.seconds) / (m.share - a.share) };
  // Started this way, the worker is held to this page's rules about which sites it may contact.
  const code = URL.createObjectURL(new Blob([`import ${JSON.stringify(new URL('worker.js', import.meta.url).href)};postMessage({type:'up'});`], { type: 'text/javascript' }));
  worker = new Worker(code, { type: 'module' });
  worker.onerror = e => { e.preventDefault(); failed('download', e.message || 'The page’s files did not load.') };
  worker.onmessage = ({ data: m }) => {
    if (m.type === 'up') { URL.revokeObjectURL(code); worker.postMessage({ posts: list, device, local }) }
    if (m.type === 'download') at('Getting the model', m.loaded / m.total, `${mb(m.loaded)} of ${mb(m.total)}`);
    if (m.type === 'setup') at('Setting up the model', null, 'This takes a few seconds.');
    if (m.type === 'read') { const s = m.done ? left(m) : 0; at('Reading your posts', m.share, `${num(m.done)} of ${num(m.total)}` + (m.seconds > 3 && m.done < m.total ? `, ${minutes(s)} left` : '')) }
    if (m.type === 'insights') at('Working out the insights', m.done || null);
    if (m.type === 'done') { stop(); if (m.cut) m.payload.cut = m.cut; openResult(m.payload, m.cut ? `${count(m.cut, 'very long post was', 'very long posts were')} read only in part.` : '') }
    if (m.type === 'failed') failed(m.stage, m.message);
  };
}
function failed(stage, message) {
  stop(); show('ready'); plan(); console.error(stage, message);
  if (stage === 'download') return problem(/damaged/.test(message) ? message : 'The model could not be downloaded. Check your connection; what has arrived so far is kept.', 'Try again', start);
  if (device === 'webgpu') return problem('Your graphics chip could not run the model, perhaps because it ran out of memory. Closing other tabs can help.', 'Use the processor instead (slower)', () => { device = 'wasm'; start() });
  problem('The model could not run in this browser, perhaps because it ran out of memory. Closing other tabs can help.', 'Try again', start);
}

/* The result */
const files = Promise.all(['dashboard.html', 'dashboard.js'].map(f => fetch(f).then(r => { if (!r.ok) throw new Error(f); return r.text() }))); files.catch(() => {});
async function openResult(data, aside = '', topic = null) {
  payload = data; const [page] = await files;
  $('view').srcdoc = fillPage(page, { ...payload, visit: true, open: topic }); $('aside').textContent = aside; $('save').hidden = !!payload.sample; $('again').textContent = payload.sample ? 'Open your archive' : 'Open another archive';
  $('start').hidden = true; $('result').hidden = false; scrollTo(0, 0); $('view').focus(); say('Your dashboard is ready');
}
async function save() {
  const [page, script] = await files, a = document.createElement('a');
  const font = await fetch('vendor/space-grotesk.woff2').then(r => r.ok ? r.blob() : Promise.reject()).then(b => new Promise(done => { const read = new FileReader(); read.onload = () => done(read.result.replace(/^data:[^;,]*/, 'data:font/woff2')); read.readAsDataURL(b) })).catch(() => null);
  a.href = URL.createObjectURL(new Blob([fillPage(page, payload, script, font)], { type: 'text/html' })); a.download = 'what-i-like-on-x.html'; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 6e4); $('aside').textContent = 'The saved file contains your posts, so be careful who you share it with.';
}
function restart() { stop(); posts = []; payload = null; $('view').srcdoc = ''; $('result').hidden = true; $('start').hidden = false; $('file').value = ''; show('choose'); showStored(); $('pick').focus() }

$('pick').onclick = () => $('file').click(); $('file').onchange = e => open([...e.target.files]);
const openSample = async (topic = null) => { try { const r = await fetch('sample.json'); if (!r.ok) throw new Error(r.status); await openResult(await r.json(), '', topic) } catch (e) { console.error(e); problem('The sample could not be loaded. Check your connection and try again.') } };
$('sample').onclick = () => openSample();
// The islands on the start page are the sample's own, so each opens the sample at its topic.
for (const g of document.querySelectorAll('.isles [data-topic]')) g.addEventListener('click', () => openSample(+g.dataset.topic));
$('go').onclick = start; $('other').onclick = restart; $('again').onclick = restart; $('save').onclick = save; $('limit').onchange = plan;
$('cancel').onclick = () => { stop(); show('ready'); plan(); $('go').focus() };
$('forget').onclick = async () => { await forget(); await showStored(); if (!$('ready').hidden) await plan(); say('The downloaded model was deleted') };
let depth = 0; const over = on => $('stage').classList.toggle('over', on);
addEventListener('dragenter', e => { e.preventDefault(); depth++; over(true) }); addEventListener('dragleave', () => { if (--depth <= 0) { depth = 0; over(false) } });
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); depth = 0; over(false); if (!$('start').hidden && $('busy').hidden) open([...e.dataTransfer.files]) });
$('size').textContent = mb(TOTAL); (local ? Promise.resolve() : tidy(Object.values(FILES))).then(showStored);
