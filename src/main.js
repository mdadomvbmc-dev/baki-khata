import './style.css';
import '@fontsource/hind-siliguri/400.css';
import '@fontsource/hind-siliguri/600.css';
import '@fontsource/hind-siliguri/700.css';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { FileOpener } from '@capacitor-community/file-opener';
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, sendPasswordResetEmail } from 'firebase/auth';
import { collection, doc, addDoc, updateDoc, deleteDoc, setDoc, onSnapshot, writeBatch } from 'firebase/firestore';
import { Chart, registerables } from 'chart.js';
import { auth, db } from './firebase.js';
import { t, getLang, setLang } from './i18n.js';
import { bnToEn, digits, parseAmount, normName, cleanName, cleanPhone, intl, makeKeyer, round2, chunk, fillTpl, paidSum, orderDue, mergeItems } from './util.js';

Chart.register(...registerables);
Chart.defaults.font.family = "'Hind Siliguri', system-ui, sans-serif";

const LOGO = import.meta.env.BASE_URL + 'logo.png';
const GH_REPO = import.meta.env.VITE_GH_REPO || '';
const NATIVE = Capacitor.isNativePlatform();
const $ = (s) => document.querySelector(s);
const p2 = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loc = () => (getLang() === 'bn' ? 'bn-BD' : 'en-US');
const money = (n) => '৳' + Number(n || 0).toLocaleString(loc());
const sum = (a) => a.reduce((x, e) => x + (Number(e.amount) || 0), 0);
const N = (x) => Number(x).toLocaleString(loc());
const $$ = (s) => [...document.querySelectorAll(s)];
const cg = (w) => `<colgroup>${w.map((x) => `<col style="width:${x}%">`).join('')}</colgroup>`; // fixed column widths for PDF tables
const ORD_ST = ['pending', 'ready', 'done', 'cancelled'];
const ORD_OPEN = ['pending', 'ready']; // orders that are still running
// Same phone = same customer; a no-phone entry joins its customer only when the name has exactly one phone.
let _kE = null, _kO = null, _kFn = null;
const custKey = (e) => { if (_kE !== S.entries || _kO !== S.orders) { _kE = S.entries; _kO = S.orders; _kFn = makeKeyer(S.entries.concat(S.orders)); } return _kFn(e); };
const daysAgo = (d) => { const t0 = new Date(); t0.setHours(0, 0, 0, 0); return Math.max(0, Math.floor((t0 - new Date(d + 'T00:00:00')) / 864e5)); };
const fmtDate = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const monthLabel = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString(loc(), { month: 'short', year: '2-digit' }); };
const shiftMonth = (m, k) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}`; };

const S = { user: null, ready: false, entries: [], settings: { shop: '', msg: '' }, tab: 'home', status: 'due', q: '', village: '', month: today().slice(0, 7), authMode: 'login', unsubs: [], charts: [], sheetOpen: false, rpPeriod: 'all', rpMonth: today().slice(0, 7), ins: null, reg: null, sugAll: false, sugList: [], amt: null, orders: [], stock: [], ordTab: 'pending', oq: '', stMode: 'all' };

const ICONS = {
  home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  report: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h8"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  bag: '<path d="M6 2L3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4z"/><path d="M3 6h18"/><path d="M16 10a4 4 0 0 1-8 0"/>',
  box: '<path d="M16.5 9.4l-9-5.19"/><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.27 6.96L12 12.01l8.73-5.05"/><path d="M12 22.08V12"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>'
};
const ico = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[n]}</svg>`;

/* ---------- helpers: toast, sheet, files, links ---------- */
let toastTimer;
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 2400); }
// modal = true: tapping outside does NOT close it (forms must not lose typed data by accident)
function openSheet(html, modal) { S.sheetOpen = true; $('#sheet').innerHTML = `<div class="ov"${modal ? '' : ' data-act="close"'}><div class="sh" role="dialog" aria-modal="true">${html}</div></div>`; }
function closeSheet() { S.sheetOpen = false; S.sugAll = false; S.sugList = []; S.amt = null; $('#sheet').innerHTML = ''; }
const fixDigits = (el) => { const v = bnToEn(el.value); if (v !== el.value) el.value = v; };
function monthPicker(id, val) {
  const [y, m] = val.split('-').map(Number), cy = new Date().getFullYear();
  const ys = S.entries.map((e) => parseInt(String(e.date).slice(0, 4), 10)).filter(Boolean);
  const lo = ys.reduce((a, b) => Math.min(a, b), Math.min(cy - 3, y)), hi = Math.max(cy + 1, y);
  const mo = Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${i + 1 === m ? 'selected' : ''}>${new Date(2000, i, 1).toLocaleDateString(loc(), { month: 'long' })}</option>`).join('');
  let yo = ''; for (let k = hi; k >= lo; k--) yo += `<option value="${k}" ${k === y ? 'selected' : ''}>${k.toLocaleString(loc(), { useGrouping: false })}</option>`;
  return `<span class="mp" id="${id}" data-mp><select data-mpm aria-label="${t('month')}">${mo}</select><select data-mpy aria-label="${t('year')}">${yo}</select></span>`;
}
const mpValue = (el) => `${el.querySelector('[data-mpy]').value}-${p2(el.querySelector('[data-mpm]').value)}`;
function go(url) { if (/^https?:/.test(url) && !NATIVE) window.open(url, '_blank'); else window.location.href = url; }

async function saveBlob(blob, name) {
  if (!NATIVE) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000); return;
  }
  const b64 = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
  await Filesystem.writeFile({ path: name, data: b64, directory: Directory.Cache });
  const { uri } = await Filesystem.getUri({ path: name, directory: Directory.Cache });
  await Share.share({ title: name, url: uri, dialogTitle: name });
}

/* ---------- data layer ---------- */
const entriesCol = () => collection(db, 'users', S.user.uid, 'entries');
const entryDoc = (id) => doc(db, 'users', S.user.uid, 'entries', id);
const ordersCol = () => collection(db, 'users', S.user.uid, 'orders');
const orderDoc = (id) => doc(db, 'users', S.user.uid, 'orders', id);
const stockCol = () => collection(db, 'users', S.user.uid, 'stock');
const stockDoc = (id) => doc(db, 'users', S.user.uid, 'stock', id);
const settingsDoc = () => doc(db, 'users', S.user.uid, 'meta', 'settings');
const fail = (e) => toast(e && e.message ? e.message : String(e));

// Whatever is stored, the app always works with clean, complete objects.
const normOrder = (id, v) => ({
  ...v, id, name: v.name || '', phone: v.phone || '', village: v.village || '', note: v.note || '', date: v.date || today(), no: Number(v.no) || 0, moved: Number(v.moved) || 0,
  price: v.price == null || v.price === '' ? null : Number(v.price), status: ORD_ST.includes(v.status) ? v.status : 'pending',
  items: Array.isArray(v.items) ? v.items.map((i) => ({ n: String(i.n ?? ''), q: Number(i.q) > 0 ? Number(i.q) : 1 })) : [],
  pays: Array.isArray(v.pays) ? v.pays.map((p) => ({ a: Number(p.a) || 0, d: p.d || '', t: Number(p.t) || 0 })) : []
});
const normStock = (id, v) => ({ ...v, id, name: v.name || '', qty: Number(v.qty) > 0 ? Number(v.qty) : 1, note: v.note || '', done: v.done === true });

function subscribe(uid) {
  unsubscribeAll();
  S.unsubs.push(onSnapshot(collection(db, 'users', uid, 'entries'), (snap) => {
    S.entries = snap.docs.map((d) => { const v = d.data(); return { ...v, id: d.id, amount: Number(v.amount) || 0, date: v.date || today(), name: v.name || '', status: v.status === 'paid' ? 'paid' : 'due' }; });
    refresh();
  }, fail));
  S.unsubs.push(onSnapshot(collection(db, 'users', uid, 'orders'), (snap) => { S.orders = snap.docs.map((d) => normOrder(d.id, d.data())); refresh(); }, fail));
  S.unsubs.push(onSnapshot(collection(db, 'users', uid, 'stock'), (snap) => { S.stock = snap.docs.map((d) => normStock(d.id, d.data())); refresh(); }, fail));
  S.unsubs.push(onSnapshot(doc(db, 'users', uid, 'meta', 'settings'), (snap) => {
    S.settings = { shop: '', msg: '', ...(snap.data() || {}) };
    const h = $('#shopname'); if (h) h.textContent = S.settings.shop || t('app');
  }, fail));
}
function unsubscribeAll() { S.unsubs.forEach((u) => u()); S.unsubs = []; }
// Change an order: shown at once (local copy), and written to Firestore (offline-safe, not awaited).
function patchOrder(id, patch) {
  const o = S.orders.find((x) => x.id === id); if (!o) return null;
  Object.assign(o, patch);
  updateDoc(orderDoc(id), patch).catch(fail);
  refresh(); return o;
}

/* ---------- auth ---------- */
onAuthStateChanged(auth, (u) => {
  S.user = u; S.ready = true;
  if (u) { subscribe(u.uid); setTimeout(() => checkUpdate(false), 2500); } else { unsubscribeAll(); S.entries = []; S.orders = []; S.stock = []; S.settings = { shop: '', msg: '' }; closeSheet(); }
  renderRoot();
});
const authErr = (e) => ({ 'auth/invalid-credential': 'e_cred', 'auth/wrong-password': 'e_cred', 'auth/user-not-found': 'e_cred', 'auth/invalid-email': 'e_cred', 'auth/email-already-in-use': 'e_email_used', 'auth/weak-password': 'e_weak', 'auth/network-request-failed': 'e_net' }[e.code]);

function loginHTML() {
  const su = S.authMode === 'signup';
  return `<div class="login"><img src="${LOGO}" alt=""><h1>${t('app')}</h1>
  <div class="fld"><label>${t('email')}</label><input id="em" type="email" autocomplete="username" inputmode="email"></div>
  <div class="fld"><label>${t('password')}</label><input id="pw" type="password" autocomplete="${su ? 'new-password' : 'current-password'}"></div>
  <div class="err" id="aerr"></div>
  <button class="btn full" data-act="${su ? 'signup' : 'login'}">${su ? t('signup') : t('login')}</button>
  <button class="link" data-act="toggleauth">${su ? t('have_acc') : t('no_acc')}</button>
  ${su ? '' : `<button class="link" data-act="reset">${t('forgot')}</button>`}
  <button class="link" data-act="lang">${getLang() === 'bn' ? 'English' : 'বাংলা'}</button><div id="insLogin">${installLinkHTML()}</div></div>`;
}
async function doAuth(mode) {
  const em = $('#em').value.trim(), pw = $('#pw').value, box = $('#aerr');
  box.textContent = '';
  if (!em || !pw) { box.textContent = t('e_fill'); return; }
  try {
    if (mode === 'signup') await createUserWithEmailAndPassword(auth, em, pw); else await signInWithEmailAndPassword(auth, em, pw);
  } catch (e) { const k = authErr(e); box.textContent = k ? t(k) : e.message; }
}

/* ---------- shell ---------- */
function renderRoot() {
  const root = $('#app');
  if (!S.ready) { root.innerHTML = `<div class="splash"><img src="${LOGO}" alt=""></div>`; return; }
  if (!S.user) { root.innerHTML = loginHTML(); return; }
  const tabs = [['home', 'nav_home', 'home'], ['list', 'nav_list', 'list'], ['orders', 'nav_orders', 'bag'], ['stock', 'nav_stock', 'box'], ['report', 'nav_report', 'report'], ['settings', 'nav_settings', 'gear']];
  root.innerHTML = `<header class="top"><img src="${LOGO}" alt=""><h1 id="shopname">${esc(S.settings.shop || t('app'))}</h1><span id="insSlot">${installPillHTML()}</span><span class="pill ${navigator.onLine ? '' : 'off'}" id="net">${navigator.onLine ? t('online') : t('offline')}</span></header>
  <main id="page"></main>
  <button class="fab" data-act="add" aria-label="${t('add')}">${ico('plus')}</button>
  <nav class="nav"><div>${tabs.map(([k, l, i]) => `<button data-act="tab" data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${ico(i)}${t(l)}</button>`).join('')}</div></nav>`;
  renderPage();
}
function renderPage() {
  S.charts.forEach((c) => c.destroy()); S.charts = [];
  const p = $('#page'); if (!p) return;
  document.querySelectorAll('.nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  if (S.tab === 'home') { p.innerHTML = homeHTML(); drawCharts(); }
  else if (S.tab === 'list') { p.innerHTML = listHTML(); renderResults(); }
  else if (S.tab === 'orders') { p.innerHTML = ordersHTML(); renderOrderResults(); }
  else if (S.tab === 'stock') { p.innerHTML = stockHTML(); renderStockBody(); }
  else if (S.tab === 'report') p.innerHTML = reportHTML();
  else p.innerHTML = settingsHTML();
  fabSync();
  window.scrollTo(0, 0);
}
// the round + button adds what the open tab is about
const FAB = { orders: ['addOrder', 'o_new'], stock: ['addStock', 'st_add'] };
function fabSync() { const f = $('.fab'); if (!f) return; const [a, k] = FAB[S.tab] || ['add', 'add']; f.dataset.act = a; f.setAttribute('aria-label', t(k)); }
const LIVE = { list: () => renderResults(), orders: () => renderOrderResults(), stock: () => renderStockBody() };
function refresh() {
  if (!S.user) return;
  if (LIVE[S.tab]) LIVE[S.tab]();
  else if (S.tab === 'home') {
    const a = document.activeElement; if (a && a.closest && a.closest('#page') && /SELECT|INPUT/.test(a.tagName)) return; // don't close an open month list
    const y = window.scrollY; renderPage(); window.scrollTo(0, y);
  }
}

/* ---------- dashboard ---------- */
function homeHTML() {
  const E = S.entries, due = E.filter((e) => e.status === 'due'), m = S.month;
  const mDue = due.filter((e) => e.date.startsWith(m));
  const agg = {};
  due.forEach((e) => { const k = custKey(e); (agg[k] = agg[k] || { name: e.name, amount: 0, oldest: e.date }); agg[k].amount += e.amount; if (e.date < agg[k].oldest) agg[k].oldest = e.date; });
  const top = Object.values(agg).sort((a, b) => b.amount - a.amount).slice(0, 5);
  const given = sum(E.filter((e) => e.date.startsWith(m)));
  const coll = sum(E.filter((e) => e.status === 'paid' && (e.paidDate || e.date).startsWith(m)));
  return `<div class="mrow"><label>${t('month')}</label>${monthPicker('mon', m)}</div>
  <div class="grid">
   <div class="stat red"><small>${t('total_due')}</small><b>${money(sum(due))}</b></div>
   <div class="stat gold"><small>${t('due_cust')}</small><b>${Object.keys(agg).length.toLocaleString(loc())}</b></div>
   <div class="stat blue"><small>${t('given')}</small><b>${money(given)}</b></div>
   <div class="stat"><small>${t('collected')}</small><b>${money(coll)}</b></div></div>
  ${ordersCardHTML()}
  <div class="card"><h3>${t('month_due_n', { n: new Set(mDue.map(custKey)).size.toLocaleString(loc()) })}</h3><b style="font-size:20px;color:var(--red)">${money(sum(mDue))}</b></div>
  <div class="two"><div class="card"><h3>${t('chart_trend')}</h3><div class="chart"><canvas id="c1"></canvas></div></div>
  <div class="card"><h3>${t('chart_ratio')}</h3><div class="chart"><canvas id="c2"></canvas></div></div></div>
  <div class="card"><h3>${t('top_debtors')}</h3>${top.length ? top.map((c) => `<div class="kv" data-act="gotoq" data-q="${esc(c.name)}" style="cursor:pointer"><b>${esc(c.name)}</b><span><b style="color:var(--red)">${money(c.amount)}</b> · ${t('days', { n: daysAgo(c.oldest).toLocaleString(loc()) })}</span></div>`).join('') : `<div class="empty">${t('no_data')}</div>`}</div>`;
}
function drawCharts() {
  const E = S.entries, ms = [5, 4, 3, 2, 1, 0].map((i) => shiftMonth(S.month, -i));
  const c1 = $('#c1'), c2 = $('#c2'); if (!c1 || !c2) return;
  const opt = { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } };
  S.charts.push(new Chart(c1, { type: 'bar', data: { labels: ms.map(monthLabel), datasets: [
    { label: t('due'), data: ms.map((m) => sum(E.filter((e) => e.date.startsWith(m)))), backgroundColor: '#e8574d', borderRadius: 6 },
    { label: t('paid'), data: ms.map((m) => sum(E.filter((e) => e.status === 'paid' && (e.paidDate || e.date).startsWith(m)))), backgroundColor: '#1faa3b', borderRadius: 6 }] }, options: { ...opt, scales: { y: { beginAtZero: true, ticks: { callback: (v) => Number(v).toLocaleString(loc()) } } } } }));
  const d = sum(E.filter((e) => e.status === 'due')), p = sum(E.filter((e) => e.status === 'paid'));
  S.charts.push(new Chart(c2, { type: 'doughnut', data: { labels: [t('due'), t('paid')], datasets: [{ data: d + p ? [d, p] : [0, 0], backgroundColor: ['#e8574d', '#1faa3b'], borderWidth: 0 }] }, options: { ...opt, cutout: '62%' } }));
}

/* ---------- list ---------- */
function listHTML() {
  const vs = [...new Set(S.entries.map((e) => (e.village || '').trim()).filter(Boolean))].sort();
  if (S.village && !vs.includes(S.village)) S.village = '';
  return `<div class="seg"><button data-act="status" data-s="due" class="${S.status === 'due' ? 'on' : ''}">${t('due')}</button><button data-act="status" data-s="paid" class="${S.status === 'paid' ? 'on' : ''}">${t('paid')}</button></div>
  <div class="row" style="margin-bottom:10px"><input id="q" type="search" placeholder="${t('search')}" value="${esc(S.q)}" style="flex:2"><select id="vil" style="flex:1"><option value="">${t('all_villages')}</option>${vs.map((v) => `<option value="${esc(v)}" ${v === S.village ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
  <div id="results"></div>`;
}
function filtered() {
  const q = normName(S.q), qd = digits(S.q);
  return S.entries.filter((e) => e.status === S.status && (!S.village || (e.village || '').trim() === S.village) &&
    (!q || normName(e.name).includes(q) || (qd && digits(e.phone).includes(qd)) || normName(e.village).includes(q) || normName(e.purpose).includes(q)))
    .sort((a, b) => S.status === 'due' ? (a.date < b.date ? -1 : 1) : ((b.paidDate || b.date) < (a.paidDate || a.date) ? -1 : 1));
}
function renderResults() {
  const box = $('#results'); if (!box) return;
  const L = filtered();
  const html = L.map((e) => {
    const n = daysAgo(e.date), cls = n <= 7 ? 'ok' : n <= 30 ? 'mid2' : 'bad';
    const badge = e.status === 'paid' ? `<span class="bd ok">${t('paid_on', { d: fmtDate(e.paidDate || e.date) })}</span>` : `<span class="bd ${cls}">${n === 0 ? t('today_lbl') : t('days', { n: n.toLocaleString(loc()) })}</span>`;
    return `<div class="it" data-act="open" data-id="${esc(e.id)}"><div class="av">${esc(([...e.name.trim()][0] || '?').toUpperCase())}</div><div class="mid"><b>${esc(e.name)}</b><small>${esc([e.village, e.purpose].filter(Boolean).join(' • ') || fmtDate(e.date))}</small></div><div class="rt"><b>${money(e.amount)}</b>${badge}</div></div>`;
  }).join('');
  box.innerHTML = `<div class="bar"><span>${t('items', { n: L.length.toLocaleString(loc()) })}</span><b>${t('total')}: ${money(sum(L))}</b></div>` + (html ? `<div class="res">${html}</div>` : `<div class="empty">${t('no_data')}</div>`);
}

/* ---------- customers + suggestions (no native datalist: it covered the form and blocked typing) ---------- */
function customers() {
  const k = custKey, m = new Map();
  for (const e of S.entries) {
    const key = k(e);
    let c = m.get(key); if (!c) m.set(key, c = { name: e.name, phone: '', village: '', last: '', vDate: '', due: 0 });
    if (e.date >= c.last) { c.last = e.date; c.name = e.name; }
    if (e.village && e.date >= c.vDate) { c.vDate = e.date; c.village = e.village; }
    if (e.phone) c.phone = e.phone;
    if (e.status === 'due') c.due += e.amount;
  }
  for (const o of S.orders) { // people who only ordered something are customers too
    const key = k(o);
    let c = m.get(key); if (!c) m.set(key, c = { name: o.name, phone: '', village: '', last: '', vDate: '', due: 0 });
    if (o.date >= c.last) { c.last = o.date; c.name = o.name; }
    if (o.village && o.date >= c.vDate) { c.vDate = o.date; c.village = o.village; }
    if (o.phone) c.phone = o.phone;
  }
  return [...m.values()];
}
function renderSugName() {
  const box = $('#sug_n'); if (!box) return;
  const q = normName($('#f_name').value), qd = digits($('#f_name').value);
  let list = customers();
  if (S.sugAll) list.sort((a, b) => a.name.localeCompare(b.name, 'bn'));
  else if (q) {
    list = list.filter((c) => normName(c.name).includes(q) || (qd.length >= 3 && digits(c.phone).includes(qd)))
      .sort((a, b) => (normName(b.name).startsWith(q) - normName(a.name).startsWith(q)) || (a.last < b.last ? 1 : -1)).slice(0, 6);
    if (list.length === 1 && normName(list[0].name) === q) list = []; // already typed completely
  } else list = [];
  S.sugList = list;
  box.className = 'sug' + (S.sugAll ? ' all' : '');
  box.innerHTML = list.length ? `<div class="sh0">${t('pick_cust')}</div>` + list.map((c, i) => `<button type="button" data-act="pickCust" data-i="${i}"><b>${esc(c.name)}</b><small>${esc([c.village, c.phone, c.due > 0 ? money(c.due) : ''].filter(Boolean).join(' · '))}</small></button>`).join('') : '';
  const tg = $('#sug_tg'); if (tg) tg.textContent = S.sugAll ? '▴' : '▾';
}
function renderSugVil() {
  const box = $('#sug_v'); if (!box) return;
  const q = normName($('#f_vil').value);
  let list = q ? [...new Set(S.entries.map((e) => (e.village || '').trim()).filter(Boolean))].filter((v) => normName(v).includes(q)).sort().slice(0, 5) : [];
  if (list.length === 1 && normName(list[0]) === q) list = [];
  box.innerHTML = list.map((v) => `<button type="button" data-act="pickVil" data-v="${esc(v)}"><b>${esc(v)}</b></button>`).join('');
}
function amtHint(id, outId, base) {
  const el = $('#' + outId); if (!el) return;
  const a = parseAmount($('#' + id).value);
  el.textContent = Number.isNaN(a) ? '' : (base != null ? `${t('pay_left')}: ${money(Math.max(0, Math.round((base - a) * 100) / 100))}` : money(a));
}

/* ---------- entry sheets ---------- */
// name + phone + village (with customer suggestions): the same block in the dues form and the order form
function custFieldsHTML(r) {
  const hasCust = S.entries.length + S.orders.length > 0;
  return `<div class="fld"><label>${t('name')}</label><div class="inl"><input id="f_name" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="next" value="${esc(r?.name)}">${hasCust ? `<button type="button" class="btn sec" id="sug_tg" data-act="allnames" title="${t('all_names')}" aria-label="${t('all_names')}">▾</button>` : ''}</div></div><div class="sug" id="sug_n"></div>
  <div class="row"><div class="fld"><label>${t('phone_opt')}</label><input id="f_phone" type="tel" inputmode="tel" autocomplete="off" enterkeyhint="next" value="${esc(r?.phone)}"></div>
  <div class="fld"><label>${t('village')}</label><input id="f_vil" autocomplete="off" enterkeyhint="next" value="${esc(r?.village)}"></div></div><div class="sug" id="sug_v"></div>`;
}
function formSheet(e) {
  openSheet(`<h2>${e ? t('edit') : t('add')}</h2>
  ${custFieldsHTML(e)}
  <div class="row"><div class="fld"><label>${t('amount')}</label><input id="f_amt" data-fa type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next" value="${e ? e.amount : ''}"><div class="hint" id="amt_hint"></div></div>
  <div class="fld"><label>${t('date')}</label><input id="f_date" type="date" value="${e?.date || today()}"></div></div>
  <div class="fld"><label>${t('purpose')}</label><input id="f_pur" autocomplete="off" enterkeyhint="done" value="${esc(e?.purpose)}"></div>
  <div class="fld"><label>${t('note')}</label><textarea id="f_note">${esc(e?.note)}</textarea></div>
  <div class="err" id="ferr"></div>
  <div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn" data-save data-act="saveEntry" data-id="${esc(e?.id || '')}">${t('save')}</button></div>`, true);
  if (e) amtHint('f_amt', 'amt_hint');
  else setTimeout(() => $('#f_name')?.focus(), 60);
}
function saveEntry(id) {
  const name = cleanName($('#f_name').value), amount = parseAmount($('#f_amt').value), phone = cleanPhone($('#f_phone').value), ph = digits(phone), err = $('#ferr');
  if (!name) { err.textContent = t('err_name'); $('#f_name').focus(); return; }
  if (ph && (ph.length < 9 || ph.length > 15)) { err.textContent = t('err_phone'); $('#f_phone').focus(); return; }
  if (!(amount > 0)) { err.textContent = t('err_amount'); $('#f_amt').focus(); return; }
  if (amount > 1e9) { err.textContent = t('err_big'); $('#f_amt').focus(); return; }
  const data = { name, phone, village: cleanName($('#f_vil').value), amount, purpose: cleanName($('#f_pur').value), note: $('#f_note').value.trim(), date: $('#f_date').value || today() };
  // Not awaited on purpose: offline writes resolve only after the server acknowledges them.
  if (id) updateDoc(entryDoc(id), data).catch(fail);
  else addDoc(entriesCol(), { ...data, status: 'due', createdAt: Date.now() }).catch(fail);
  closeSheet(); toast(t('saved'));
}
function custDues(e) { const k = custKey(e); return S.entries.filter((x) => x.status === 'due' && custKey(x) === k); }
function fillMsg(e) {
  const L = custDues(e), oldest = L.reduce((a, x) => (x.date < a ? x.date : a), L[0] ? L[0].date : e.date);
  return fillTpl(S.settings.msg || t('defmsg'), { name: e.name, amount: N(e.amount), total: N(sum(L)), days: daysAgo(oldest), shop: S.settings.shop || t('app') });
}

/* contact block shared by dues and orders: message box + WhatsApp / SMS / Call / Copy */
const phoneKV = (r) => (r.phone ? `<div class="kv"><span>${t('phone')}</span><b>${digits(r.phone) ? `<button type="button" class="tl" data-act="call" data-id="${esc(r.id)}">${ico('phone')}${esc(r.phone)}</button>` : esc(r.phone)}</b></div>` : '');
function contactHTML(r, msg) {
  const dis = digits(r.phone) ? '' : 'disabled', id = esc(r.id);
  return `<div class="fld" style="margin-top:12px"><label>${t('message')}</label><textarea id="msg">${esc(msg)}</textarea></div>
  <div class="row" style="margin-bottom:8px"><button class="btn wa" ${dis} data-act="wa" data-id="${id}">${t('whatsapp')}</button><button class="btn" ${dis} data-act="sms" data-id="${id}">${t('sms')}</button><button class="btn gold" ${dis} data-act="call" data-id="${id}">${t('call')}</button><button class="btn sec" data-act="copy">${t('copy')}</button></div>`;
}
function copyText(v, okMsg) {
  const fallback = () => { const ta = document.createElement('textarea'); ta.value = v; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch { /* ignore */ } ta.remove(); };
  (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject(new Error('no clipboard'))).catch(fallback).finally(() => toast(okMsg));
}

function detailSheet(e) {
  const due = e.status === 'due', tot = sum(custDues(e));
  openSheet(`<h2>${esc(e.name)}</h2><div class="big">${money(e.amount)}</div>
  ${phoneKV(e)}${e.village ? `<div class="kv"><span>${t('village')}</span><b>${esc(e.village)}</b></div>` : ''}${e.purpose ? `<div class="kv"><span>${t('purpose')}</span><b>${esc(e.purpose)}</b></div>` : ''}
  <div class="kv"><span>${t('date')}</span><b>${fmtDate(e.date)}${due ? ' · ' + t('days', { n: N(daysAgo(e.date)) }) : ''}</b></div>${e.note ? `<div class="kv"><span>${t('note')}</span><b>${esc(e.note)}</b></div>` : ''}
  ${due && Math.abs(tot - e.amount) > 0.004 ? `<div class="kv"><span>${t('cust_total')}</span><b style="color:var(--red)">${money(tot)}</b></div>` : ''}
  ${due ? contactHTML(e, fillMsg(e)) : '<div style="height:12px"></div>'}
  <div class="row" style="margin-bottom:8px"><button class="btn" data-act="togglePaid" data-id="${esc(e.id)}">${due ? t('mark_paid') : t('undo_paid')}</button>${due ? `<button class="btn gold" data-act="amountSheet" data-kind="due" data-id="${esc(e.id)}">${t('part_pay')}</button>` : ''}</div>
  <div class="row"><button class="btn sec" data-act="editEntry" data-id="${esc(e.id)}">${t('edit')}</button><button class="btn red" data-act="delEntry" data-id="${esc(e.id)}">${t('delete')}</button></div>`);
}

/* ---------- one small "enter an amount" sheet: part-payment of a due, order payment, order price ---------- */
const AMT = {
  due: { title: 'part_pay', label: 'pay_amt', note: 'pay_full_hint' },
  opay: { title: 'o_take_pay', label: 'pay_amt' },
  oprice: { title: 'o_set_price', label: 'o_price' },
  orefund: { title: 'o_do_refund', label: 'o_refund_amt' }
};
// the amount the typed number is compared with (null = nothing to compare)
function amtBase(r, kind) { if (kind === 'due') return r.amount; if (kind === 'opay') return orderDue(r); if (kind === 'orefund') return -orderDue(r); return null; }
function amountSheet(kind, r) {
  const c = AMT[kind]; S.amt = { kind, id: r.id };
  const base = amtBase(r, kind), kv = (l, v, red) => `<div class="kv"><span>${l}</span><b${red ? ' style="color:var(--red)"' : ''}>${v}</b></div>`;
  const head = kind === 'due' ? kv(esc(r.name), money(r.amount))
    : kv(esc(r.name), r.price == null ? t('o_price_unset') : money(r.price)) + (kind === 'opay' && base != null ? kv(t('o_due'), money(Math.max(0, base)), true) : '')
      + (kind === 'oprice' ? kv(t('o_paid'), money(paidSum(r) + r.moved)) : '') + (kind === 'orefund' ? kv(t('o_refund'), money(base), true) : '');
  const init = kind === 'oprice' && r.price != null ? r.price : kind === 'orefund' ? base : '';
  openSheet(`<h2>${t(c.title)}</h2>${head}
  <div class="fld" style="margin-top:12px"><label>${t(c.label)}</label><input id="p_amt" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="${init}"></div>
  <div class="hint" id="p_hint"></div><div class="err" id="perr"></div>
  ${c.note ? `<p style="color:var(--mut);font-size:12px;margin:4px 0 12px">${t(c.note)}</p>` : ''}
  <div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn" data-save data-act="doAmount">${t('pay_ok')}</button></div>`, true);
  amtLive();
  setTimeout(() => $('#p_amt')?.focus(), 60);
}
function amtLive() { // what the typed number would leave behind
  const a = S.amt; if (!a) return;
  const r = a.kind === 'due' ? S.entries.find((x) => x.id === a.id) : S.orders.find((x) => x.id === a.id), el = $('#p_hint');
  const v = parseAmount($('#p_amt').value);
  if (!r || Number.isNaN(v)) { el.textContent = ''; return; }
  if (a.kind === 'oprice') { const d = round2(v - paidSum(r) - r.moved); el.textContent = d >= 0 ? `${t('o_due')}: ${money(d)}` : `${t('o_refund')}: ${money(-d)}`; }
  else if (a.kind === 'orefund') el.textContent = `${t('o_refund')}: ${money(Math.max(0, round2(amtBase(r, 'orefund') - v)))}`;
  else amtHint('p_amt', 'p_hint', amtBase(r, a.kind) ?? undefined);
}
function doAmount() {
  const a = S.amt; if (!a) return;
  const err = $('#perr'), v = parseAmount($('#p_amt').value);
  if (!(v > 0)) { err.textContent = t(a.kind === 'oprice' ? 'err_price' : 'err_amount'); return; }
  if (v > 1e9) { err.textContent = t('err_big'); return; }
  if (a.kind === 'due') {
    const e = S.entries.find((x) => x.id === a.id); if (!e) { closeSheet(); return; }
    if (v > e.amount + 0.004) { err.textContent = t('err_over'); return; }
    if (v >= e.amount - 0.004) updateDoc(entryDoc(e.id), { status: 'paid', paidDate: today() }).catch(fail);
    else {
      // split: the received part becomes a paid entry (same date), the rest stays due
      const b = writeBatch(db);
      b.update(entryDoc(e.id), { amount: round2(e.amount - v) });
      b.set(doc(entriesCol()), { name: e.name, phone: e.phone || '', village: e.village || '', purpose: e.purpose || '', note: e.note || '', amount: v, date: e.date, status: 'paid', paidDate: today(), createdAt: Date.now(), part: true });
      b.commit().catch(fail);
    }
    closeSheet(); toast(t('part_paid_toast')); return;
  }
  const o = S.orders.find((x) => x.id === a.id); if (!o) { closeSheet(); return; }
  if (a.kind === 'opay' || a.kind === 'orefund') {
    const due = orderDue(o), refund = a.kind === 'orefund';
    if (refund ? v > -due + 0.004 : due != null && v > due + 0.004) { err.textContent = t('err_over'); return; }
    patchOrder(o.id, { pays: [...o.pays, { a: refund ? -v : v, d: today(), t: Date.now() }] }); // refund = negative payment
  } else {
    patchOrder(o.id, { price: v }); // may be less than what was paid: the order then shows "to refund"

  }
  toast(t('saved')); S.amt = null; orderSheet(o);
}

/* ---------- customer orders: advance, price decided later, receipts, call / WhatsApp / SMS ---------- */
const itemsText = (o) => o.items.map((i) => `${i.n} ×${N(i.q)}`).join(', ');
const segLabel = (s) => (ORD_OPEN.includes(s) ? `${t('o_' + s)} (${N(S.orders.filter((o) => o.status === s).length)})` : t('o_' + s)); // history tabs need no count
// a negative payment is money given back to the customer
const payAmt = (p) => (p.a < 0 ? `${t('o_refunded')} ${money(-p.a)}` : money(p.a));
const nextNo = () => S.orders.reduce((m, o) => Math.max(m, o.no), 0) + 1;
const OBD = { pending: 'mid2', ready: 'ok', done: 'dn', cancelled: 'bad' };

function ordersCardHTML() {
  if (!S.orders.length) return '';
  const c = (s) => S.orders.filter((o) => o.status === s).length;
  const due = round2(S.orders.filter((o) => ORD_OPEN.includes(o.status)).reduce((x, o) => x + Math.max(0, orderDue(o) || 0), 0));
  const refund = round2(S.orders.reduce((x, o) => x + Math.max(0, -(orderDue(o) || 0)), 0));
  return `<div class="card tap" data-act="tab" data-tab="orders"><h3>${t('o_card')}</h3>
  <div class="kv"><span>${t('o_pending')}</span><b>${N(c('pending'))}</b></div><div class="kv"><span>${t('o_ready')}</span><b>${N(c('ready'))}</b></div><div class="kv"><span>${t('o_all_due')}</span><b>${money(due)}</b></div>${refund > 0 ? `<div class="kv"><span>${t('o_refund_pend')}</span><b style="color:var(--red)">${money(refund)}</b></div>` : ''}</div>`;
}
function ordersHTML() {
  return `<div class="seg">${ORD_ST.map((s) => `<button data-act="ostatus" data-s="${s}" class="${S.ordTab === s ? 'on' : ''}">${segLabel(s)}</button>`).join('')}</div>
  <input id="oq" type="search" placeholder="${t('o_search')}" value="${esc(S.oq)}" autocomplete="off" style="margin-bottom:10px">
  <div id="o_results"></div>`;
}
function filteredOrders() {
  const q = normName(S.oq), qd = digits(S.oq);
  const L = S.orders.filter((o) => o.status === S.ordTab && (!q || normName(o.name).includes(q) || o.items.some((i) => normName(i.n).includes(q)) ||
    (qd && ((qd.length >= 3 && digits(o.phone).includes(qd)) || String(o.no) === qd))));
  return L.sort(!ORD_OPEN.includes(S.ordTab) ? (a, b) => (b.doneDate || b.date).localeCompare(a.doneDate || a.date) || b.no - a.no : (a, b) => a.date.localeCompare(b.date) || a.no - b.no);
}
function orderRow(o) {
  const due = orderDue(o), paid = paidSum(o);
  let amt, bd;
  if (due == null) { amt = paid ? `${t('o_paid')} ${money(paid)}` : '—'; bd = `<span class="bd mid2">${t('o_price_unset')}</span>`; }
  else if (due > 0.004) { amt = money(due); bd = `<span class="bd bad">${t('o_due')}</span>`; }
  else if (due < -0.004) { amt = money(-due); bd = `<span class="bd mid2">${t('o_refund')}</span>`; }
  else if (o.status === 'cancelled') { amt = '—'; bd = `<span class="bd dn">${t('o_cancelled')}</span>`; }
  else { amt = money(o.price); bd = `<span class="bd ok">${o.moved > 0 ? t('o_moved') : t('o_clear')}</span>`; }
  const call = (o.status === 'ready' || due < -0.004) && digits(o.phone) ? `<button type="button" class="ic" data-act="call" data-id="${esc(o.id)}" aria-label="${t('call')}">${ico('phone')}</button>` : '';
  return `<div class="it" data-act="openOrder" data-id="${esc(o.id)}"><div class="av">${esc(([...o.name.trim()][0] || '?').toUpperCase())}</div><div class="mid"><b><span class="no">#${N(o.no)}</span> ${esc(o.name)}</b><small>${esc(itemsText(o))}</small></div>${call}<div class="rt"><b>${amt}</b>${bd}</div></div>`;
}
function renderOrderResults() {
  const box = $('#o_results'); if (!box) return;
  $$('[data-act="ostatus"]').forEach((b) => { b.classList.toggle('on', b.dataset.s === S.ordTab); b.textContent = segLabel(b.dataset.s); });
  const L = filteredOrders(), html = L.map(orderRow).join('');
  const due = round2(L.reduce((x, o) => x + Math.max(0, orderDue(o) || 0), 0)), refund = round2(L.reduce((x, o) => x + Math.max(0, -(orderDue(o) || 0)), 0));
  const sumTxt = ORD_OPEN.includes(S.ordTab) ? `<b>${t('o_due')}: ${money(due)}</b>` : refund > 0 ? `<b style="color:var(--red)">${t('o_refund')}: ${money(refund)}</b>` : '';
  box.innerHTML = `<div class="bar"><span>${t('items', { n: N(L.length) })}</span>${sumTxt}</div>` + (html ? `<div class="res">${html}</div>` : `<div class="empty">${t('o_none')}</div>`);
}

const itemRow = (i = {}, first = false) => `<div class="irow"><input class="oi-n" ${first ? 'data-fa' : ''} placeholder="${t('o_item_ph')}" autocomplete="off" enterkeyhint="next" value="${esc(i.n)}"><input class="oi-q" type="text" inputmode="decimal" autocomplete="off" aria-label="${t('o_qty')}" value="${i.q ?? 1}"><button type="button" class="btn red x" data-act="delItem" aria-label="${t('delete')}">×</button></div>`;
function orderForm(o) {
  openSheet(`<h2>${o ? t('o_edit') : t('o_new')}</h2>${custFieldsHTML(o)}
  <div class="fld"><label>${t('o_items')}</label><div id="o_items">${(o ? o.items : [{}]).map((i, k) => itemRow(i, k === 0)).join('')}</div></div>
  <button type="button" class="btn sec full" data-act="addItem" style="margin-bottom:12px">${t('o_add_item')}</button>
  <div class="row"><div class="fld"><label>${t('o_price')}</label><input id="o_price" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next" value="${o && o.price != null ? o.price : ''}"><div class="hint" id="price_hint"></div></div>
  ${o ? '' : `<div class="fld"><label>${t('o_adv')}</label><input id="o_adv" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next"></div>`}</div>
  <p style="color:var(--mut);font-size:12px;margin:-4px 0 10px">${t('o_price_hint')}</p>
  <div class="fld"><label>${t('date')}</label><input id="f_date" type="date" value="${o?.date || today()}"></div>
  <div class="fld"><label>${t('note')}</label><textarea id="f_note">${esc(o?.note)}</textarea></div>
  <div class="err" id="ferr"></div>
  <div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn" data-save data-act="saveOrder" data-id="${esc(o?.id || '')}">${t('save')}</button></div>`, true);
  if (o) amtHint('o_price', 'price_hint');
  else setTimeout(() => $('#f_name')?.focus(), 60);
}
function saveOrder(id) {
  const err = $('#ferr'), bad = (k, el) => { err.textContent = t(k); if (el) el.focus(); };
  const o = id ? S.orders.find((x) => x.id === id) : null; if (id && !o) { closeSheet(); return; }
  const name = cleanName($('#f_name').value), phone = cleanPhone($('#f_phone').value), ph = digits(phone);
  if (!name) return bad('err_name', $('#f_name'));
  if (ph && (ph.length < 9 || ph.length > 15)) return bad('err_phone', $('#f_phone'));
  const items = [];
  for (const row of $$('#o_items .irow')) {
    const n = cleanName(row.querySelector('.oi-n').value), qEl = row.querySelector('.oi-q'), raw = qEl.value.trim();
    if (!n) continue; // empty rows are ignored
    const q = raw === '' ? 1 : parseAmount(raw);
    if (!(q > 0) || q > 1e6) return bad('err_qty', qEl);
    items.push({ n, q });
  }
  if (!items.length) return bad('err_items', $('#o_items .oi-n'));
  const pRaw = $('#o_price').value.trim(), price = pRaw === '' ? null : parseAmount(pRaw);
  if (price !== null && (!(price > 0) || price > 1e9)) return bad('err_price', $('#o_price'));
  let adv = 0;
  if (!o) {
    const aRaw = $('#o_adv').value.trim(); adv = aRaw === '' ? 0 : parseAmount(aRaw);
    if (Number.isNaN(adv) || adv > 1e9) return bad('err_amount', $('#o_adv'));
  }
  const data = { name, phone, village: cleanName($('#f_vil').value), items, price, note: $('#f_note').value.trim(), date: $('#f_date').value || today() };
  if (o) { patchOrder(o.id, data); closeSheet(); toast(t('saved')); orderSheet(o); return; }
  const ref = doc(ordersCol()), full = { ...data, status: 'pending', no: nextNo(), moved: 0, pays: adv > 0 ? [{ a: adv, d: today(), t: Date.now() }] : [], createdAt: Date.now() };
  setDoc(ref, full).catch(fail);
  const created = normOrder(ref.id, full);
  if (!S.orders.some((x) => x.id === created.id)) S.orders = [...S.orders, created]; // the live snapshot may already have delivered it
  S.ordTab = 'pending'; S.oq = ''; if (S.tab === 'orders') renderPage(); else refresh();
  closeSheet(); toast(t('saved'));
  orderSheet(created); // straight to the receipt / call buttons
}
function orderMsg(o) {
  const due = orderDue(o);
  if (o.status === 'cancelled') {
    const info = due < -0.004 ? t('omsg_cancel_refund', { refund: N(-due) }) : o.pays.some((p) => p.a < 0) ? t('omsg_cancel_refunded') : '';
    return fillTpl(t('omsg_cancel'), { name: o.name, no: N(o.no), items: itemsText(o), info, shop: S.settings.shop || t('app') }).replace(/ {2,}/g, ' ');
  }
  const info = due == null ? t('omsg_info_noprice') : due < -0.004 ? t('omsg_info_refund', { total: N(o.price), refund: N(-due) }) : t('omsg_info_price', { total: N(o.price), due: N(Math.max(0, due)) });
  return fillTpl(t(o.status === 'ready' ? 'omsg_ready' : 'omsg_pend'), { name: o.name, no: N(o.no), items: itemsText(o), paid: N(paidSum(o)), info, shop: S.settings.shop || t('app') });
}
function orderSheet(o0) {
  const o = S.orders.find((x) => x.id === o0.id) || o0, due = orderDue(o), paid = paidSum(o), st = o.status, id = esc(o.id), open = ORD_OPEN.includes(st);
  const dueTxt = due == null ? '—' : due > 0.004 ? `<span style="color:var(--red)">${money(due)}</span>` : due < -0.004 ? `${t('o_refund')}: ${money(-due)}` : t('o_clear');
  const btn = (act, label, cls = '', extra = '') => `<button class="btn ${cls}" data-act="${act}" data-id="${id}" ${extra}>${label}</button>`;
  const main = st === 'pending' ? btn('oready', t('o_mark_ready')) + btn('ohand', t('o_handover'), 'gold') : st === 'ready' ? btn('ohand', t('o_handover')) + btn('opending', t('o_back_pending'), 'sec') : st === 'cancelled' ? btn('oreopen', t('o_reopen'), 'sec', 'data-s="pending"') : btn('oreopen', t('o_reopen'), 'sec');
  openSheet(`<h2>#${N(o.no)} · ${esc(o.name)}</h2><span class="bd ${OBD[st]}">${t('o_' + st)}</span>
  ${phoneKV(o)}${o.village ? `<div class="kv"><span>${t('village')}</span><b>${esc(o.village)}</b></div>` : ''}<div class="kv"><span>${t('date')}</span><b>${fmtDate(o.date)}</b></div>${o.note ? `<div class="kv"><span>${t('note')}</span><b>${esc(o.note)}</b></div>` : ''}
  <div class="sub">${t('o_items_lbl')}</div>${o.items.map((i) => `<div class="kv"><span>${esc(i.n)}</span><b>× ${N(i.q)}</b></div>`).join('')}
  <div class="sub">${t('o_total')}</div>
  <div class="kv"><span>${t('o_total')}</span><b>${o.price == null ? t('o_price_unset') : money(o.price)}</b></div><div class="kv"><span>${t('o_paid')}</span><b>${money(paid)}</b></div>${o.moved > 0 ? `<div class="kv"><span>${t('o_moved')}</span><b>${money(o.moved)}</b></div>` : ''}<div class="kv"><span>${t('o_due')}</span><b>${dueTxt}</b></div>
  ${o.pays.length ? `<div class="sub">${t('o_pays')}</div>${o.pays.map((p, k) => `<div class="kv"><span>${fmtDate(p.d)}</span><b>${payAmt(p)} <button type="button" class="x2" data-act="delPay" data-id="${id}" data-i="${k}" aria-label="${t('delete')}">×</button></b></div>`).join('')}` : ''}
  ${open || st === 'cancelled' ? contactHTML(o, orderMsg(o)) : '<div style="height:12px"></div>'}
  ${open || due < -0.004 ? `<div class="row" style="margin-bottom:8px">${due < -0.004 ? `<button class="btn gold" data-act="amountSheet" data-kind="orefund" data-id="${id}">${t('o_do_refund')}</button>` : due == null || due > 0.004 ? `<button class="btn gold" data-act="amountSheet" data-kind="opay" data-id="${id}">${t('o_take_pay')}</button>` : ''}${open ? `<button class="btn sec" data-act="amountSheet" data-kind="oprice" data-id="${id}">${o.price == null ? t('o_set_price') : t('o_chg_price')}</button>` : ''}</div>` : ''}
  <div class="row" style="margin-bottom:8px">${main}</div>
  ${open ? `<div class="row" style="margin-bottom:8px"><button class="btn red" data-act="ocancel" data-id="${id}">${t('o_cancel')}</button></div>` : ''}
  <div class="row"><button class="btn sec" data-act="orderPdf" data-id="${id}">${t('o_receipt')}</button><button class="btn sec" data-act="editOrder" data-id="${id}">${t('edit')}</button><button class="btn red" data-act="delOrder" data-id="${id}">${t('delete')}</button></div>`);
}
function endOrder(id, status, extra = {}) { patchOrder(id, { status, doneDate: today(), ...extra }); closeSheet(); toast(t(status === 'done' ? 'o_hand_ok' : 'o_cancel_ok')); }
// goods not available: the order is cancelled; the advance is given back now or later (it stays on the "refund" list until then)
function cancelOrder(o) {
  const paid = paidSum(o);
  if (paid <= 0.004) { if (window.confirm(t('o_cancel_q'))) endOrder(o.id, 'cancelled'); return; }
  openSheet(`<h2>${t('o_cancel')}</h2><div class="kv"><span>${esc(o.name)}</span><b>#${N(o.no)}</b></div><div class="kv"><span>${t('o_refund')}</span><b style="color:var(--red)">${money(paid)}</b></div>
  <p style="color:var(--mut);font-size:13px;margin:10px 0 14px">${t('o_cancel_hint')}</p>
  <div class="row"><button class="btn sec" data-act="close">${t('o_back')}</button><button class="btn gold" data-act="cancelKeep" data-id="${esc(o.id)}">${t('o_cancel_later')}</button><button class="btn" data-act="cancelRefund" data-id="${esc(o.id)}">${t('o_cancel_refund')}</button></div>`, true);
}
function handover(o) {
  if (o.price == null) { toast(t('o_need_price')); amountSheet('oprice', o); return; }
  const due = orderDue(o);
  if (due > 0.004) {
    openSheet(`<h2>${t('o_hand_title')}</h2><div class="kv"><span>${esc(o.name)}</span><b>#${N(o.no)}</b></div><div class="kv"><span>${t('o_hand_due')}</span><b style="color:var(--red)">${money(due)}</b></div>
    <div class="row" style="margin-top:14px"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn gold" data-act="toLedger" data-id="${esc(o.id)}">${t('o_to_ledger')}</button><button class="btn" data-act="gotAll" data-id="${esc(o.id)}">${t('o_got_all')}</button></div>`, true);
    return;
  }
  if (due < -0.004) {
    openSheet(`<h2>${t('o_hand_title')}</h2><div class="kv"><span>${esc(o.name)}</span><b>#${N(o.no)}</b></div><div class="kv"><span>${t('o_refund')}</span><b style="color:var(--red)">${money(-due)}</b></div>
    <div class="row" style="margin-top:14px"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn" data-act="refundDone" data-id="${esc(o.id)}">${t('o_refund_hand')}</button></div>`, true);
    return;
  }
  endOrder(o.id, 'done');
}
function orderToLedger(o) {
  const due = orderDue(o), patch = { status: 'done', doneDate: today(), moved: round2(o.moved + due) }, b = writeBatch(db);
  b.update(orderDoc(o.id), patch);
  b.set(doc(entriesCol()), { name: o.name, phone: o.phone, village: o.village, amount: due, purpose: t('o_ledger_purpose', { no: o.no }), note: '', date: today(), status: 'due', createdAt: Date.now() });
  b.commit().catch(fail);
  Object.assign(o, patch); refresh(); closeSheet(); toast(t('o_hand_ok'));
}

/* ---------- receipt (A5 PDF; one page per 6 items, totals on the last page) ---------- */
function receiptPages(o) {
  const due = orderDue(o), pays = o.pays.slice(-3), more = o.pays.length - pays.length;
  const parts = chunk(o.items, 6);
  const info = `<div class="bx2"><div><small>${t('name')}</small><b>${esc(o.name)}</b></div><div><small>${t('phone')}</small><b>${esc(o.phone) || '—'}</b></div><div><small>${t('date')}</small><b>${fmtDate(o.date)}</b></div></div>`;
  return parts.map((c, pi) => {
    const last = pi === parts.length - 1;
    let h = (pi === 0 ? info : '') + `<h2>${t('o_items_lbl')}</h2><table>${cg([10, 70, 20])}<tr><th>${t('sr')}</th><th>${t('st_item')}</th><th class="r">${t('o_qty')}</th></tr>${c.map((i, k) => `<tr><td>${N(pi * 6 + k + 1)}</td><td>${esc(i.n)}</td><td class="r">${N(i.q)}</td></tr>`).join('')}</table>`;
    if (last) {
      h += `<div class="boxes b3"><div class="bx"><small>${t('o_total')}</small><b>${o.price == null ? t('o_price_unset') : money(o.price)}</b></div><div class="bx"><small>${t('o_paid')}</small><b>${money(paidSum(o))}</b></div><div class="bx"><small>${t('o_due')}</small><b>${due == null ? '—' : money(Math.max(0, due))}</b></div></div>`;
      if (pays.length) h += `<h2>${t('o_pays')}</h2><table>${cg([50, 50])}${pays.map((p) => `<tr><td>${fmtDate(p.d)}</td><td class="r">${payAmt(p)}</td></tr>`).join('')}${more > 0 ? `<tr><td colspan="2">${t('o_more_pays', { n: N(more) })}</td></tr>` : ''}</table>`;
      h += `<div class="sig"><span>${t('o_sign1')}</span><span>${t('o_sign2')}</span></div>`;
    }
    return h;
  });
}

/* ---------- shop's own purchase list + merge with customer orders ---------- */
const whoText = (r) => [...r.who.map(([n, q]) => `${n} ×${N(q)}`), r.shop ? `${t('st_shop_lbl')} ×${N(r.shop)}` : ''].filter(Boolean).join(', ');
// "combined" = shop items still to buy + items of orders that are still waiting for the goods
const stockRowsNow = () => mergeItems(S.stMode === 'cust' ? [] : S.stock.filter((s) => !s.done), S.stMode === 'shop' ? [] : S.orders.filter((o) => o.status === 'pending'));
function stockHTML() {
  return `<div class="seg">${['all', 'shop', 'cust'].map((m) => `<button data-act="stmode" data-m="${m}" class="${S.stMode === m ? 'on' : ''}">${t('st_' + m)}</button>`).join('')}</div>
  <p class="note" id="st_h"></p>
  <div class="row" id="st_act" style="margin-bottom:10px"><button class="btn sec" data-act="stPdf">${t('st_pdf')}</button><button class="btn sec" data-act="stCopy">${t('st_copy')}</button><button class="btn wa" data-act="stShare">${t('st_share')}</button></div>
  <div id="st_body"></div>`;
}
function renderStockBody() {
  const box = $('#st_body'); if (!box) return;
  $$('[data-act="stmode"]').forEach((b) => b.classList.toggle('on', b.dataset.m === S.stMode));
  $('#st_h').textContent = t('st_h_' + S.stMode);
  const rows = stockRowsNow(), shop = S.stMode === 'shop';
  $('#st_act').style.display = rows.length ? '' : 'none';
  const qty = round2(rows.reduce((x, r) => x + r.q, 0)), doneN = S.stock.filter((s) => s.done).length;
  const bar = (n) => `<div class="bar"><span>${t('st_kinds', { n: N(n) })}</span><b>${t('st_total_q')}: ${N(qty)}</b></div>`;
  if (shop) {
    const L = [...S.stock].sort((a, b) => Number(a.done) - Number(b.done) || a.name.localeCompare(b.name, 'bn'));
    box.innerHTML = bar(rows.length) + (L.length ? `<div class="res">${L.map((s) => `<div class="it${s.done ? ' done' : ''}" data-act="openStock" data-id="${esc(s.id)}"><button type="button" class="chk${s.done ? ' on' : ''}" data-act="toggleStock" data-id="${esc(s.id)}" aria-label="${t(s.done ? 'st_unbought' : 'st_bought')}">${s.done ? '✓' : ''}</button><div class="mid"><b>${esc(s.name)}</b><small>${esc(s.note)}</small></div><div class="rt"><b>×${N(s.qty)}</b></div></div>`).join('')}</div>` : `<div class="empty">${t('st_none')}</div>`)
      + (doneN ? `<button class="btn sec full" data-act="clearDone" style="margin-top:6px">${t('st_clear_done')} (${N(doneN)})</button>` : '');
    return;
  }
  box.innerHTML = bar(rows.length) + (rows.length ? `<div class="res">${rows.map((r) => `<div class="it" style="cursor:default"><div class="av">${esc(([...r.name][0] || '?').toUpperCase())}</div><div class="mid"><b>${esc(r.name)}</b><small class="wrap">${esc(whoText(r))}</small></div><div class="rt"><b>×${N(r.q)}</b></div></div>`).join('')}</div>` : `<div class="empty">${t('st_none')}</div>`);
}
function stockSheet(s) {
  openSheet(`<h2>${s ? t('st_edit') : t('st_add')}</h2>
  <div class="fld"><label>${t('st_name')}</label><input id="s_name" autocomplete="off" enterkeyhint="next" value="${esc(s?.name)}"></div>
  <div class="fld"><label>${t('st_qty')}</label><input id="s_qty" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="${s ? s.qty : 1}"></div>
  <div class="fld"><label>${t('note')}</label><textarea id="s_note">${esc(s?.note)}</textarea></div>
  <div class="err" id="ferr"></div>
  <div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button>${s ? `<button class="btn red" data-act="delStock" data-id="${esc(s.id)}">${t('delete')}</button>` : `<button class="btn gold" data-act="saveStock" data-more="1">${t('st_save_more')}</button>`}<button class="btn" data-save data-act="saveStock" data-id="${esc(s?.id || '')}">${t('save')}</button></div>`, true);
  setTimeout(() => $('#s_name')?.focus(), 60);
}
function saveStock(id, more) {
  const err = $('#ferr'), name = cleanName($('#s_name').value), raw = $('#s_qty').value.trim(), qty = raw === '' ? 1 : parseAmount(raw);
  if (!name) { err.textContent = t('err_name'); $('#s_name').focus(); return; }
  if (!(qty > 0) || qty > 1e6) { err.textContent = t('err_qty'); $('#s_qty').focus(); return; }
  const data = { name, qty, note: $('#s_note').value.trim() };
  if (id) updateDoc(stockDoc(id), data).catch(fail); else addDoc(stockCol(), { ...data, done: false, createdAt: Date.now() }).catch(fail);
  closeSheet(); toast(t('saved'));
  if (more && !id) stockSheet(null); // keep typing the next item
}
function stockText(rows) { return `${t('st_title')} — ${S.settings.shop || t('app')}\n${fmtDate(today())}\n\n` + rows.map((r, i) => `${N(i + 1)}. ${r.name} — ${N(r.q)}`).join('\n'); }
async function stockPdf() {
  const rows = stockRowsNow(); if (!rows.length) { toast(t('st_none')); return; }
  const total = round2(rows.reduce((x, r) => x + r.q, 0)), parts = chunk(rows, 24);
  const bodies = parts.map((c, pi) => `<h2>${t('st_title')}</h2><table>${cg([7, 40, 15, 38])}<tr><th>${t('sr')}</th><th>${t('st_item')}</th><th class="r">${t('o_qty')}</th><th>${t('st_for')}</th></tr>${c.map((r, i) => `<tr><td>${N(pi * 24 + i + 1)}</td><td>${esc(r.name)}</td><td class="r">${N(r.q)}</td><td>${esc(whoText(r))}</td></tr>`).join('')}</table>${pi === parts.length - 1 ? `<div class="tot">${t('st_kinds', { n: N(rows.length) })} · ${t('st_total_q')}: ${N(total)}</div>` : ''}`);
  await htmlToPdf(pdfShell(bodies, t('st_title'), t('st_' + S.stMode)), `purchase-list-${today()}.pdf`);
}

/* ---------- report ---------- */
function reportHTML() {
  return `<div class="card"><h3>${t('report_title')}</h3>
  <div class="fld"><label>${t('rp_period')}</label><select id="rp"><option value="all" ${S.rpPeriod === 'all' ? 'selected' : ''}>${t('rp_all')}</option><option value="month" ${S.rpPeriod === 'month' ? 'selected' : ''}>${t('rp_month')}</option></select></div>
  <div class="fld" id="rmw" style="display:${S.rpPeriod === 'month' ? 'block' : 'none'}">${monthPicker('rm', S.rpMonth)}</div>
  <p style="color:var(--mut);font-size:13px">${t('rp_hint')}</p><button class="btn full" data-act="pdf">${t('rp_make')}</button></div>`;
}
function buildReport() {
  const E = S.entries, all = S.rpPeriod === 'all', m = S.rpMonth;
  const inM = (d) => all || (d || '').startsWith(m);
  const dueL = E.filter((e) => e.status === 'due' && inM(e.date)).sort((a, b) => (a.date < b.date ? -1 : 1));
  const paidL = E.filter((e) => e.status === 'paid' && inM(e.paidDate || e.date)).sort((a, b) => ((b.paidDate || b.date) < (a.paidDate || a.date) ? -1 : 1));
  const rows = (list, paid, off) => list.map((e, i) => `<tr><td>${N(off + i + 1)}</td><td>${esc(e.name)}</td><td>${esc(e.phone)}</td><td>${esc(e.village)}</td><td>${fmtDate(paid ? (e.paidDate || e.date) : e.date)}</td>${paid ? '' : `<td class="r">${N(daysAgo(e.date))}</td>`}<td class="r">${money(e.amount)}</td></tr>`).join('');
  const listPage = (title, list, off, paid, total) => `<h2>${title}</h2><table>${cg(paid ? [6, 26, 18, 22, 14, 14] : [6, 24, 16, 20, 12, 8, 14])}<tr><th>${t('sr')}</th><th>${t('name')}</th><th>${t('phone')}</th><th>${t('village')}</th><th>${t('since')}</th>${paid ? '' : `<th class="r">${t('days', { n: '' }).trim() || ''}</th>`}<th class="r">${t('amount')}</th></tr>${list.length ? rows(list, paid, off) : `<tr><td colspan="${paid ? 6 : 7}" style="text-align:center;padding:30px">${t('no_data')}</td></tr>`}</table>${total != null ? `<div class="tot">${t('total')}: ${money(total)}</div>` : ''}`;
  const pages = [];
  // page 1: summary
  const months = [...new Set(E.flatMap((e) => [e.date.slice(0, 7), e.status === 'paid' ? (e.paidDate || e.date).slice(0, 7) : null]).filter(Boolean))].sort().reverse().slice(0, 12);
  pages.push(`<h2>${t('summary')}</h2><div class="boxes">
   <div class="bx"><small>${t('total_due')}</small><b>${money(sum(dueL))}</b></div><div class="bx"><small>${t('paid_total')}</small><b>${money(sum(paidL))}</b></div>
   <div class="bx"><small>${t('due_cust')}</small><b>${N(new Set(dueL.map(custKey)).size)}</b></div><div class="bx"><small>${t('entries_n')}</small><b>${N(dueL.length + paidL.length)}</b></div></div>
   <h2>${t('chart_trend').split('(')[0].trim()}</h2><table>${cg([34, 22, 22, 22])}<tr><th>${t('month')}</th><th class="r">${t('due_amt')}</th><th class="r">${t('paid_amt')}</th><th class="r">${t('due_cust')}</th></tr>${months.map((mm) => `<tr><td>${monthLabel(mm)}</td><td class="r">${money(sum(E.filter((e) => e.date.startsWith(mm))))}</td><td class="r">${money(sum(E.filter((e) => e.status === 'paid' && (e.paidDate || e.date).startsWith(mm))))}</td><td class="r">${N(new Set(E.filter((e) => e.status === 'due' && e.date.startsWith(mm)).map(custKey)).size)}</td></tr>`).join('') || `<tr><td colspan="4" style="text-align:center;padding:20px">${t('no_data')}</td></tr>`}</table>`);
  chunk(dueL, 24).forEach((c, i, a) => pages.push(listPage(t('due_list'), c, i * 24, false, i === a.length - 1 ? sum(dueL) : null)));
  chunk(paidL, 24).forEach((c, i, a) => pages.push(listPage(t('paid_list'), c, i * 24, true, i === a.length - 1 ? sum(paidL) : null)));
  // last page: villages + aging
  const vm = {};
  dueL.forEach((e) => { const v = (e.village || '').trim() || t('no_village'); (vm[v] = vm[v] || { c: new Set(), d: 0, p: 0 }).c.add(custKey(e)); vm[v].d += e.amount; });
  paidL.forEach((e) => { const v = (e.village || '').trim() || t('no_village'); (vm[v] = vm[v] || { c: new Set(), d: 0, p: 0 }).p += e.amount; });
  const age = [[0, 7, 'd0_7'], [8, 30, 'd8_30'], [31, 90, 'd31_90'], [91, 1e9, 'd90p']].map(([a, b, k]) => { const L = dueL.filter((e) => { const n = daysAgo(e.date); return n >= a && n <= b; }); return `<tr><td>${t(k)}</td><td class="r">${N(L.length)}</td><td class="r">${money(sum(L))}</td></tr>`; }).join('');
  pages.push(`<h2>${t('village_wise')}</h2><table>${cg([40, 20, 20, 20])}<tr><th>${t('village')}</th><th class="r">${t('customers')}</th><th class="r">${t('due_amt')}</th><th class="r">${t('paid_amt')}</th></tr>${Object.entries(vm).sort((a, b) => b[1].d - a[1].d).slice(0, 18).map(([v, x]) => `<tr><td>${esc(v)}</td><td class="r">${N(x.c.size)}</td><td class="r">${money(x.d)}</td><td class="r">${money(x.p)}</td></tr>`).join('') || `<tr><td colspan="4" style="text-align:center;padding:20px">${t('no_data')}</td></tr>`}</table>
   <h2>${t('aging')}</h2><table>${cg([50, 25, 25])}<tr><th>${t('period')}</th><th class="r">${t('entries_n')}</th><th class="r">${t('due_amt')}</th></tr>${age}</table>`);
  const sub = all ? t('rp_all') : monthLabel(m);
  return pdfShell(pages, t('report_title'), sub);
}
// every PDF page = header + body + footer; shared by the report, the purchase list and receipts
const pdfShell = (bodies, title, sub, pageNo = true) => bodies.map((b, i) => `<div class="hd"><h1>${esc(S.settings.shop || t('app'))}</h1><div>${title}${sub ? ' · ' + sub : ''}<br>${t('generated')}: ${fmtDate(today())}</div></div>${b}<div class="ft"><span>${t('app')}</span><span>${pageNo ? `${t('page')} ${N(i + 1)} / ${N(bodies.length)}` : ''}</span></div>`);
async function htmlToPdf(pages, fileName, a5 = false) {
  toast(t('rp_busy'));
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${a5 ? 559 : 794}px`;
  host.innerHTML = pages.map((p) => `<div class="rp${a5 ? ' a5' : ''}">${p}</div>`).join('');
  document.body.appendChild(host);
  try {
    void host.offsetHeight; // force layout so the fonts start loading
    await Promise.all(['400', '600', '700'].map((w) => document.fonts.load(`${w} 14px "Hind Siliguri"`, 'বাকি খাতা অআকখ ০১২৩ 0123 ABC').catch(() => {})));
    await document.fonts.ready;
    const pdf = new jsPDF({ unit: 'mm', format: a5 ? 'a5' : 'a4', compress: true });
    const els = host.querySelectorAll('.rp');
    for (let i = 0; i < els.length; i++) {
      const c = await html2canvas(els[i], { scale: 2, backgroundColor: '#ffffff' });
      if (i) pdf.addPage();
      pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, a5 ? 148 : 210, a5 ? 210 : 297);
    }
    await saveBlob(pdf.output('blob'), fileName);
    toast(t('rp_done'));
  } finally { host.remove(); }
}

/* ---------- settings, backup, update ---------- */
function settingsHTML() {
  return `<div class="card"><div class="fld"><label>${t('shop')}</label><input id="s_shop" placeholder="${t('shop_ph')}" value="${esc(S.settings.shop)}"></div>
  <div class="fld"><label>${t('default_msg')}</label><textarea id="s_msg">${esc(S.settings.msg || t('defmsg'))}</textarea><small style="color:var(--mut)">${t('msg_hint')}</small></div>
  <button class="btn full" data-act="saveSettings">${t('save_settings')}</button></div>
  <div class="card"><h3>${t('lang')}</h3><div class="seg" style="margin:0"><button data-act="setlang" data-l="bn" class="${getLang() === 'bn' ? 'on' : ''}">বাংলা</button><button data-act="setlang" data-l="en" class="${getLang() === 'en' ? 'on' : ''}">English</button></div></div>
  <div class="card"><h3>${t('backup')} / ${t('restore')}</h3><p style="color:var(--mut);font-size:13px;margin-top:0">${t('backup_hint')}</p><div class="row"><button class="btn sec" data-act="backup">${t('backup')}</button><button class="btn sec" data-act="restorePick">${t('restore')}</button></div><input type="file" id="rf" accept=".json,application/json" hidden></div>
  ${NATIVE ? '' : `<div class="card" id="insSet">${installCardHTML()}</div>`}
  <div class="card"><div class="kv"><span>${t('version')}</span><b id="ver">${NATIVE ? '' : esc(__APP_VERSION__ + ' · ' + t('web_ver'))}</b></div><div class="row" style="margin-top:10px"><button class="btn sec" data-act="checkupdate">${t('update_check')}</button><button class="btn red" data-act="logout">${t('logout')}</button></div><p style="color:var(--mut);font-size:12px">${esc(S.user.email || '')}</p></div>`;
}
async function backup() {
  const data = { app: 'baki-khata', version: 2, exportedAt: new Date().toISOString(), settings: S.settings, entries: S.entries, orders: S.orders, stock: S.stock };
  await saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `baki-khata-backup-${today()}.json`);
}
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const docId = (e) => (/^[A-Za-z0-9_-]{1,100}$/.test(String(e.id ?? '')) ? String(e.id) : '');
const money0 = (v) => { const n = parseAmount(String(v ?? '')); return Number.isNaN(n) ? 0 : n; };
const signed = (v) => { const x = String(v ?? '').trim(), neg = x.startsWith('-'), n = money0(neg ? x.slice(1) : x); return neg ? -n : n; }; // payments may be negative (refund)
function cleanEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const name = cleanName(e.name), amount = parseAmount(String(e.amount ?? ''));
  if (!name || !(amount > 0) || amount > 1e9) return null;
  const paid = e.status === 'paid', date = isDate(e.date) ? e.date : today();
  const o = { name, phone: cleanPhone(e.phone), village: cleanName(e.village), amount, purpose: cleanName(e.purpose), note: String(e.note ?? '').trim(), date, status: paid ? 'paid' : 'due', paidDate: paid ? (isDate(e.paidDate) ? e.paidDate : date) : '', createdAt: Number(e.createdAt) || Date.now() };
  if (e.part === true) o.part = true;
  return { ref: docId(e) ? entryDoc(docId(e)) : doc(entriesCol()), o };
}
function cleanOrder(e) {
  if (!e || typeof e !== 'object') return null;
  const name = cleanName(e.name), date = isDate(e.date) ? e.date : today();
  const items = (Array.isArray(e.items) ? e.items : []).map((i) => ({ n: cleanName(i && i.n), q: parseAmount(String(i && i.q != null ? i.q : 1)) })).filter((i) => i.n && i.q > 0 && i.q <= 1e6).slice(0, 200);
  if (!name || !items.length) return null;
  const price = e.price == null || e.price === '' ? NaN : parseAmount(String(e.price));
  const pays = (Array.isArray(e.pays) ? e.pays : []).map((p) => ({ a: signed(p && p.a), d: isDate(p && p.d) ? p.d : date, t: Number(p && p.t) || 0 })).filter((p) => p.a !== 0);
  const o = { name, phone: cleanPhone(e.phone), village: cleanName(e.village), items, price: price > 0 && price <= 1e9 ? price : null, note: String(e.note ?? '').trim(), date, status: ORD_ST.includes(e.status) ? e.status : 'pending', no: Math.max(0, Math.floor(Number(e.no) || 0)), moved: money0(e.moved), pays, createdAt: Number(e.createdAt) || Date.now() };
  if (isDate(e.doneDate)) o.doneDate = e.doneDate;
  return { ref: docId(e) ? orderDoc(docId(e)) : doc(ordersCol()), o };
}
function cleanStock(e) {
  if (!e || typeof e !== 'object') return null;
  const name = cleanName(e.name), qty = e.qty == null ? 1 : parseAmount(String(e.qty));
  if (!name || !(qty > 0) || qty > 1e6) return null;
  return { ref: docId(e) ? stockDoc(docId(e)) : doc(stockCol()), o: { name, qty, note: String(e.note ?? '').trim(), done: e.done === true, createdAt: Number(e.createdAt) || Date.now() } };
}
async function restore(file) {
  try {
    const j = JSON.parse(await file.text());
    if (j.app !== 'baki-khata') throw new Error('bad');
    const L = (a) => (Array.isArray(a) ? a : []);
    const jobs = [...L(j.entries).map(cleanEntry), ...L(j.orders).map(cleanOrder), ...L(j.stock).map(cleanStock)].filter(Boolean);
    const skipped = L(j.entries).length + L(j.orders).length + L(j.stock).length - jobs.length;
    if (!jobs.length) throw new Error('empty');
    if (!window.confirm(t('restore_confirm', { n: jobs.length }))) return;
    chunk(jobs, 400).forEach((part) => {
      const b = writeBatch(db);
      part.forEach(({ ref, o }) => b.set(ref, o));
      b.commit().catch(fail); // not awaited: resolves only when online
    });
    if (j.settings) setDoc(settingsDoc(), { shop: cleanName(j.settings.shop), msg: String(j.settings.msg || '').trim() }, { merge: true }).catch(fail);
    toast(t('restore_ok', { n: jobs.length }) + (skipped ? ' · ' + t('restore_skipped', { n: skipped }) : ''));
  } catch { toast(t('restore_bad')); }
}
async function checkUpdate(manual) {
  if (!NATIVE) { // web / PWA: the service worker fetches the new build; the banner appears by itself
    if (!manual) return;
    if (!S.reg) { toast(t('web_auto')); return; }
    toast(t('web_checking'));
    S.reg.update().catch(() => {}).finally(() => setTimeout(() => { if (!document.querySelector('#upd > div')) toast(t('up_to_date')); }, 2500));
    return;
  }
  if (!GH_REPO) { if (manual) toast(t('native_only')); return; }
  try {
    const cur = parseInt((await CapApp.getInfo()).build, 10) || 0;
    const r = await fetch(`https://api.github.com/repos/${GH_REPO}/releases/latest`, { headers: { Accept: 'application/vnd.github+json' } });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const latest = parseInt(String(j.tag_name || '').replace(/\D/g, ''), 10) || 0;
    const asset = (j.assets || []).find((a) => a.name.endsWith('.apk'));
    if (asset && latest > cur) {
      openSheet(`<h2>${t('update_avail')}</h2><p>${esc(j.name || j.tag_name)}</p><div class="prog" id="pg" hidden><i id="pgi"></i></div><div class="row" id="upb"><button class="btn sec" data-act="close">${t('later')}</button><button class="btn" data-act="install" data-url="${esc(asset.browser_download_url)}">${t('install')}</button></div>`);
    } else if (manual) toast(t('up_to_date'));
  } catch (e) { if (manual) toast(t('update_fail') + ': ' + e.message); }
}
async function installUpdate(url) {
  $('#pg').hidden = false; $('#upb').style.display = 'none';
  try {
    const h = await Filesystem.addListener('progress', (p) => { if (p.contentLength > 0) $('#pgi').style.width = Math.round((p.bytes / p.contentLength) * 100) + '%'; });
    const { path } = await Filesystem.downloadFile({ url, path: 'baki-khata-update.apk', directory: Directory.Cache, progress: true });
    await h.remove();
    await FileOpener.open({ filePath: path, contentType: 'application/vnd.android.package-archive' });
    closeSheet();
  } catch (e) { toast(t('update_fail') + ': ' + (e.message || e)); $('#upb').style.display = ''; $('#pg').hidden = true; }
}

/* ---------- PWA: install button + offline cache + update banner ---------- */
const standalone = () => (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
const installPillHTML = () => (!NATIVE && S.ins && !standalone() ? `<button class="pill ins" data-act="install_pwa">⬇ ${t('install_short')}</button>` : '');
const installLinkHTML = () => (!NATIVE && S.ins && !standalone() ? `<button class="link" data-act="install_pwa">⬇ ${t('install_app')}</button>` : '');
const installCardHTML = () => `<h3>${t('install_app')}</h3>` + (standalone() ? `<p style="margin:0;color:var(--g1);font-weight:600">${t('installed_app')}</p>`
  : S.ins ? `<button class="btn full" data-act="install_pwa">⬇ ${t('install_app')}</button>` : `<p style="margin:0;color:var(--mut);font-size:13px">${t('install_hint')}</p>`);
function refreshInstallUI() {
  const a = $('#insSlot'), b = $('#insLogin'), c = $('#insSet');
  if (a) a.innerHTML = installPillHTML(); if (b) b.innerHTML = installLinkHTML(); if (c) c.innerHTML = installCardHTML();
}
async function doInstall() {
  const ev = S.ins; if (!ev) return;
  try { ev.prompt(); await ev.userChoice; } catch { /* ignore */ }
  S.ins = null; refreshInstallUI();
}
window.addEventListener('beforeinstallprompt', (ev) => { ev.preventDefault(); S.ins = ev; refreshInstallUI(); });
window.addEventListener('appinstalled', () => { S.ins = null; refreshInstallUI(); toast(t('installed_app')); });

function showUpd() { $('#upd').innerHTML = `<div><span>${t('new_ver')}</span><button class="btn" data-act="reloadApp">${t('reload')}</button></div>`; }
if (!NATIVE && 'serviceWorker' in navigator && import.meta.env.PROD) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) showUpd(); });
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').then((r) => { S.reg = r; }).catch(() => {}); });
  let lastUp = Date.now();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.reg && Date.now() - lastUp > 30 * 60 * 1000) { lastUp = Date.now(); S.reg.update().catch(() => {}); } });
}

/* ---------- events ---------- */
let downOnOv = false; // a drag that starts inside a field and ends on the dark area must not close the sheet
document.addEventListener('pointerdown', (ev) => { downOnOv = !!(ev.target.classList && ev.target.classList.contains('ov')); }, true);
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act, id = el.dataset.id, ent = id ? S.entries.find((x) => x.id === id) : null, ord = id ? S.orders.find((x) => x.id === id) : null, stk = id ? S.stock.find((x) => x.id === id) : null, rec = ent || ord;
  if (act === 'close' && el.classList.contains('ov') && (ev.target !== el || !downOnOv)) return;
  switch (act) {
    case 'close': closeSheet(); break;
    case 'login': case 'signup': doAuth(act); break;
    case 'toggleauth': S.authMode = S.authMode === 'login' ? 'signup' : 'login'; renderRoot(); break;
    case 'reset': { const em = $('#em').value.trim(); if (!em) { $('#aerr').textContent = t('e_fill'); break; } sendPasswordResetEmail(auth, em).then(() => toast(t('reset_sent'))).catch((e) => { $('#aerr').textContent = t(authErr(e) || 'e_cred'); }); break; }
    case 'lang': setLang(getLang() === 'bn' ? 'en' : 'bn'); renderRoot(); break;
    case 'setlang': setLang(el.dataset.l); renderRoot(); break;
    case 'tab': S.tab = el.dataset.tab; renderPage(); break;
    case 'status': S.status = el.dataset.s; renderPage(); break;
    case 'gotoq': S.q = el.dataset.q; S.status = 'due'; S.village = ''; S.tab = 'list'; renderPage(); break;
    case 'add': formSheet(null); break;
    case 'open': if (ent) detailSheet(ent); break;
    case 'editEntry': if (ent) formSheet(ent); break;
    case 'saveEntry': saveEntry(id); break;
    case 'allnames': S.sugAll = !S.sugAll; renderSugName(); break;
    case 'pickCust': { const c = S.sugList[Number(el.dataset.i)]; if (c) { $('#f_name').value = c.name; $('#f_phone').value = c.phone || ''; $('#f_vil').value = c.village || ''; S.sugAll = false; renderSugName(); renderSugVil(); ($('[data-fa]') || $('#f_phone')).focus(); } break; }
    case 'pickVil': $('#f_vil').value = el.dataset.v; renderSugVil(); ($('[data-fa]') || $('#f_phone')).focus(); break;
    case 'amountSheet': { const r = el.dataset.kind === 'due' ? ent : ord; if (r) amountSheet(el.dataset.kind, r); break; }
    case 'doAmount': doAmount(); break;
    // ----- orders
    case 'addOrder': orderForm(null); break;
    case 'ostatus': S.ordTab = el.dataset.s; renderOrderResults(); break;
    case 'openOrder': if (ord) orderSheet(ord); break;
    case 'editOrder': if (ord) orderForm(ord); break;
    case 'saveOrder': saveOrder(id); break;
    case 'addItem': { const box = $('#o_items'); box.insertAdjacentHTML('beforeend', itemRow()); box.lastElementChild.querySelector('.oi-n').focus(); break; }
    case 'delItem': { const rows = $$('#o_items .irow'); if (rows.length > 1) el.closest('.irow').remove(); else rows[0].querySelectorAll('input').forEach((i, k) => { i.value = k ? '1' : ''; }); break; }
    case 'oready': if (ord) { patchOrder(id, { status: 'ready' }); toast(t('saved')); orderSheet(ord); } break;
    case 'opending': if (ord) { patchOrder(id, { status: 'pending' }); toast(t('saved')); orderSheet(ord); } break;
    case 'oreopen': if (ord) { patchOrder(id, { status: el.dataset.s || 'ready', doneDate: '' }); toast(t('saved')); orderSheet(ord); } break;
    case 'ocancel': if (ord) cancelOrder(ord); break;
    case 'cancelKeep': if (ord && ORD_OPEN.includes(ord.status)) endOrder(id, 'cancelled'); break;
    case 'cancelRefund': if (ord && ORD_OPEN.includes(ord.status)) endOrder(id, 'cancelled', { pays: [...ord.pays, { a: -paidSum(ord), d: today(), t: Date.now() }] }); break;
    case 'ohand': if (ord) handover(ord); break;
    case 'gotAll': if (ord && orderDue(ord) > 0) endOrder(id, 'done', { pays: [...ord.pays, { a: orderDue(ord), d: today(), t: Date.now() }] }); break;
    case 'refundDone': if (ord && orderDue(ord) < -0.004) endOrder(id, 'done', { pays: [...ord.pays, { a: orderDue(ord), d: today(), t: Date.now() }] }); break;
    case 'toLedger': if (ord && orderDue(ord) > 0) orderToLedger(ord); break;
    case 'delPay': if (ord && window.confirm(t('o_del_pay'))) { patchOrder(id, { pays: ord.pays.filter((_, k) => k !== Number(el.dataset.i)) }); orderSheet(ord); } break;
    case 'delOrder': if (ord && window.confirm(t('o_confirm_del'))) { deleteDoc(orderDoc(id)).catch(fail); S.orders = S.orders.filter((x) => x.id !== id); refresh(); closeSheet(); toast(t('deleted')); } break;
    case 'orderPdf': if (ord) htmlToPdf(pdfShell(receiptPages(ord), t('o_receipt_t') + (ord.status === 'cancelled' ? ` — ${t('o_cancelled')}` : ''), '#' + N(ord.no), false), `receipt-${ord.no}-${today()}.pdf`, true).catch(fail); break;
    // ----- purchase list
    case 'addStock': stockSheet(null); break;
    case 'stmode': S.stMode = el.dataset.m; renderStockBody(); break;
    case 'openStock': if (stk) stockSheet(stk); break;
    case 'toggleStock': if (stk) updateDoc(stockDoc(id), { done: !stk.done }).catch(fail); break;
    case 'saveStock': saveStock(id, el.dataset.more === '1'); break;
    case 'delStock': if (stk && window.confirm(t('st_confirm_del'))) { deleteDoc(stockDoc(id)).catch(fail); closeSheet(); toast(t('deleted')); } break;
    case 'clearDone': { const L = S.stock.filter((x) => x.done); if (L.length && window.confirm(t('st_clear_q', { n: N(L.length) }))) { const b = writeBatch(db); L.forEach((x) => b.delete(stockDoc(x.id))); b.commit().catch(fail); toast(t('deleted')); } break; }
    case 'stPdf': stockPdf().catch(fail); break;
    case 'stCopy': { const r = stockRowsNow(); if (r.length) copyText(stockText(r), t('st_copied')); break; }
    case 'stShare': { const r = stockRowsNow(); if (r.length) go(`https://wa.me/?text=${encodeURIComponent(stockText(r))}`); break; }
    case 'install_pwa': doInstall(); break;
    case 'reloadApp': window.location.reload(); break;
    case 'delEntry': if (ent && window.confirm(t('confirm_del'))) { deleteDoc(entryDoc(id)).catch(fail); closeSheet(); toast(t('deleted')); } break;
    case 'togglePaid': if (ent) { updateDoc(entryDoc(id), ent.status === 'due' ? { status: 'paid', paidDate: today() } : { status: 'due', paidDate: '' }).catch(fail); closeSheet(); toast(t('saved')); } break;
    case 'wa': if (rec) go(`https://wa.me/${intl(rec.phone)}?text=${encodeURIComponent($('#msg').value)}`); break;
    case 'sms': if (rec) go(`sms:${digits(rec.phone)}?body=${encodeURIComponent($('#msg').value)}`); break;
    case 'call': if (rec) go(`tel:${digits(rec.phone)}`); break;
    case 'copy': copyText($('#msg').value, t('copied')); break;
    case 'pdf': htmlToPdf(buildReport(), `baki-khata-report-${today()}.pdf`).catch(fail); break;
    case 'saveSettings': { const m = $('#s_msg').value.trim(); setDoc(settingsDoc(), { shop: cleanName($('#s_shop').value), msg: m === t('defmsg') ? '' : m }, { merge: true }).catch(fail); toast(t('saved')); break; }
    case 'backup': backup().catch(fail); break;
    case 'restorePick': $('#rf').click(); break;
    case 'checkupdate': checkUpdate(true); break;
    case 'install': installUpdate(el.dataset.url); break;
    case 'logout': signOut(auth); break;
    default: break;
  }
});
document.addEventListener('input', (ev) => {
  const el = ev.target, id = el.id;
  if (id === 'q') { S.q = el.value; renderResults(); return; }
  if (id === 'oq') { S.oq = el.value; renderOrderResults(); return; }
  if (ev.isComposing) return; // don't touch text while a Bangla keyboard is still composing
  if (id === 'f_amt') { fixDigits(el); amtHint('f_amt', 'amt_hint'); }
  else if (id === 'p_amt') { fixDigits(el); amtLive(); }
  else if (id === 'o_price') { fixDigits(el); amtHint('o_price', 'price_hint'); }
  else if (id === 'o_adv' || id === 's_qty' || el.classList.contains('oi-q')) fixDigits(el);
  else if (id === 'f_phone') fixDigits(el);
  else if (id === 'f_name') {
    S.sugAll = false; renderSugName();
    // exactly one customer with this name -> fill empty phone/village automatically
    const n = normName(el.value), m = customers().filter((c) => normName(c.name) === n);
    if (m.length === 1) { if (!$('#f_phone').value) $('#f_phone').value = m[0].phone || ''; if (!$('#f_vil').value) $('#f_vil').value = m[0].village || ''; }
  } else if (id === 'f_vil') renderSugVil();
});
document.addEventListener('change', (ev) => {
  const id = ev.target.id;
  if (id === 'vil') { S.village = ev.target.value; renderResults(); }
  else if (ev.target.closest && ev.target.closest('[data-mp]')) { const mp = ev.target.closest('[data-mp]'), v = mpValue(mp); if (mp.id === 'mon') { S.month = v; renderPage(); } else if (mp.id === 'rm') S.rpMonth = v; }
  else if (id === 'rp') { S.rpPeriod = ev.target.value; $('#rmw').style.display = S.rpPeriod === 'month' ? 'block' : 'none'; }
  else if (id === 'rf') { const f = ev.target.files[0]; if (f) restore(f); ev.target.value = ''; }
});
document.addEventListener('keydown', (ev) => {
  const el = ev.target, id = el.id;
  if (ev.key === 'Escape' && S.sheetOpen) { closeSheet(); return; }
  if (ev.key !== 'Enter' || ev.isComposing) return;
  if (id === 'pw') doAuth(S.authMode);
  else if (id === 'em') { ev.preventDefault(); $('#pw')?.focus(); }
  else if (el.tagName === 'INPUT' && el.closest('#sheet')) { // Enter = next field; on the last field = save
    ev.preventDefault();
    const f = [...el.closest('.sh').querySelectorAll('input:not([type=hidden]):not([disabled])')], i = f.indexOf(el);
    if (i >= 0 && i < f.length - 1) f[i + 1].focus(); else $('#sheet [data-save]')?.click();
  }
});
// phones: when the keyboard opens, bring the field being typed into view
document.addEventListener('focusin', (ev) => {
  const el = ev.target;
  if (!(el.closest && el.closest('.sh') && /INPUT|TEXTAREA|SELECT/.test(el.tagName))) return;
  if (NATIVE || (window.matchMedia && window.matchMedia('(pointer:coarse)').matches)) setTimeout(() => { try { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch { /* ignore */ } }, 320);
});
const netUpdate = () => { const n = $('#net'); if (n) { n.textContent = navigator.onLine ? t('online') : t('offline'); n.classList.toggle('off', !navigator.onLine); } };
window.addEventListener('online', netUpdate); window.addEventListener('offline', netUpdate);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
if (NATIVE) {
  CapApp.addListener('backButton', () => { if (S.sheetOpen) closeSheet(); else if (S.user && S.tab !== 'home') { S.tab = 'home'; renderPage(); } else CapApp.exitApp(); });
  CapApp.getInfo().then((i) => { const v = $('#ver'); if (v) v.textContent = `${i.version} (${i.build})`; }).catch(() => {});
}
setLang(getLang());
renderRoot();
