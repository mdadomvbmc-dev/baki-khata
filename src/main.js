import './style.css';
import '@fontsource/hind-siliguri/400.css';
import '@fontsource/hind-siliguri/600.css';
import '@fontsource/hind-siliguri/700.css';
import { Capacitor } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { FileOpener } from '@capacitor-community/file-opener';
import { Printer } from '@capgo/capacitor-printer';
import { onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, sendPasswordResetEmail } from 'firebase/auth';
import { collection, doc, addDoc, updateDoc, deleteDoc, setDoc, onSnapshot, writeBatch } from 'firebase/firestore';
import { Chart, registerables } from 'chart.js';
import { auth, db } from './firebase.js';
import { t, getLang, setLang } from './i18n.js';
import { bnToEn, digits, parseAmount, normName, cleanName, cleanPhone, intl, makeKeyer, isDate, isId, isTime, round2, chunk, clip } from './util.js';
import { initOrders } from './orders.js';
import { initReminders } from './remind.js';

Chart.register(...registerables);
Chart.defaults.font.family = "'Hind Siliguri', system-ui, sans-serif";

const LOGO = import.meta.env.BASE_URL + 'logo.png';
const GH_REPO = import.meta.env.VITE_GH_REPO || '';
const NATIVE = Capacitor.isNativePlatform();
const PIN_KEY = 'bk_pin';
const $ = (s) => document.querySelector(s);
const p2 = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* ---------- settings (synced to Firestore, cached locally so the theme is instant) ---------- */
const DEF = { shop: '', shopPhone: '', shopAddr: '', msg: '', orderMsg: '', remOn: 'on', remTime: '09:00', remPromise: 'on', cc: '880', cur: '৳', digits: 'bn', sort: 'old', warn: 7, danger: 30, theme: 'green', mode: 'auto', fs: 'm', repNote: '' };
const PAL = { green: ['#0a5c2e', '#1faa3b', '#e8f5ec', '#17301f'], blue: ['#0b4f8a', '#2a8be0', '#e6f1fb', '#162a3d'], purple: ['#5b2a86', '#9a5fd0', '#f1e9f9', '#2a1d3a'], orange: ['#b34700', '#f08a24', '#fdf0e3', '#3a2514'], teal: ['#0b5c5c', '#1fb0a6', '#e3f5f3', '#143331'], red: ['#8a1f1f', '#d94a4a', '#fbeaea', '#3a1d1d'] };
const readCache = () => { try { return JSON.parse(localStorage.getItem('bk_settings')) || {}; } catch { return {}; } };
const S = { user: null, ready: false, entries: [], orders: [], stock: [], settings: { ...DEF, ...readCache() }, tab: 'home', status: 'due', group: false, q: '', village: '', month: today().slice(0, 7), authMode: 'login', unsubs: [], charts: [], sheetOpen: false, locked: false, hiddenAt: 0, rpPeriod: 'all', rpMonth: today().slice(0, 7), ins: null, reg: null, sugAll: false, sugList: [], payId: '', oseg: 'orders', ordTab: 'pending', stMode: 'all', oq: '', rems: [], remTab: 'open' };

function applyTheme() {
  const s = S.settings, p = PAL[s.theme] || PAL.green;
  const dark = s.mode === 'dark' || (s.mode === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  const r = document.documentElement;
  r.dataset.theme = dark ? 'dark' : 'light';
  r.style.setProperty('--g1', p[0]); r.style.setProperty('--g2', p[1]); r.style.setProperty('--g3', dark ? p[3] : p[2]); r.style.setProperty('--ac', dark ? p[1] : p[0]);
  r.style.fontSize = { s: '14.5px', m: '16px', l: '18px' }[s.fs] || '16px';
  const mt = document.querySelector('meta[name=theme-color]'); if (mt) mt.content = p[0];
}
const shopCls = (s) => { const n = [...s].length; return n > 44 ? 'n4' : n > 28 ? 'n3' : n > 16 ? 'n2' : ''; };
const syncShop = () => { const h = $('#shopname'), s = S.settings.shop || t('app'); if (h) { h.textContent = s; h.className = shopCls(s); } };
const cacheSettings = () => { try { localStorage.setItem('bk_settings', JSON.stringify(S.settings)); } catch { /* ignore */ } };
function setSetting(k, v, rerenderAll) {
  S.settings[k] = v; cacheSettings(); applyTheme();
  if (S.user) setDoc(settingsDoc(), { [k]: v }, { merge: true }).catch(fail);
  syncShop();
  if (k.startsWith('rem')) R.sync();
  toast(t('saved'));
  if (rerenderAll) { const y = window.scrollY; renderRoot(); window.scrollTo(0, y); }
}

/* ---------- formatting & small helpers ---------- */
const nloc = () => { const b = getLang() === 'bn' ? 'bn-BD' : 'en-US'; return S.settings.digits === 'en' && b === 'bn-BD' ? 'bn-BD-u-nu-latn' : b; };
const num = (n) => Number(n || 0).toLocaleString(nloc(), { maximumFractionDigits: 2 });
const money = (n) => (S.settings.cur || '৳') + num(n);
const sumBy = (a, f) => a.reduce((x, e) => x + f(e), 0);
// Same phone = same customer; a no-phone record joins its customer only when that name has exactly one phone.
let _ka = null, _kb = null, _kf = null;
const custKey = (e) => { if (_ka !== S.entries || _kb !== S.orders) { _ka = S.entries; _kb = S.orders; _kf = makeKeyer([...S.entries, ...S.orders]); } return _kf(e); };
const daysAgo = (d) => { const t0 = new Date(); t0.setHours(0, 0, 0, 0); return Math.max(0, Math.floor((t0 - new Date(d + 'T00:00:00')) / 864e5)); };
const fmtDate = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString(nloc(), { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const monthLabel = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString(nloc(), { month: 'short', year: '2-digit' }); };
const shiftMonth = (m, k) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}`; };
const ICONS = { print: '<path d="M7 8V3h10v5M7 17H4v-7h16v7h-3M7 14h10v7H7z"/>', image: '<path d="M4 4h16v16H4zM4 17l5-5 4 4 3-3 4 4M9 9h.01"/>',
  home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>', list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  orders: '<path d="M9 3h6a1 1 0 0 1 1 1v1h2a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h2V4a1 1 0 0 1 1-1z"/><path d="M9 12h6M9 16h4"/>',
  report: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h8"/>', settings: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  phone: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8.1 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z"/>'
};
const ico = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[n]}</svg>`;

/* ---------- toast, sheet, month picker, files, links ---------- */
let toastTimer;
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 2600); }
// modal sheets (forms) are not closed by tapping the dark area, so typed text is never lost by accident
function openSheet(html, modal) { S.sheetOpen = true; $('#sheet').innerHTML = `<div class="ov"${modal ? '' : ' data-act="close"'}><div class="sh" role="dialog" aria-modal="true">${html}</div></div>`; }
function closeSheet() { S.sheetOpen = false; S.sugAll = false; S.sugList = []; S.payId = ''; $('#sheet').innerHTML = ''; }
const fixDigits = (el) => { const v = bnToEn(el.value); if (v !== el.value) el.value = v; };
function monthPicker(id, val) {
  const [y, m] = val.split('-').map(Number), cy = new Date().getFullYear();
  const ys = [...S.entries, ...S.orders].map((e) => parseInt(String(e.date).slice(0, 4), 10)).filter(Boolean);
  const lo = ys.reduce((a, b) => Math.min(a, b), Math.min(cy - 3, y)), hi = Math.max(cy + 1, y);
  const mo = Array.from({ length: 12 }, (_, i) => `<option value="${i + 1}" ${i + 1 === m ? 'selected' : ''}>${new Date(2000, i, 1).toLocaleDateString(nloc(), { month: 'long' })}</option>`).join('');
  let yo = ''; for (let k = hi; k >= lo; k--) yo += `<option value="${k}" ${k === y ? 'selected' : ''}>${k.toLocaleString(nloc(), { useGrouping: false })}</option>`;
  return `<span class="mp" id="${id}" data-mp><select data-mpm aria-label="${t('month')}">${mo}</select><select data-mpy aria-label="${t('year')}">${yo}</select></span>`;
}
const mpValue = (el) => `${el.querySelector('[data-mpy]').value}-${p2(el.querySelector('[data-mpm]').value)}`;
function go(url) { if (/^https?:/.test(url) && !NATIVE) window.open(url, '_blank'); else window.location.href = url; }
// write a blob into the app cache and return its file:// address (Android)
async function cacheFile(blob, name) {
  const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
  await Filesystem.writeFile({ path: name, data, directory: Directory.Cache });
  return (await Filesystem.getUri({ path: name, directory: Directory.Cache })).uri;
}
// several files at once: downloads in a browser, one share sheet on the phone
async function saveFiles(list) {
  if (!NATIVE) {
    for (const { blob, name } of list) {
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      if (list.length > 1) await new Promise((r) => setTimeout(r, 400));
    }
    return;
  }
  const files = [];
  for (const { blob, name } of list) files.push(await cacheFile(blob, name));
  await Share.share({ title: list[0].name, files, dialogTitle: list[0].name });
}
const saveBlob = (blob, name) => saveFiles([{ blob, name }]);
// phone: Android's print screen; browser: the page images are printed
async function printPdf(makeBlob, images, name) {
  if (NATIVE) { await Printer.printFile({ name, path: await cacheFile(await makeBlob(), name), mimeType: 'application/pdf' }); return; }
  let box = $('#printroot');
  if (!box) { box = document.createElement('div'); box.id = 'printroot'; document.body.appendChild(box); }
  box.innerHTML = '';
  await Promise.all(images.map((src) => { const i = new Image(); i.src = src; box.appendChild(i); return i.decode().catch(() => {}); }));
  document.body.classList.add('printing');
  window.addEventListener('afterprint', () => { document.body.classList.remove('printing'); box.innerHTML = ''; }, { once: true });
  window.print();
}
async function copyText(v, msg) {
  try { if (!navigator.clipboard) throw new Error('no clipboard'); await navigator.clipboard.writeText(v); } catch {
    const ta = document.createElement('textarea'); ta.value = v; ta.style.cssText = 'position:fixed;left:-9999px'; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); } catch { /* ignore */ } ta.remove();
  }
  toast(msg);
}
async function shareText(text) {
  try { if (NATIVE) await Share.share({ text, dialogTitle: t('app') }); else if (navigator.share) await navigator.share({ text }); else go('https://wa.me/?text=' + encodeURIComponent(text)); } catch { /* cancelled */ }
}
// pages (HTML strings) -> rendered off-screen -> one PDF; used by reports, receipts and the stock list
async function pagesToPdf(pages, { cls, format, mm, width, name }) {
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const host = document.createElement('div');
  host.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px`;
  host.innerHTML = pages.map((p) => `<div class="${cls}">${p}</div>`).join('');
  document.body.appendChild(host);
  try {
    void host.offsetHeight; // force layout so the fonts start loading
    if (document.fonts && document.fonts.load) await Promise.all(['400', '600', '700'].map((w) => document.fonts.load(`${w} 14px "Hind Siliguri"`, 'বাকি খাতা অআকখ ০১২৩ 0123 ABC').catch(() => {})));
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    const pdf = new jsPDF({ unit: 'mm', format, compress: true }), els = [...host.children];
    for (let i = 0; i < els.length; i++) {
      const c = await html2canvas(els[i], { scale: 2, backgroundColor: '#ffffff', windowWidth: width });
      if (i) pdf.addPage();
      pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, mm[0], mm[1]);
    }
    await saveBlob(pdf.output('blob'), name);
  } finally { host.remove(); }
}

// one header for every PDF page: a long shop name shrinks (and wraps) instead of being cut or pushing other text
function shopHead(title, sub) {
  const shop = S.settings.shop || t('app'), info = [S.settings.shopPhone, S.settings.shopAddr].filter(Boolean).join(' • '), n = [...shop].length;
  return `<div class="hd"><div class="sn"><h1 class="${n > 80 ? 'f4' : n > 48 ? 'f3' : n > 30 ? 'f2' : ''}">${esc(shop)}</h1>${info ? `<span>${esc(clip(info, 90))}</span>` : ''}</div><div class="hr">${title}<br>${sub}</div></div>`;
}
const pageFoot = (i, n) => `<div class="ft"><span>${esc(clip(S.settings.repNote || t('app'), 70))}</span><span>${t('page')} ${num(i + 1)} / ${num(n)}</span></div>`;

/* ---------- data layer ---------- */
const entriesCol = () => collection(db, 'users', S.user.uid, 'entries');
const entryDoc = (id) => doc(db, 'users', S.user.uid, 'entries', id);
const settingsDoc = () => doc(db, 'users', S.user.uid, 'meta', 'settings');
const fail = (e) => toast(e && e.message ? e.message : String(e));

// An entry = one credit. Payments (partial or full) live in `payments: [{a, d}]`; status is derived from them.
function norm(id, v) {
  const amount = round2(Number(v.amount) || 0), date = isDate(v.date) ? v.date : today();
  let pays = Array.isArray(v.payments) ? v.payments.map((p) => ({ a: round2(Number(p.a) || 0), d: isDate(p.d) ? p.d : date })).filter((p) => p.a > 0) : [];
  if (!pays.length && v.status === 'paid') pays = [{ a: amount, d: isDate(v.paidDate) ? v.paidDate : date }]; // entries saved by older versions
  const paid = round2(sumBy(pays, (p) => p.a)), rem = Math.max(0, round2(amount - paid));
  return { ...v, id, name: v.name || '', amount, date, payments: pays, paid, rem, status: rem <= 0 ? 'paid' : 'due', paidDate: pays.length ? pays[pays.length - 1].d : '', promise: isDate(v.promise) ? v.promise : '' };
}
function subscribe(uid) {
  unsubscribeAll();
  const sub = (name, fn) => S.unsubs.push(onSnapshot(collection(db, 'users', uid, name), (snap) => { fn(snap.docs.map((d) => [d.id, d.data()])); refresh(); R.updateBell(); R.sync(); }, fail));
  sub('entries', (r) => { S.entries = r.map(([id, v]) => norm(id, v)); });
  sub('orders', (r) => { S.orders = r.map(([id, v]) => O.normOrder(id, v)); });
  sub('stock', (r) => { S.stock = r.map(([id, v]) => O.normStock(id, v)); });
  sub('reminders', (r) => { S.rems = r.map(([id, v]) => R.normRem(id, v)); });
  S.unsubs.push(onSnapshot(settingsDoc(), (snap) => {
    if (!snap.exists()) return;
    S.settings = { ...DEF, ...snap.data() }; cacheSettings(); applyTheme();
    syncShop();
    if (S.tab !== 'settings') refresh();
  }, fail));
}
function unsubscribeAll() { O.closeSlips(); S.unsubs.forEach((u) => u()); S.unsubs = []; }

/* ---------- app lock (PIN, this device only) ---------- */
const hasPin = () => { try { return !!localStorage.getItem(PIN_KEY); } catch { return false; } };
async function sha(s) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('bk|' + s)); return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join(''); }
function showLock() {
  if (!hasPin()) return;
  S.locked = true;
  $('#lock').innerHTML = `<div class="lockbox"><img src="${LOGO}" alt=""><h2>${t('app')}</h2><input id="pin" type="password" inputmode="numeric" maxlength="4" autocomplete="off" placeholder="••••"><div class="err" id="perr"></div></div>`;
  $('#lock').classList.add('on'); setTimeout(() => $('#pin') && $('#pin').focus(), 60);
}
function hideLock() { S.locked = false; $('#lock').classList.remove('on'); $('#lock').innerHTML = ''; }
async function tryUnlock(v) {
  try { if ((await sha(bnToEn(v))) === localStorage.getItem(PIN_KEY)) { hideLock(); return; } } catch { /* ignore */ }
  $('#perr').textContent = t('pin_wrong'); $('#pin').value = '';
}

/* ---------- auth ---------- */
onAuthStateChanged(auth, (u) => {
  S.user = u; S.ready = true;
  if (u) { subscribe(u.uid); R.start(); setTimeout(() => checkUpdate(false), 2500); } else { R.stop(); unsubscribeAll(); S.entries = []; S.orders = []; S.stock = []; S.rems = []; closeSheet(); }
  renderRoot();
});
const authErr = (e) => ({ 'auth/invalid-credential': 'e_cred', 'auth/wrong-password': 'e_cred', 'auth/user-not-found': 'e_cred', 'auth/invalid-email': 'e_cred', 'auth/email-already-in-use': 'e_email_used', 'auth/weak-password': 'e_weak', 'auth/network-request-failed': 'e_net' }[e.code]);
function loginHTML() {
  const su = S.authMode === 'signup';
  return `<div class="login"><img src="${LOGO}" alt=""><h1>${t('app')}</h1>
  <div class="fld"><label>${t('email')}</label><input id="em" type="email" autocomplete="username" inputmode="email" enterkeyhint="next"></div>
  <div class="fld"><label>${t('password')}</label><input id="pw" type="password" autocomplete="${su ? 'new-password' : 'current-password'}" enterkeyhint="go"></div>
  <div class="err" id="aerr"></div>
  <button class="btn full" data-act="${su ? 'signup' : 'login'}">${su ? t('signup') : t('login')}</button>
  <button class="link" data-act="toggleauth">${su ? t('have_acc') : t('no_acc')}</button>
  ${su ? '' : `<button class="link" data-act="reset">${t('forgot')}</button>`}
  <span id="insLogin">${installLinkHTML()}</span>
  <button class="link" data-act="lang">${getLang() === 'bn' ? 'English' : 'বাংলা'}</button></div>`;
}
async function doAuth(mode) {
  const em = $('#em').value.trim(), pw = $('#pw').value, box = $('#aerr');
  box.textContent = '';
  if (!em || !pw) { box.textContent = t('e_fill'); return; }
  try { if (mode === 'signup') await createUserWithEmailAndPassword(auth, em, pw); else await signInWithEmailAndPassword(auth, em, pw); } catch (e) { const k = authErr(e); box.textContent = k ? t(k) : e.message; }
}

/* ---------- shell ---------- */
const TABS = [['home', 'nav_home'], ['list', 'nav_list'], ['orders', 'nav_orders'], ['report', 'nav_report'], ['settings', 'nav_settings']];
function renderRoot() {
  const root = $('#app');
  if (!S.ready) { root.innerHTML = `<div class="splash"><img src="${LOGO}" alt=""></div>`; return; }
  if (!S.user) { root.innerHTML = loginHTML(); return; }
  root.innerHTML = `<header class="top"><img src="${LOGO}" alt=""><h1 id="shopname" class="${shopCls(S.settings.shop || t('app'))}">${esc(S.settings.shop || t('app'))}</h1>${R.bellHTML()}<span id="insSlot">${installPillHTML()}</span><span class="pill ${navigator.onLine ? '' : 'off'}" id="net">${navigator.onLine ? t('online') : t('offline')}</span></header>
  <main id="page"></main>
  <button class="fab" data-act="add" aria-label="${t('add')}">${ico('plus')}</button>
  <nav class="nav"><div>${TABS.map(([k, l]) => `<button data-act="tab" data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${ico(k)}${t(l)}</button>`).join('')}</div></nav>`;
  renderPage();
}
function renderPage() {
  S.charts.forEach((c) => c.destroy()); S.charts = [];
  const p = $('#page'); if (!p) return;
  document.querySelectorAll('.nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  if (S.tab === 'home') { p.innerHTML = homeHTML(); drawCharts(); }
  else if (S.tab === 'list') { p.innerHTML = listHTML(); renderResults(); }
  else if (S.tab === 'orders') { p.innerHTML = O.pageHTML(); O.after(); }
  else if (S.tab === 'remind') { p.innerHTML = `<div class="pgh"><button type="button" class="btn sec" data-act="r_back" aria-label="${esc(t('back'))}">‹</button><h2>${t('r_title')}</h2></div>` + R.pageHTML(); R.after(); }
  else if (S.tab === 'report') p.innerHTML = reportHTML();
  else { p.innerHTML = settingsHTML(); R.fillSettingsCard(); }
  const fab = $('.fab'); if (fab) fab.style.display = S.tab === 'report' || S.tab === 'settings' || (S.tab === 'orders' && S.oseg === 'slip') ? 'none' : '';
  window.scrollTo(0, 0);
}
function rerender(top) { const y = window.scrollY; renderPage(); if (!top) window.scrollTo(0, y); }
function refresh() {
  if (!S.user || !$('#page')) return;
  if (S.tab === 'list') renderResults();
  else if (S.tab === 'orders') O.refresh();
  else if (S.tab === 'remind') rerender();
  else if (S.tab === 'home') {
    const a = document.activeElement; if (a && a.closest && a.closest('#page') && /SELECT|INPUT/.test(a.tagName)) return; // don't close an open month list
    rerender();
  }
}

/* ---------- dashboard ---------- */
function homeHTML() {
  const E = S.entries, due = E.filter((e) => e.status === 'due'), m = S.month, td = today();
  const agg = {};
  due.forEach((e) => { const k = custKey(e); const x = agg[k] || (agg[k] = { name: e.name, amount: 0, oldest: e.date }); x.amount += e.rem; if (e.date < x.oldest) x.oldest = e.date; });
  const top = Object.values(agg).sort((a, b) => b.amount - a.amount).slice(0, 5);
  const mDue = due.filter((e) => e.date.startsWith(m));
  const given = sumBy(E.filter((e) => e.date.startsWith(m)), (e) => e.amount);
  const coll = sumBy(E.flatMap((e) => e.payments).filter((p) => p.d.startsWith(m)), (p) => p.a);
  const over = new Set(due.filter((e) => e.promise && e.promise < td).map(custKey)).size;
  if (!E.length && !S.orders.length) return `<div class="hero"><small>${t('total_due')}</small><b>${money(0)}</b></div><div class="empty"><i>📒</i>${t('start_hint')}</div>`;
  return `<div class="hero"><small>${t('total_due')}</small><b>${money(sumBy(due, (e) => e.rem))}</b><div class="hsub"><span>${num(Object.keys(agg).length)} ${t('customers')}</span><span>${t('items', { n: num(due.length) })}</span></div></div>
  ${O.dashHTML()}${R.dashHTML()}
  ${over ? `<div class="card" style="border-left:4px solid var(--red)"><b style="color:var(--red)">⏰ ${t('promise_n', { n: num(over) })}</b></div>` : ''}
  <div class="mrow"><label>${t('month')}</label>${monthPicker('mon', m)}</div>
  <div class="grid"><div class="stat"><small>${t('given')}</small><b>${money(given)}</b></div><div class="stat green"><small>${t('collected')}</small><b>${money(coll)}</b></div></div>
  <div class="card"><h3>${t('month_due_n', { n: num(new Set(mDue.map(custKey)).size) })}</h3><b style="font-size:1.3rem;color:var(--red)">${money(sumBy(mDue, (e) => e.rem))}</b></div>
  <div class="two"><div class="card"><h3>${t('chart_trend')}</h3><div class="chart"><canvas id="c1"></canvas></div></div>
  <div class="card"><h3>${t('chart_ratio')}</h3><div class="chart"><canvas id="c2"></canvas></div></div></div>
  <div class="card"><h3>${t('top_debtors')}</h3>${top.length ? top.map((c) => `<div class="kv" data-act="gotoq" data-q="${esc(c.name)}" style="cursor:pointer"><b style="text-align:left">${esc(c.name)}</b><span><b style="color:var(--red)">${money(c.amount)}</b> · ${t('days', { n: num(daysAgo(c.oldest)) })}</span></div>`).join('') : `<div class="empty">${t('no_data')}</div>`}</div>`;
}
function drawCharts() {
  const c1 = $('#c1'), c2 = $('#c2'); if (!c1 || !c2) return;
  const E = S.entries, ms = [5, 4, 3, 2, 1, 0].map((i) => shiftMonth(S.month, -i)), cs = getComputedStyle(document.documentElement), pays = E.flatMap((e) => e.payments);
  Chart.defaults.color = cs.getPropertyValue('--mut').trim() || '#666'; Chart.defaults.borderColor = cs.getPropertyValue('--bd').trim() || '#ddd';
  const opt = { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } };
  S.charts.push(new Chart(c1, { type: 'bar', data: { labels: ms.map(monthLabel), datasets: [
    { label: t('credit'), data: ms.map((m) => sumBy(E.filter((e) => e.date.startsWith(m)), (e) => e.amount)), backgroundColor: '#e8574d', borderRadius: 6 },
    { label: t('coll_s'), data: ms.map((m) => sumBy(pays.filter((p) => p.d.startsWith(m)), (p) => p.a)), backgroundColor: '#1faa3b', borderRadius: 6 }] },
  options: { ...opt, scales: { y: { beginAtZero: true, ticks: { callback: (v) => num(v) } } }, plugins: { ...opt.plugins, tooltip: { callbacks: { label: (c) => `${c.dataset.label}: ${money(c.parsed.y)}` } } } } }));
  S.charts.push(new Chart(c2, { type: 'doughnut', data: { labels: [t('due'), t('paid')], datasets: [{ data: [sumBy(E, (e) => e.rem), sumBy(E, (e) => e.paid)], backgroundColor: ['#e8574d', '#1faa3b'], borderWidth: 0 }] },
    options: { ...opt, cutout: '62%', plugins: { ...opt.plugins, tooltip: { callbacks: { label: (c) => `${c.label}: ${money(c.parsed)}` } } } } }));
}

/* ---------- due list ---------- */
function listHTML() {
  const vs = [...new Set(S.entries.map((e) => (e.village || '').trim()).filter(Boolean))].sort();
  if (S.village && !vs.includes(S.village)) S.village = '';
  return `<div class="seg"><button data-act="status" data-s="due" class="${S.status === 'due' ? 'on' : ''}">${t('due')}</button><button data-act="status" data-s="paid" class="${S.status === 'paid' ? 'on' : ''}">${t('paid')}</button></div>
  <div class="row" style="margin-bottom:10px"><input id="q" type="search" placeholder="${t('search')}" value="${esc(S.q)}" style="flex:2"><select id="vil" style="flex:1"><option value="">${t('all_villages')}</option>${vs.map((v) => `<option value="${esc(v)}" ${v === S.village ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
  ${S.status === 'due' ? `<div class="chips"><button class="chip ${S.group ? 'on' : ''}" data-act="group">${t('by_cust')}</button></div>` : ''}
  <div id="results"></div>`;
}
function filtered() {
  const q = normName(S.q), qd = digits(S.q), m = S.settings.sort;
  const L = S.entries.filter((e) => e.status === S.status && (!S.village || (e.village || '').trim() === S.village) &&
    (!q || normName(e.name).includes(q) || (qd.length >= 2 && digits(e.phone).includes(qd)) || normName(e.village).includes(q) || normName(e.purpose).includes(q)));
  if (S.status === 'paid') return L.sort((a, b) => (a.paidDate < b.paidDate ? 1 : -1));
  return L.sort(m === 'amt' ? (a, b) => b.rem - a.rem : m === 'new' ? (a, b) => (a.date < b.date ? 1 : -1) : (a, b) => (a.date < b.date ? -1 : 1));
}
const dayBadge = (date) => { const n = daysAgo(date), c = n <= S.settings.warn ? 'ok' : n <= S.settings.danger ? 'mid2' : 'bad'; return `<span class="bd ${c}">${n === 0 ? t('today_lbl') : t('days', { n: num(n) })}</span>`; };
const initial = (n) => esc(([...String(n).trim()][0] || '?').toUpperCase());
function renderResults() {
  const box = $('#results'); if (!box) return;
  const L = filtered(), td = today();
  let html = '', count = L.length;
  const total = sumBy(L, (e) => (e.status === 'due' ? e.rem : e.amount));
  if (S.status === 'due' && S.group) {
    const g = {};
    L.forEach((e) => { const k = custKey(e); const x = g[k] || (g[k] = { name: e.name, village: '', amount: 0, n: 0, oldest: e.date, newest: e.date }); x.amount += e.rem; x.n++; x.village = x.village || e.village || ''; if (e.date < x.oldest) x.oldest = e.date; if (e.date > x.newest) x.newest = e.date; });
    const G = Object.values(g), m = S.settings.sort;
    G.sort(m === 'amt' ? (a, b) => b.amount - a.amount : m === 'new' ? (a, b) => (a.newest < b.newest ? 1 : -1) : (a, b) => (a.oldest < b.oldest ? -1 : 1));
    count = G.length;
    html = G.map((c) => `<div class="it" data-act="gotoq" data-q="${esc(c.name)}"><div class="av">${initial(c.name)}</div><div class="mid"><b>${esc(c.name)}</b><small>${esc([c.village, t('entries_cnt', { n: num(c.n) })].filter(Boolean).join(' • '))}</small></div><div class="rt"><b>${money(c.amount)}</b>${dayBadge(c.oldest)}</div></div>`).join('');
  } else {
    html = L.map((e) => {
      const sub = [e.village, e.purpose, e.status === 'due' && e.paid > 0 ? `${t('paid')}: ${money(e.paid)}` : '', e.status === 'due' && e.promise ? `⏰ ${fmtDate(e.promise)}` : ''].filter(Boolean).join(' • ');
      const badge = e.status === 'paid' ? `<span class="bd ok">${t('paid_on', { d: fmtDate(e.paidDate) })}</span>` : dayBadge(e.date);
      return `<div class="it ${e.status === 'due' && e.promise && e.promise < td ? 'over' : ''}" data-act="open" data-id="${esc(e.id)}"><div class="av">${initial(e.name)}</div><div class="mid"><b>${esc(e.name)}</b><small>${esc(sub || fmtDate(e.date))}</small></div><div class="rt"><b>${money(e.status === 'due' ? e.rem : e.amount)}</b>${badge}</div></div>`;
    }).join('');
  }
  box.innerHTML = `<div class="bar"><span>${t('items', { n: num(count) })}</span><b>${t('total')}: ${money(total)}</b></div>` + (html ? `<div class="res">${html}</div>` : `<div class="empty"><i>🗒️</i>${t('no_data')}</div>`);
}

/* ---------- customers + suggestions (no native datalist: it covered the form and blocked typing) ---------- */
function customers() {
  const m = new Map();
  const feed = (e, date, due) => {
    const key = custKey(e); let c = m.get(key); if (!c) m.set(key, c = { name: e.name, phone: '', village: '', last: '', vDate: '', due: 0 });
    if (date >= c.last) { c.last = date; c.name = e.name; }
    if (e.village && date >= c.vDate) { c.vDate = date; c.village = e.village; }
    if (e.phone) c.phone = e.phone;
    c.due += due;
  };
  S.entries.forEach((e) => feed(e, e.date, e.status === 'due' ? e.rem : 0)); S.orders.forEach((o) => feed(o, o.date, 0));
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
  let list = q ? [...new Set([...S.entries, ...S.orders].map((e) => (e.village || '').trim()).filter(Boolean))].filter((v) => normName(v).includes(q)).sort().slice(0, 5) : [];
  if (list.length === 1 && normName(list[0]) === q) list = [];
  box.innerHTML = list.map((v) => `<button type="button" data-act="pickVil" data-v="${esc(v)}"><b>${esc(v)}</b></button>`).join('');
}
const focusNext = () => { const f = $('#f_amt') || $('#o_items .i_n'); if (f) f.focus(); };
function amtHint(id, outId, base) {
  const el = $('#' + outId); if (!el) return;
  const a = parseAmount($('#' + id).value);
  el.textContent = Number.isNaN(a) ? '' : (base != null ? `${t('pay_left')}: ${money(Math.max(0, round2(base - a)))}` : money(a));
}

/* ---------- entry sheets ---------- */
// name / phone / village fields (with customer suggestions) shared by the due form and the order form
function custFieldsHTML(r) {
  const hasCust = S.entries.length + S.orders.length > 0, e = r;
  return `  <div class="fld"><label>${t('name')}</label><div class="inl"><input id="f_name" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="next" value="${esc(e?.name)}">${hasCust ? `<button type="button" class="btn sec" id="sug_tg" data-act="allnames" title="${esc(t('all_names'))}" aria-label="${esc(t('all_names'))}">▾</button>` : ''}</div></div><div class="sug" id="sug_n"></div>
  <div class="row"><div class="fld"><label>${t('phone_opt')}</label><input id="f_phone" type="tel" inputmode="tel" autocomplete="off" enterkeyhint="next" value="${esc(e?.phone)}"></div>
  <div class="fld"><label>${t('village')}</label><input id="f_vil" autocomplete="off" enterkeyhint="next" value="${esc(e?.village)}"></div></div><div class="sug" id="sug_v"></div>`;
}
function formSheet(e) {
  openSheet(`<h2>${e ? t('edit') : t('add')}</h2>
  ${custFieldsHTML(e)}
  <div class="row"><div class="fld"><label>${t('amount')}</label><input id="f_amt" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next" value="${e ? e.amount : ''}"><div class="hint" id="amt_hint"></div></div>
  <div class="fld"><label>${t('date')}</label><input id="f_date" type="date" value="${e?.date || today()}"></div></div>
  <div class="fld"><label>${t('purpose')}</label><input id="f_pur" autocomplete="off" enterkeyhint="next" value="${esc(e?.purpose)}"></div>
  <div class="fld"><label>${t('promise')}</label><input id="f_prom" type="date" value="${esc(e?.promise)}"></div>
  <div class="fld"><label>${t('note')}</label><textarea id="f_note">${esc(e?.note)}</textarea></div>
  <div class="err" id="ferr"></div>
  <div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn" data-act="saveEntry" data-id="${esc(e?.id || '')}">${t('save')}</button></div>`, true);
  if (e) amtHint('f_amt', 'amt_hint'); else setTimeout(() => $('#f_name') && $('#f_name').focus(), 60);
}
// shared by the due form and the order form (ids f_name, f_phone, f_vil)
function readPerson(err) {
  const name = cleanName($('#f_name').value), phone = cleanPhone($('#f_phone').value), ph = digits(phone);
  if (!name) { err.textContent = t('err_name'); $('#f_name').focus(); return null; }
  if (ph && (ph.length < 9 || ph.length > 15)) { err.textContent = t('err_phone'); $('#f_phone').focus(); return null; }
  return { name, phone, village: cleanName($('#f_vil').value) };
}
function saveEntry(id) {
  const err = $('#ferr'), person = readPerson(err); if (!person) return;
  const amount = parseAmount($('#f_amt').value);
  if (!(amount > 0)) { err.textContent = t('err_amount'); $('#f_amt').focus(); return; }
  if (amount > 1e9) { err.textContent = t('err_big'); $('#f_amt').focus(); return; }
  const data = { ...person, amount, purpose: cleanName($('#f_pur').value), note: $('#f_note').value.trim(), date: $('#f_date').value || today(), promise: $('#f_prom').value || '' };
  const old = id ? S.entries.find((x) => x.id === id) : null;
  // Writes are not awaited on purpose: offline they resolve only after the server acknowledges them.
  if (old) {
    if (amount < old.paid) { err.textContent = t('err_below_paid'); return; }
    updateDoc(entryDoc(id), { ...data, payments: old.payments, status: 'due' }).catch(fail);
  } else addDoc(entriesCol(), { ...data, payments: [], createdAt: Date.now() }).catch(fail);
  closeSheet(); toast(t('saved'));
}
const custDues = (e) => { const k = custKey(e); return S.entries.filter((x) => x.status === 'due' && custKey(x) === k); };
function fillMsg(e) {
  const L = custDues(e), oldest = L.reduce((a, x) => (x.date < a ? x.date : a), L[0] ? L[0].date : e.date);
  const vars = { name: e.name, amount: num(e.rem), total: num(sumBy(L, (x) => x.rem)), days: num(daysAgo(oldest)), shop: S.settings.shop || t('app') };
  return (S.settings.msg || t('defmsg')).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}
function writePays(e, pays) { updateDoc(entryDoc(e.id), { payments: pays, status: 'due' }).catch(fail); closeSheet(); toast(t('saved')); }
// message box + WhatsApp / SMS / call / copy; `src` tells the click handler where to look the record up ('e' due, 'o' order)
function contactHTML(r, msg, src) {
  const dis = digits(r.phone) ? '' : 'disabled', a = `data-src="${src}" data-id="${esc(r.id)}"`;
  return `<div class="fld" style="margin-top:14px"><label>${t('message')}</label><textarea id="msg">${esc(msg)}</textarea></div>
  <div class="ct"><button class="btn wa" ${dis} data-act="wa" ${a}>${t('whatsapp')}</button><button class="btn" ${dis} data-act="sms" ${a}>${t('sms')}</button><button class="btn gold" ${dis} data-act="call" ${a}>${t('call')}</button><button class="btn sec" data-act="copy">${t('copy')}</button></div>`;
}
function detailSheet(e) {
  S.payId = e.id;
  const due = e.status === 'due', kv = (l, v) => (v ? `<div class="kv"><span>${l}</span><b>${esc(v)}</b></div>` : '');
  const tot = sumBy(custDues(e), (x) => x.rem);
  const pays = e.payments.map((p, i) => `<div class="kv"><span>${fmtDate(p.d)}</span><b>${money(p.a)}<button class="x" data-act="delpay" data-id="${esc(e.id)}" data-i="${i}" aria-label="${esc(t('delete'))}">✕</button></b></div>`).join('');
  openSheet(`<h2>${esc(e.name)}</h2><div class="big">${money(due ? e.rem : e.amount)}</div>
  ${kv(t('phone'), e.phone)}${kv(t('village'), e.village)}${kv(t('purpose'), e.purpose)}
  <div class="kv"><span>${t('total_amt')}</span><b>${money(e.amount)}</b></div>${e.paid > 0 ? `<div class="kv"><span>${t('paid_so_far')}</span><b>${money(e.paid)}</b></div>` : ''}
  <div class="kv"><span>${t('date')}</span><b>${fmtDate(e.date)}${due ? ' · ' + t('days', { n: num(daysAgo(e.date)) }) : ''}</b></div>${e.promise && due ? kv('⏰', fmtDate(e.promise)) : ''}${kv(t('note'), e.note)}
  ${due && Math.abs(tot - e.rem) > 0.004 ? `<div class="kv"><span>${t('cust_total')}</span><b style="color:var(--red)">${money(tot)}</b></div>` : ''}
  ${pays ? `<h3 style="margin:14px 0 2px;font-size:.9rem;color:var(--ac)">${t('pay_hist')}</h3>${pays}` : ''}
  ${due ? `<div class="card" style="box-shadow:none;border:1.5px solid var(--bd);margin:14px 0 0"><div class="row"><div class="fld"><label>${t('pay_amt')}</label><input id="pay_amt" type="text" inputmode="decimal" autocomplete="off" value="${e.rem}"></div><div class="fld"><label>${t('date')}</label><input id="pay_date" type="date" value="${today()}"></div></div><div class="hint" id="pay_hint"></div><div class="err" id="perr3"></div>
  <div class="row"><button class="btn" data-act="addpay" data-id="${esc(e.id)}">${t('pay_add')}</button><button class="btn sec" data-act="payfull" data-id="${esc(e.id)}">${t('pay_full')}</button></div></div>
  ${contactHTML(e, fillMsg(e), 'e')}` : ''}
  <div class="row" style="margin-top:8px">${due ? `<button class="btn sec" data-act="r_new" data-title="${esc(t('r_for_due', { name: e.name }))}" data-name="${esc(e.name)}" data-phone="${esc(e.phone)}">⏰ ${t('r_add_from')}</button>` : ''}<button class="btn sec" data-act="editEntry" data-id="${esc(e.id)}">${t('edit')}</button><button class="btn red" data-act="delEntry" data-id="${esc(e.id)}">${t('delete')}</button></div>`);
  if (due) amtHint('pay_amt', 'pay_hint', e.rem);
}
function confirmSheet(msg, act, id, label) { openSheet(`<h2>${msg}</h2><div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn red" data-act="${act}" data-id="${esc(id || '')}">${label}</button></div>`); }

/* ---------- report ---------- */
function reportHTML() {
  return `<div class="card"><h3>${t('report_title')}</h3>
  <div class="fld"><label>${t('rp_period')}</label><select id="rp"><option value="all" ${S.rpPeriod === 'all' ? 'selected' : ''}>${t('rp_all')}</option><option value="month" ${S.rpPeriod === 'month' ? 'selected' : ''}>${t('rp_month')}</option></select></div>
  <div class="fld" id="rmw" style="display:${S.rpPeriod === 'month' ? 'block' : 'none'}">${monthPicker('rm', S.rpMonth)}</div>
  <p class="hint" style="margin-bottom:12px">${t('rp_hint')}</p><button class="btn full" data-act="pdf">${t('rp_make')}</button></div>`;
}
function buildReport() {
  const E = S.entries, all = S.rpPeriod === 'all', m = S.rpMonth, N = num;
  const inM = (d) => all || (d || '').startsWith(m);
  const dueL = E.filter((e) => e.status === 'due' && inM(e.date)).sort((a, b) => (a.date < b.date ? -1 : 1));
  const paidL = E.filter((e) => e.status === 'paid' && inM(e.paidDate)).sort((a, b) => (a.paidDate < b.paidDate ? 1 : -1));
  const pays = E.flatMap((e) => e.payments.filter((p) => inM(p.d)).map((p) => ({ e, a: p.a, d: p.d })));
  const empty = (c) => `<tr><td colspan="${c}" style="text-align:center;padding:26px">${t('no_data')}</td></tr>`;
  const listPage = (title, list, off, paid, total) => {
    const w = paid ? [6, 26, 16, 19, 15, 18] : [6, 24, 15, 17, 14, 9, 15];
    const body = list.map((e, i) => `<tr><td>${N(off + i + 1)}</td><td>${esc(e.name)}</td><td>${esc(e.phone)}</td><td>${esc(e.village)}</td><td>${fmtDate(paid ? e.paidDate : e.date)}</td>${paid ? '' : `<td class="r">${N(daysAgo(e.date))}</td>`}<td class="r">${money(paid ? e.amount : e.rem)}</td></tr>`).join('');
    return `<h2>${title}</h2><table><colgroup>${w.map((x) => `<col style="width:${x}%">`).join('')}</colgroup><tr><th>${t('sr')}</th><th>${t('name')}</th><th>${t('phone')}</th><th>${t('village')}</th><th>${t('since')}</th>${paid ? '' : `<th class="r">${t('days', { n: '' }).trim()}</th>`}<th class="r">${t('amount')}</th></tr>${body || empty(w.length)}</table>${total != null ? `<div class="tot">${t('total')}: ${money(total)}</div>` : ''}`;
  };
  const dueTotal = sumBy(dueL, (e) => e.rem);
  const months = [...new Set([...E.map((e) => e.date.slice(0, 7)), ...E.flatMap((e) => e.payments.map((p) => p.d.slice(0, 7)))])].sort().reverse().slice(0, 12);
  const allPays = E.flatMap((e) => e.payments);
  const pages = [`<h2>${t('summary')}</h2><div class="boxes">
   <div class="bx"><small>${t('total_due')}</small><b>${money(dueTotal)}</b></div><div class="bx"><small>${t('paid_total')}</small><b>${money(sumBy(pays, (x) => x.a))}</b></div>
   <div class="bx"><small>${t('due_cust')}</small><b>${N(new Set(dueL.map(custKey)).size)}</b></div><div class="bx"><small>${t('entries_n')}</small><b>${N(dueL.length + paidL.length)}</b></div></div>
   <h2>${t('chart_trend').split('(')[0].trim()}</h2><table><colgroup><col style="width:25%"><col style="width:27%"><col style="width:27%"><col style="width:21%"></colgroup><tr><th>${t('month')}</th><th class="r">${t('credit')}</th><th class="r">${t('coll_s')}</th><th class="r">${t('due_cust')}</th></tr>${months.map((mm) => `<tr><td>${monthLabel(mm)}</td><td class="r">${money(sumBy(E.filter((e) => e.date.startsWith(mm)), (e) => e.amount))}</td><td class="r">${money(sumBy(allPays.filter((p) => p.d.startsWith(mm)), (p) => p.a))}</td><td class="r">${N(new Set(E.filter((e) => e.status === 'due' && e.date.startsWith(mm)).map(custKey)).size)}</td></tr>`).join('') || empty(4)}</table>`];
  chunk(dueL, 22).forEach((c, i, a) => pages.push(listPage(t('due_list'), c, i * 22, false, i === a.length - 1 ? dueTotal : null)));
  chunk(paidL, 22).forEach((c, i, a) => pages.push(listPage(t('paid_list'), c, i * 22, true, i === a.length - 1 ? sumBy(paidL, (e) => e.amount) : null)));
  const vm = {}, vk = (e) => (e.village || '').trim() || t('no_village'), slot = (v) => vm[v] || (vm[v] = { c: new Set(), d: 0, p: 0 });
  dueL.forEach((e) => { const x = slot(vk(e)); x.c.add(custKey(e)); x.d += e.rem; });
  pays.forEach((x) => { slot(vk(x.e)).p += x.a; });
  const age = [[0, 7, 'd0_7'], [8, 30, 'd8_30'], [31, 90, 'd31_90'], [91, 1e9, 'd90p']].map(([a, b, k]) => { const L = dueL.filter((e) => { const n = daysAgo(e.date); return n >= a && n <= b; }); return `<tr><td>${t(k)}</td><td class="r">${N(L.length)}</td><td class="r">${money(sumBy(L, (e) => e.rem))}</td></tr>`; }).join('');
  pages.push(`<h2>${t('village_wise')}</h2><table><colgroup><col style="width:40%"><col style="width:16%"><col style="width:22%"><col style="width:22%"></colgroup><tr><th>${t('village')}</th><th class="r">${t('customers')}</th><th class="r">${t('due_amt')}</th><th class="r">${t('paid_amt')}</th></tr>${Object.entries(vm).sort((a, b) => b[1].d - a[1].d).slice(0, 16).map(([v, x]) => `<tr><td>${esc(v)}</td><td class="r">${N(x.c.size)}</td><td class="r">${money(x.d)}</td><td class="r">${money(x.p)}</td></tr>`).join('') || empty(4)}</table>
   <h2>${t('aging')}</h2><table><colgroup><col style="width:40%"><col style="width:25%"><col style="width:35%"></colgroup><tr><th>${t('period')}</th><th class="r">${t('entries_n')}</th><th class="r">${t('due_amt')}</th></tr>${age}</table>`);
  const sub = all ? t('rp_all') : monthLabel(m);
  return pages.map((b, i) => shopHead(`${t('report_title')} · ${sub}`, `${t('generated')}: ${fmtDate(today())}`) + b + pageFoot(i, pages.length));
}
const makePdf = async () => { toast(t('rp_busy')); await pagesToPdf(buildReport(), { cls: 'rp', format: 'a4', mm: [210, 297], width: 794, name: `baki-khata-report-${today()}.pdf` }); toast(t('rp_done')); };

/* ---------- settings, data, update ---------- */
const standalone = () => (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || window.navigator.standalone === true;
const installPillHTML = () => (!NATIVE && S.ins && !standalone() ? `<button class="pill ins" data-act="install_pwa">⬇ ${t('install_short')}</button>` : '');
const installLinkHTML = () => (!NATIVE && S.ins && !standalone() ? `<button class="link" data-act="install_pwa">⬇ ${t('install_app')}</button>` : '');
const installCardHTML = () => `<h3>${t('install_app')}</h3>` + (standalone() ? `<p style="margin:0;color:var(--ac);font-weight:600">${t('installed_app')}</p>` : S.ins ? `<button class="btn full" data-act="install_pwa">⬇ ${t('install_app')}</button>` : `<p class="hint" style="margin:0">${t('install_hint')}</p>`);
function refreshInstallUI() {
  const a = $('#insSlot'), b = $('#insLogin'), c = $('#insSet');
  if (a) a.innerHTML = installPillHTML(); if (b) b.innerHTML = installLinkHTML(); if (c) c.innerHTML = installCardHTML();
}
async function doInstall() {
  const ev = S.ins; if (!ev) return;
  try { ev.prompt(); await ev.userChoice; } catch { /* ignore */ }
  S.ins = null; refreshInstallUI();
}
function settingsHTML() {
  const s = S.settings;
  const inp = (k, label, extra = '') => `<div class="fld"><label>${label}</label><input data-set="${k}" type="text" autocomplete="off" ${extra} value="${esc(s[k])}"></div>`;
  const seg = (k, label, opts) => `<div class="fld"><label>${label}</label><div class="seg" style="margin:0">${opts.map(([v, l]) => `<button data-act="set" data-k="${k}" data-v="${v}" class="${String(s[k]) === v ? 'on' : ''}">${l}</button>`).join('')}</div></div>`;
  return `<div class="card"><h3>${t('s_shop')}</h3>${inp('shop', t('shop'), `placeholder="${esc(t('shop_ph'))}"`)}${inp('shopPhone', t('shop_phone'), 'inputmode="tel"')}${inp('shopAddr', t('shop_addr'))}${inp('repNote', t('rp_note'))}</div>
  <div class="card"><h3>${t('s_msg')}</h3><div class="fld"><label>${t('default_msg')}</label><textarea data-set="msg">${esc(s.msg || t('defmsg'))}</textarea><p class="hint">${t('msg_hint')}</p></div>
  <div class="fld"><label>${t('s_order_msg')}</label><textarea data-set="orderMsg" placeholder="${esc(t('o_msg_auto'))}">${esc(s.orderMsg)}</textarea><p class="hint">${t('o_msg_hint')}</p></div>${inp('cc', t('cc'), 'inputmode="numeric"')}</div>
  <div class="card"><h3>${t('s_look')}</h3>${seg('lang', t('lang'), [['bn', 'বাংলা'], ['en', 'English']])}
  <div class="fld"><label>${t('theme')}</label><div class="sws">${Object.entries(PAL).map(([k, p]) => `<button class="sw ${s.theme === k ? 'on' : ''}" data-act="set" data-k="theme" data-v="${k}" style="background:${p[1]}" aria-label="${k}"></button>`).join('')}</div></div>
  ${seg('mode', t('mode'), [['auto', t('mode_auto')], ['light', t('mode_light')], ['dark', t('mode_dark')]])}${seg('fs', t('fontsize'), [['s', t('fs_s')], ['m', t('fs_m')], ['l', t('fs_l')]])}
  ${seg('digits', t('digits'), [['bn', t('digits_bn')], ['en', t('digits_en')]])}${inp('cur', t('currency'), 'maxlength="4"')}</div>
  <div class="card"><h3>${t('s_list')}</h3>${seg('sort', t('sort'), [['old', t('sort_old')], ['new', t('sort_new')], ['amt', t('sort_amt')]])}
  <div class="row">${inp('warn', t('warn_days'), 'inputmode="numeric"')}${inp('danger', t('danger_days'), 'inputmode="numeric"')}</div></div>
  <div class="card" id="remSet"></div>
  <div class="card"><h3>${t('s_sec')}</h3><button class="btn sec full" data-act="${hasPin() ? 'pinoff' : 'pinset'}">${hasPin() ? t('pin_remove') : t('pin_set')}</button><p class="hint">${t('pin_hint')}</p></div>
  <div class="card"><h3>${t('s_data')}</h3><p class="hint" style="margin:0 0 10px">${t('backup_hint')}</p><div class="row"><button class="btn sec" data-act="backup">${t('backup')}</button><button class="btn sec" data-act="restorePick">${t('restore')}</button><button class="btn sec" data-act="csv">${t('export_csv')}</button></div><input type="file" id="rf" accept=".json,application/json" hidden></div>
  ${NATIVE ? '' : `<div class="card" id="insSet">${installCardHTML()}</div>`}
  <div class="card"><h3>${t('s_about')}</h3><div class="kv"><span>${t('version')}</span><b id="ver">${NATIVE ? '' : esc(__APP_VERSION__ + ' · ' + t('web_ver'))}</b></div><div class="row" style="margin-top:10px"><button class="btn sec" data-act="checkupdate">${t('update_check')}</button><button class="btn red" data-act="logout">${t('logout')}</button></div><p class="hint">${esc(S.user.email || '')}</p></div>`;
}
const cleanSettings = (j) => {
  const o = {}, str = (k, f = (v) => v.trim()) => { if (typeof j[k] === 'string') o[k] = f(j[k]); };
  ['shop', 'shopPhone', 'shopAddr', 'repNote'].forEach((k) => str(k, cleanName)); ['msg', 'orderMsg'].forEach((k) => str(k));
  if (typeof j.cur === 'string' && j.cur.trim()) o.cur = j.cur.trim().slice(0, 4);
  if (digits(j.cc)) o.cc = digits(j.cc);
  if (['bn', 'en'].includes(j.digits)) o.digits = j.digits;
  if (['old', 'new', 'amt'].includes(j.sort)) o.sort = j.sort;
  if (PAL[j.theme]) o.theme = j.theme;
  if (['auto', 'light', 'dark'].includes(j.mode)) o.mode = j.mode;
  ['remOn', 'remPromise'].forEach((k) => { if (['on', 'off'].includes(j[k])) o[k] = j[k]; });
  if (isTime(j.remTime)) o.remTime = j.remTime;
  if (['s', 'm', 'l'].includes(j.fs)) o.fs = j.fs;
  ['warn', 'danger'].forEach((k) => { const n = Math.round(Number(j[k])); if (n >= 1 && n <= 3650) o[k] = n; });
  return o;
};
async function backup() {
  const data = { app: 'baki-khata', version: 3, exportedAt: new Date().toISOString(), settings: S.settings,
    entries: S.entries.map(({ rem, paid, status, paidDate, ...e }) => ({ ...e, status: 'due' })),
    orders: S.orders, stock: S.stock, reminders: S.rems };
  await saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `baki-khata-backup-${today()}.json`);
}
async function exportCsv() {
  const q = (v) => { let s = String(v ?? ''); if (/^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const head = [t('csv_name'), t('phone'), t('village'), t('date'), t('total_amt'), t('paid_so_far'), t('remaining'), t('purpose'), t('note'), t('promise')];
  const rows = S.entries.map((e) => [e.name, e.phone, e.village, e.date, e.amount, e.paid, e.rem, e.purpose, e.note, e.promise].map(q).join(','));
  await saveBlob(new Blob(['\ufeff' + [head.map(q).join(','), ...rows].join('\r\n')], { type: 'text/csv;charset=utf-8' }), `baki-khata-${today()}.csv`);
}
function cleanEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const name = cleanName(e.name), amount = parseAmount(String(e.amount ?? ''));
  if (!name || !(amount > 0) || amount > 1e9) return null;
  const date = isDate(e.date) ? e.date : today();
  let payments = (Array.isArray(e.payments) ? e.payments : []).map((p) => ({ a: round2(Number(p && p.a) || 0), d: isDate(p && p.d) ? p.d : date })).filter((p) => p.a > 0);
  if (!payments.length && e.status === 'paid') payments = [{ a: amount, d: isDate(e.paidDate) ? e.paidDate : date }];
  return { id: isId(e.id) ? String(e.id) : '', o: { name, phone: cleanPhone(e.phone), village: cleanName(e.village), amount, purpose: cleanName(e.purpose), note: String(e.note ?? '').trim(), date, promise: isDate(e.promise) ? e.promise : '', payments, status: 'due', createdAt: Number(e.createdAt) || Date.now() } };
}
async function restore(file) {
  try {
    const j = JSON.parse(await file.text());
    if (j.app !== 'baki-khata' || !Array.isArray(j.entries)) throw new Error('bad');
    const groups = [[j.entries, cleanEntry, entriesCol, entryDoc], [j.orders, O.cleanOrder, O.ordersCol, O.orderDoc], [j.stock, O.cleanStock, O.stockCol, O.stockDoc], [j.reminders, R.cleanRem, R.remsCol, R.remDoc]]
      .map(([raw, fn, col, dc]) => { const arr = Array.isArray(raw) ? raw : []; const good = arr.map(fn).filter(Boolean); return { good, col, dc, skipped: arr.length - good.length }; });
    const n = sumBy(groups, (g) => g.good.length), skipped = sumBy(groups, (g) => g.skipped);
    if (!n) throw new Error('empty');
    if (!window.confirm(t('restore_confirm', { n }))) return;
    for (const g of groups) {
      for (let i = 0; i < g.good.length; i += 400) {
        const b = writeBatch(db);
        g.good.slice(i, i + 400).forEach(({ id, o }) => b.set(id ? g.dc(id) : doc(g.col()), o));
        b.commit().catch(fail); // not awaited: resolves only when online
      }
    }
    if (j.settings && typeof j.settings === 'object') { const cs = cleanSettings(j.settings); S.settings = { ...S.settings, ...cs }; cacheSettings(); applyTheme(); setDoc(settingsDoc(), cs, { merge: true }).catch(fail); }
    toast(t('restore_ok', { n }) + (skipped ? ' · ' + t('restore_skipped', { n: skipped }) : ''));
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
    const latest = parseInt(String(j.tag_name || '').replace(/\D/g, ''), 10) || 0, asset = (j.assets || []).find((a) => a.name.endsWith('.apk'));
    if (asset && latest > cur) openSheet(`<h2>${t('update_avail')}</h2><p>${esc(j.name || j.tag_name)}</p><div class="prog" id="pg" hidden><i id="pgi"></i></div><div class="row" id="upb"><button class="btn sec" data-act="close">${t('later')}</button><button class="btn" data-act="install" data-url="${esc(asset.browser_download_url)}">${t('install')}</button></div>`);
    else if (manual) toast(t('up_to_date'));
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
function pinSheet(remove) {
  if (!remove && !(window.crypto && crypto.subtle)) { toast(t('pin_unavail')); return; }
  const f = (id, l) => `<div class="fld"><label>${l}</label><input id="${id}" type="password" inputmode="numeric" maxlength="4" autocomplete="off"></div>`;
  openSheet(`<h2>${remove ? t('pin_remove') : t('pin_set')}</h2>${remove ? f('pin1', t('pin_cur')) : f('pin1', t('pin_new')) + f('pin2', t('pin_again'))}<div class="err" id="perr2"></div><div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn" data-act="${remove ? 'pinremove' : 'pinsave'}">${t('save')}</button></div>`, true);
}

/* ---------- web app (PWA): offline cache + "new version" banner ---------- */
function showUpd() { $('#upd').innerHTML = `<div><span>${t('new_ver')}</span><button class="btn" data-act="reloadApp">${t('reload')}</button></div>`; }
if (!NATIVE && 'serviceWorker' in navigator && import.meta.env.PROD) {
  const had = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (had) showUpd(); });
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').then((r) => { S.reg = r; }).catch(() => {}); });
  let lastUp = Date.now();
  document.addEventListener('visibilitychange', () => { if (!document.hidden && S.reg && Date.now() - lastUp > 30 * 60 * 1000) { lastUp = Date.now(); S.reg.update().catch(() => {}); } });
}
window.addEventListener('beforeinstallprompt', (ev) => { ev.preventDefault(); S.ins = ev; refreshInstallUI(); });
window.addEventListener('appinstalled', () => { S.ins = null; refreshInstallUI(); toast(t('installed_app')); });

/* ---------- orders & stock module ---------- */
const O = initOrders({ S, $, esc, t, num, money, today, fmtDate, toast, fail, openSheet, closeSheet, ico, shopHead, pageFoot, contactHTML, custFieldsHTML, readPerson, fixDigits, amtHint, pagesToPdf, saveFiles, printPdf, copyText, shareText, entriesCol, rerender });

const R = initReminders({ S, $, esc, t, num, money, toast, fail, openSheet, closeSheet, ico, go, intl, custFieldsHTML, rerender, nloc });

/* ---------- events ---------- */
let downOnOv = false; // a drag that starts inside a field and ends on the dark area must not close a sheet
document.addEventListener('pointerdown', (ev) => { R.unlockAudio(); downOnOv = !!(ev.target.classList && ev.target.classList.contains('ov')); }, true);
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act, id = el.dataset.id, ent = id ? S.entries.find((x) => x.id === id) : null;
  const rec = () => (el.dataset.src === 'o' ? S.orders : S.entries).find((x) => x.id === id);
  if (act === 'close' && el.classList.contains('ov') && (ev.target !== el || !downOnOv)) return;
  switch (act) {
    case 'close': closeSheet(); break;
    case 'login': case 'signup': doAuth(act); break;
    case 'toggleauth': S.authMode = S.authMode === 'login' ? 'signup' : 'login'; renderRoot(); break;
    case 'reset': { const em = $('#em').value.trim(); if (!em) { $('#aerr').textContent = t('e_fill'); break; } sendPasswordResetEmail(auth, em).then(() => toast(t('reset_sent'))).catch((e) => { $('#aerr').textContent = t(authErr(e) || 'e_cred'); }); break; }
    case 'lang': setLang(getLang() === 'bn' ? 'en' : 'bn'); renderRoot(); break;
    case 'set': if (el.dataset.k === 'lang') { setLang(el.dataset.v); rerenderRoot(); } else setSetting(el.dataset.k, el.dataset.v, true); break;
    case 'tab': S.tab = el.dataset.tab; renderPage(); break;
    case 'status': S.status = el.dataset.s; renderPage(); break;
    case 'group': S.group = !S.group; renderPage(); break;
    case 'gotoq': S.q = el.dataset.q; S.status = 'due'; S.group = false; S.village = ''; S.tab = 'list'; renderPage(); break;
    case 'add': if (S.tab === 'orders') O.fab(); else if (S.tab === 'remind') R.fab(); else formSheet(null); break;
    case 'open': if (ent) detailSheet(ent); break;
    case 'editEntry': if (ent) formSheet(ent); break;
    case 'saveEntry': saveEntry(id); break;
    case 'allnames': S.sugAll = !S.sugAll; renderSugName(); break;
    case 'pickCust': { const c = S.sugList[Number(el.dataset.i)]; if (c) { $('#f_name').value = c.name; $('#f_phone').value = c.phone || ''; $('#f_vil').value = c.village || ''; S.sugAll = false; renderSugName(); renderSugVil(); focusNext(); } break; }
    case 'pickVil': $('#f_vil').value = el.dataset.v; renderSugVil(); focusNext(); break;
    case 'delEntry': if (ent) confirmSheet(`${t('confirm_del')}<br><small>${esc(ent.name)} · ${money(ent.amount)}</small>`, 'delYes', id, t('yes_del')); break;
    case 'delYes': deleteDoc(entryDoc(id)).catch(fail); closeSheet(); toast(t('deleted')); break;
    case 'addpay': if (ent) {
      const a = parseAmount($('#pay_amt').value), d = $('#pay_date').value || today(), err = $('#perr3');
      if (!(a > 0)) { err.textContent = t('err_amount'); break; }
      if (a > ent.rem + 0.004) { err.textContent = t('err_over'); break; }
      writePays(ent, [...ent.payments, { a, d }]);
    } break;
    case 'payfull': if (ent && ent.rem > 0) writePays(ent, [...ent.payments, { a: ent.rem, d: today() }]); break;
    case 'delpay': if (ent) { const i = Number(el.dataset.i); writePays(ent, ent.payments.filter((_, j) => j !== i)); } break;
    case 'wa': { const r = rec(); if (r) go(`https://wa.me/${intl(r.phone, S.settings.cc)}?text=${encodeURIComponent($('#msg').value)}`); break; }
    case 'sms': { const r = rec(); if (r) go(`sms:${digits(r.phone)}?body=${encodeURIComponent($('#msg').value)}`); break; }
    case 'call': { const r = rec(); if (r) go(`tel:${digits(r.phone)}`); break; }
    case 'copy': copyText($('#msg').value, t('copied')); break;
    case 'pdf': makePdf().catch(fail); break;
    case 'backup': backup().catch(fail); break;
    case 'csv': exportCsv().catch(fail); break;
    case 'restorePick': $('#rf').click(); break;
    case 'checkupdate': checkUpdate(true); break;
    case 'install': installUpdate(el.dataset.url); break;
    case 'install_pwa': doInstall(); break;
    case 'reloadApp': window.location.reload(); break;
    case 'pinset': pinSheet(false); break;
    case 'pinoff': pinSheet(true); break;
    case 'pinsave': {
      const a = bnToEn($('#pin1').value), b = bnToEn($('#pin2').value);
      if (!/^\d{4}$/.test(a) || a !== b) { $('#perr2').textContent = t('pin_mismatch'); break; }
      sha(a).then((h) => { localStorage.setItem(PIN_KEY, h); closeSheet(); toast(t('pin_on')); renderPage(); }).catch(fail); break;
    }
    case 'pinremove': sha(bnToEn($('#pin1').value)).then((h) => { if (h === localStorage.getItem(PIN_KEY)) { localStorage.removeItem(PIN_KEY); closeSheet(); toast(t('pin_off')); renderPage(); } else $('#perr2').textContent = t('pin_wrong'); }).catch(fail); break;
    case 'logout': signOut(auth); break;
    default: if (!O.handle(act, el)) R.handle(act, el); break;
  }
});
function rerenderRoot() { const y = window.scrollY; renderRoot(); window.scrollTo(0, y); }
document.addEventListener('input', (ev) => {
  const el = ev.target, id = el.id;
  if (O.onInput(ev)) return;
  if (id === 'q') { S.q = el.value; renderResults(); return; }
  if (id === 'pin') { if (el.value.length === 4) tryUnlock(el.value); return; }
  if (ev.isComposing) return; // don't touch text while a Bangla keyboard is still composing
  if (id === 'f_amt') { fixDigits(el); amtHint('f_amt', 'amt_hint'); }
  else if (id === 'pay_amt') { fixDigits(el); const e = S.entries.find((x) => x.id === S.payId); amtHint('pay_amt', 'pay_hint', e ? e.rem : 0); }
  else if (id === 'f_phone') fixDigits(el);
  else if (id === 'f_name') {
    S.sugAll = false; renderSugName();
    // exactly one customer with this name -> fill empty phone/village automatically
    const n = normName(el.value), m = customers().filter((c) => normName(c.name) === n);
    if (m.length === 1) { if (!$('#f_phone').value) $('#f_phone').value = m[0].phone || ''; if (!$('#f_vil').value) $('#f_vil').value = m[0].village || ''; }
  } else if (id === 'f_vil') renderSugVil();
});
document.addEventListener('change', (ev) => {
  const tg = ev.target, id = tg.id;
  if (tg.dataset.set) {
    const k = tg.dataset.set; let v = tg.value.trim();
    if (k === 'warn' || k === 'danger') v = Math.max(1, parseInt(bnToEn(v), 10) || DEF[k]);
    else if (k === 'cc') v = digits(v) || DEF.cc;
    else if (k === 'cur') v = v || DEF.cur;
    else if (k === 'remTime') v = isTime(v) ? v : DEF.remTime;
    else if (k === 'msg' && v === t('defmsg')) v = '';
    else if (['shop', 'shopPhone', 'shopAddr', 'repNote'].includes(k)) v = cleanName(v);
    setSetting(k, v, false);
  } else if (id === 'vil') { S.village = tg.value; renderResults(); }
  else if (tg.closest && tg.closest('[data-mp]')) { const mp = tg.closest('[data-mp]'), v = mpValue(mp); if (mp.id === 'mon') { S.month = v; rerender(); } else if (mp.id === 'rm') S.rpMonth = v; }
  else if (id === 'rp') { S.rpPeriod = tg.value; $('#rmw').style.display = S.rpPeriod === 'month' ? 'block' : 'none'; }
  else if (id === 'rf') { const f = tg.files[0]; if (f) restore(f); tg.value = ''; }
});
document.addEventListener('keydown', (ev) => {
  const el = ev.target, id = el.id;
  if (ev.key === 'Escape') { if (S.sheetOpen) closeSheet(); else O.closeSlips(); return; }
  if (ev.key !== 'Enter' || ev.isComposing) return;
  if (O.onEnter(ev)) return;
  if (id === 'pw') doAuth(S.authMode);
  else if (id === 'em') { ev.preventDefault(); $('#pw') && $('#pw').focus(); }
  else if (el.tagName === 'INPUT' && el.closest('#sheet')) {
    const order = ['f_name', 'f_phone', 'f_vil', 'f_amt', 'f_date', 'f_pur', 'f_prom'].filter((i) => $('#' + i)), i = order.indexOf(id);
    if (i < 0) return; ev.preventDefault();
    if (i === order.length - 1) { const b = $('[data-act="saveEntry"]'); if (b) saveEntry(b.dataset.id); } else $('#' + order[i + 1]).focus();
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
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { S.hiddenAt = Date.now(); return; }
  if (hasPin() && !S.locked && S.hiddenAt && Date.now() - S.hiddenAt > 30000) showLock();
  refresh(); R.tick();
});
if (window.matchMedia) { const mq = window.matchMedia('(prefers-color-scheme: dark)'); if (mq.addEventListener) mq.addEventListener('change', () => { if (S.settings.mode === 'auto') { applyTheme(); refresh(); } }); }
if (NATIVE) {
  CapApp.addListener('backButton', () => { if (S.locked) CapApp.exitApp(); else if (S.sheetOpen) closeSheet(); else if (O.closeSlips()) return; else if (S.user && S.tab !== 'home') { S.tab = 'home'; renderPage(); } else CapApp.exitApp(); });
  CapApp.getInfo().then((i) => { const v = $('#ver'); if (v) v.textContent = `${i.version} (${i.build})`; }).catch(() => {});
}
setLang(getLang());
applyTheme();
showLock();
renderRoot();
