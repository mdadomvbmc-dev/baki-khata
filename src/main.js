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
import { bnToEn, digits, parseAmount, normName, cleanName, cleanPhone, intl, makeKeyer } from './util.js';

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
// Same phone = same customer; a no-phone entry joins its customer only when the name has exactly one phone.
let _kEntries = null, _kFn = null;
const custKey = (e) => { if (_kEntries !== S.entries) { _kEntries = S.entries; _kFn = makeKeyer(S.entries); } return _kFn(e); };
const daysAgo = (d) => { const t0 = new Date(); t0.setHours(0, 0, 0, 0); return Math.max(0, Math.floor((t0 - new Date(d + 'T00:00:00')) / 864e5)); };
const fmtDate = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const monthLabel = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString(loc(), { month: 'short', year: '2-digit' }); };
const shiftMonth = (m, k) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}`; };

const S = { user: null, ready: false, entries: [], settings: { shop: '', msg: '' }, tab: 'home', status: 'due', q: '', village: '', month: today().slice(0, 7), authMode: 'login', unsubs: [], charts: [], sheetOpen: false, rpPeriod: 'all', rpMonth: today().slice(0, 7), ins: null, reg: null, sugAll: false, sugList: [], payId: '' };

const ICONS = {
  home: '<path d="M3 11l9-8 9 8v9a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  report: '<path d="M6 2h9l5 5v15H6z"/><path d="M14 2v6h6M9 13h8M9 17h8"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M19.1 4.9L17 7M7 17l-2.1 2.1"/>',
  plus: '<path d="M12 5v14M5 12h14"/>'
};
const ico = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[n]}</svg>`;

/* ---------- helpers: toast, sheet, files, links ---------- */
let toastTimer;
function toast(msg) { const el = $('#toast'); el.textContent = msg; el.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('on'), 2400); }
// modal = true: tapping outside does NOT close it (forms must not lose typed data by accident)
function openSheet(html, modal) { S.sheetOpen = true; $('#sheet').innerHTML = `<div class="ov"${modal ? '' : ' data-act="close"'}><div class="sh" role="dialog" aria-modal="true">${html}</div></div>`; }
function closeSheet() { S.sheetOpen = false; S.sugAll = false; S.sugList = []; S.payId = ''; $('#sheet').innerHTML = ''; }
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
const settingsDoc = () => doc(db, 'users', S.user.uid, 'meta', 'settings');
const fail = (e) => toast(e && e.message ? e.message : String(e));

function subscribe(uid) {
  unsubscribeAll();
  S.unsubs.push(onSnapshot(collection(db, 'users', uid, 'entries'), (snap) => {
    S.entries = snap.docs.map((d) => { const v = d.data(); return { ...v, id: d.id, amount: Number(v.amount) || 0, date: v.date || today(), name: v.name || '', status: v.status === 'paid' ? 'paid' : 'due' }; });
    refresh();
  }, fail));
  S.unsubs.push(onSnapshot(doc(db, 'users', uid, 'meta', 'settings'), (snap) => {
    S.settings = { shop: '', msg: '', ...(snap.data() || {}) };
    const h = $('#shopname'); if (h) h.textContent = S.settings.shop || t('app');
  }, fail));
}
function unsubscribeAll() { S.unsubs.forEach((u) => u()); S.unsubs = []; }

/* ---------- auth ---------- */
onAuthStateChanged(auth, (u) => {
  S.user = u; S.ready = true;
  if (u) { subscribe(u.uid); setTimeout(() => checkUpdate(false), 2500); } else { unsubscribeAll(); S.entries = []; S.settings = { shop: '', msg: '' }; closeSheet(); }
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
  const tabs = [['home', 'nav_home'], ['list', 'nav_list'], ['report', 'nav_report'], ['settings', 'nav_settings']];
  root.innerHTML = `<header class="top"><img src="${LOGO}" alt=""><h1 id="shopname">${esc(S.settings.shop || t('app'))}</h1><span id="insSlot">${installPillHTML()}</span><span class="pill ${navigator.onLine ? '' : 'off'}" id="net">${navigator.onLine ? t('online') : t('offline')}</span></header>
  <main id="page"></main>
  <button class="fab" data-act="add" aria-label="${t('add')}">${ico('plus')}</button>
  <nav class="nav"><div>${tabs.map(([k, l]) => `<button data-act="tab" data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${ico(k === 'home' ? 'home' : k === 'list' ? 'list' : k === 'report' ? 'report' : 'gear')}${t(l)}</button>`).join('')}</div></nav>`;
  renderPage();
}
function renderPage() {
  S.charts.forEach((c) => c.destroy()); S.charts = [];
  const p = $('#page'); if (!p) return;
  document.querySelectorAll('.nav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  if (S.tab === 'home') { p.innerHTML = homeHTML(); drawCharts(); }
  else if (S.tab === 'list') { p.innerHTML = listHTML(); renderResults(); }
  else if (S.tab === 'report') p.innerHTML = reportHTML();
  else p.innerHTML = settingsHTML();
  window.scrollTo(0, 0);
}
function refresh() {
  if (!S.user) return;
  if (S.tab === 'list') renderResults();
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
function formSheet(e) {
  const hasCust = S.entries.length > 0;
  openSheet(`<h2>${e ? t('edit') : t('add')}</h2>
  <div class="fld"><label>${t('name')}</label><div class="inl"><input id="f_name" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="next" value="${esc(e?.name)}">${hasCust ? `<button type="button" class="btn sec" id="sug_tg" data-act="allnames" title="${t('all_names')}" aria-label="${t('all_names')}">▾</button>` : ''}</div></div><div class="sug" id="sug_n"></div>
  <div class="row"><div class="fld"><label>${t('phone_opt')}</label><input id="f_phone" type="tel" inputmode="tel" autocomplete="off" enterkeyhint="next" value="${esc(e?.phone)}"></div>
  <div class="fld"><label>${t('village')}</label><input id="f_vil" autocomplete="off" enterkeyhint="next" value="${esc(e?.village)}"></div></div><div class="sug" id="sug_v"></div>
  <div class="row"><div class="fld"><label>${t('amount')}</label><input id="f_amt" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next" value="${e ? e.amount : ''}"><div class="hint" id="amt_hint"></div></div>
  <div class="fld"><label>${t('date')}</label><input id="f_date" type="date" value="${e?.date || today()}"></div></div>
  <div class="fld"><label>${t('purpose')}</label><input id="f_pur" autocomplete="off" enterkeyhint="done" value="${esc(e?.purpose)}"></div>
  <div class="fld"><label>${t('note')}</label><textarea id="f_note">${esc(e?.note)}</textarea></div>
  <div class="err" id="ferr"></div>
  <div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn" data-act="saveEntry" data-id="${esc(e?.id || '')}">${t('save')}</button></div>`, true);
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
  const L = custDues(e), total = sum(L), oldest = L.reduce((a, x) => (x.date < a ? x.date : a), L[0] ? L[0].date : e.date);
  const tpl = S.settings.msg || t('defmsg');
  const N = (n) => Number(n).toLocaleString(loc());
  const vars = { name: e.name, amount: N(e.amount), total: N(total), days: daysAgo(oldest), shop: S.settings.shop || t('app') };
  return tpl.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));
}
function detailSheet(e) {
  const ph = digits(e.phone), dis = ph ? '' : 'disabled', due = e.status === 'due';
  const tot = sum(custDues(e));
  openSheet(`<h2>${esc(e.name)}</h2><div class="big">${money(e.amount)}</div>
  ${e.phone ? `<div class="kv"><span>${t('phone')}</span><b>${esc(e.phone)}</b></div>` : ''}${e.village ? `<div class="kv"><span>${t('village')}</span><b>${esc(e.village)}</b></div>` : ''}${e.purpose ? `<div class="kv"><span>${t('purpose')}</span><b>${esc(e.purpose)}</b></div>` : ''}
  <div class="kv"><span>${t('date')}</span><b>${fmtDate(e.date)}${due ? ' · ' + t('days', { n: daysAgo(e.date).toLocaleString(loc()) }) : ''}</b></div>${e.note ? `<div class="kv"><span>${t('note')}</span><b>${esc(e.note)}</b></div>` : ''}
  ${due && Math.abs(tot - e.amount) > 0.004 ? `<div class="kv"><span>${t('cust_total')}</span><b style="color:var(--red)">${money(tot)}</b></div>` : ''}
  ${due ? `<div class="fld" style="margin-top:12px"><label>${t('message')}</label><textarea id="msg">${esc(fillMsg(e))}</textarea></div>
  <div class="row" style="margin-bottom:8px"><button class="btn wa" ${dis} data-act="wa" data-id="${esc(e.id)}">${t('whatsapp')}</button><button class="btn" ${dis} data-act="sms" data-id="${esc(e.id)}">${t('sms')}</button><button class="btn gold" ${dis} data-act="call" data-id="${esc(e.id)}">${t('call')}</button><button class="btn sec" data-act="copy">${t('copy')}</button></div>` : '<div style="height:12px"></div>'}
  <div class="row" style="margin-bottom:8px"><button class="btn" data-act="togglePaid" data-id="${esc(e.id)}">${due ? t('mark_paid') : t('undo_paid')}</button>${due ? `<button class="btn gold" data-act="paySheet" data-id="${esc(e.id)}">${t('part_pay')}</button>` : ''}</div>
  <div class="row"><button class="btn sec" data-act="editEntry" data-id="${esc(e.id)}">${t('edit')}</button><button class="btn red" data-act="delEntry" data-id="${esc(e.id)}">${t('delete')}</button></div>`);
}
function paySheet(e) {
  S.payId = e.id;
  openSheet(`<h2>${t('part_pay')}</h2><div class="kv"><span>${esc(e.name)}</span><b>${money(e.amount)}</b></div>
  <div class="fld" style="margin-top:12px"><label>${t('pay_amt')}</label><input id="p_amt" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done"></div>
  <div class="hint" id="p_hint"></div><div class="err" id="perr"></div>
  <p style="color:var(--mut);font-size:12px;margin:4px 0 12px">${t('pay_full_hint')}</p>
  <div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn" data-act="doPay">${t('pay_ok')}</button></div>`, true);
  setTimeout(() => $('#p_amt')?.focus(), 60);
}
function doPay() {
  const e = S.entries.find((x) => x.id === S.payId), err = $('#perr'); if (!e) { closeSheet(); return; }
  const a = parseAmount($('#p_amt').value);
  if (!(a > 0)) { err.textContent = t('err_amount'); return; }
  if (a > e.amount + 0.004) { err.textContent = t('err_over'); return; }
  if (a >= e.amount - 0.004) updateDoc(entryDoc(e.id), { status: 'paid', paidDate: today() }).catch(fail);
  else {
    // split: the received part becomes a paid entry (same date), the rest stays due
    const b = writeBatch(db);
    b.update(entryDoc(e.id), { amount: Math.round((e.amount - a) * 100) / 100 });
    b.set(doc(entriesCol()), { name: e.name, phone: e.phone || '', village: e.village || '', purpose: e.purpose || '', note: e.note || '', amount: a, date: e.date, status: 'paid', paidDate: today(), createdAt: Date.now(), part: true });
    b.commit().catch(fail);
  }
  closeSheet(); toast(t('part_paid_toast'));
}

/* ---------- report ---------- */
function reportHTML() {
  return `<div class="card"><h3>${t('report_title')}</h3>
  <div class="fld"><label>${t('rp_period')}</label><select id="rp"><option value="all" ${S.rpPeriod === 'all' ? 'selected' : ''}>${t('rp_all')}</option><option value="month" ${S.rpPeriod === 'month' ? 'selected' : ''}>${t('rp_month')}</option></select></div>
  <div class="fld" id="rmw" style="display:${S.rpPeriod === 'month' ? 'block' : 'none'}">${monthPicker('rm', S.rpMonth)}</div>
  <p style="color:var(--mut);font-size:13px">${t('rp_hint')}</p><button class="btn full" data-act="pdf">${t('rp_make')}</button></div>`;
}
function buildReport() {
  const E = S.entries, all = S.rpPeriod === 'all', m = S.rpMonth, shop = S.settings.shop || t('app');
  const inM = (d) => all || (d || '').startsWith(m);
  const dueL = E.filter((e) => e.status === 'due' && inM(e.date)).sort((a, b) => (a.date < b.date ? -1 : 1));
  const paidL = E.filter((e) => e.status === 'paid' && inM(e.paidDate || e.date)).sort((a, b) => ((b.paidDate || b.date) < (a.paidDate || a.date) ? -1 : 1));
  const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o.length ? o : [[]]; };
  const N = (x) => Number(x).toLocaleString(loc());
  const rows = (list, paid, off) => list.map((e, i) => `<tr><td>${N(off + i + 1)}</td><td>${esc(e.name)}</td><td>${esc(e.phone)}</td><td>${esc(e.village)}</td><td>${fmtDate(paid ? (e.paidDate || e.date) : e.date)}</td>${paid ? '' : `<td class="r">${N(daysAgo(e.date))}</td>`}<td class="r">${money(e.amount)}</td></tr>`).join('');
  const cg = (w) => `<colgroup>${w.map((x) => `<col style="width:${x}%">`).join('')}</colgroup>`;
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
  return pages.map((b, i) => `<div class="hd"><h1>${esc(shop)}</h1><div>${t('report_title')} · ${sub}<br>${t('generated')}: ${fmtDate(today())}</div></div>${b}<div class="ft"><span>${t('app')}</span><span>${t('page')} ${N(i + 1)} / ${N(pages.length)}</span></div>`);
}
async function makePdf() {
  toast(t('rp_busy'));
  const [{ jsPDF }, { default: html2canvas }] = await Promise.all([import('jspdf'), import('html2canvas')]);
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;width:794px';
  host.innerHTML = buildReport().map((p) => `<div class="rp">${p}</div>`).join('');
  document.body.appendChild(host);
  try {
    void host.offsetHeight; // force layout so the fonts start loading
    await Promise.all(['400', '600', '700'].map((w) => document.fonts.load(`${w} 14px "Hind Siliguri"`, 'বাকি খাতা অআকখ ০১২৩ 0123 ABC').catch(() => {})));
    await document.fonts.ready;
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    const els = host.querySelectorAll('.rp');
    for (let i = 0; i < els.length; i++) {
      const c = await html2canvas(els[i], { scale: 2, backgroundColor: '#ffffff' });
      if (i) pdf.addPage();
      pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 210, 297);
    }
    await saveBlob(pdf.output('blob'), `baki-khata-report-${today()}.pdf`);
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
  const data = { app: 'baki-khata', version: 1, exportedAt: new Date().toISOString(), settings: S.settings, entries: S.entries };
  await saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `baki-khata-backup-${today()}.json`);
}
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
function cleanEntry(e) {
  if (!e || typeof e !== 'object') return null;
  const name = cleanName(e.name), amount = parseAmount(String(e.amount ?? ''));
  if (!name || !(amount > 0) || amount > 1e9) return null;
  const paid = e.status === 'paid', date = isDate(e.date) ? e.date : today();
  const o = { name, phone: cleanPhone(e.phone), village: cleanName(e.village), amount, purpose: cleanName(e.purpose), note: String(e.note ?? '').trim(), date, status: paid ? 'paid' : 'due', paidDate: paid ? (isDate(e.paidDate) ? e.paidDate : date) : '', createdAt: Number(e.createdAt) || Date.now() };
  if (e.part === true) o.part = true;
  const id = /^[A-Za-z0-9_-]{1,100}$/.test(String(e.id ?? '')) ? String(e.id) : '';
  return { id, o };
}
async function restore(file) {
  try {
    const j = JSON.parse(await file.text());
    if (j.app !== 'baki-khata' || !Array.isArray(j.entries)) throw new Error('bad');
    const good = j.entries.map(cleanEntry).filter(Boolean), skipped = j.entries.length - good.length;
    if (!good.length) throw new Error('empty');
    if (!window.confirm(t('restore_confirm', { n: good.length }))) return;
    for (let i = 0; i < good.length; i += 400) {
      const b = writeBatch(db);
      good.slice(i, i + 400).forEach(({ id, o }) => b.set(id ? entryDoc(id) : doc(entriesCol()), o));
      b.commit().catch(fail); // not awaited: resolves only when online
    }
    if (j.settings) setDoc(settingsDoc(), { shop: cleanName(j.settings.shop), msg: String(j.settings.msg || '').trim() }, { merge: true }).catch(fail);
    toast(t('restore_ok', { n: good.length }) + (skipped ? ' · ' + t('restore_skipped', { n: skipped }) : ''));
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
  const act = el.dataset.act, id = el.dataset.id, ent = id ? S.entries.find((x) => x.id === id) : null;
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
    case 'pickCust': { const c = S.sugList[Number(el.dataset.i)]; if (c) { $('#f_name').value = c.name; $('#f_phone').value = c.phone || ''; $('#f_vil').value = c.village || ''; S.sugAll = false; renderSugName(); renderSugVil(); $('#f_amt').focus(); } break; }
    case 'pickVil': $('#f_vil').value = el.dataset.v; renderSugVil(); $('#f_amt').focus(); break;
    case 'paySheet': if (ent) paySheet(ent); break;
    case 'doPay': doPay(); break;
    case 'install_pwa': doInstall(); break;
    case 'reloadApp': window.location.reload(); break;
    case 'delEntry': if (ent && window.confirm(t('confirm_del'))) { deleteDoc(entryDoc(id)).catch(fail); closeSheet(); toast(t('deleted')); } break;
    case 'togglePaid': if (ent) { updateDoc(entryDoc(id), ent.status === 'due' ? { status: 'paid', paidDate: today() } : { status: 'due', paidDate: '' }).catch(fail); closeSheet(); toast(t('saved')); } break;
    case 'wa': if (ent) go(`https://wa.me/${intl(ent.phone)}?text=${encodeURIComponent($('#msg').value)}`); break;
    case 'sms': if (ent) go(`sms:${digits(ent.phone)}?body=${encodeURIComponent($('#msg').value)}`); break;
    case 'call': if (ent) go(`tel:${digits(ent.phone)}`); break;
    case 'copy': { const v = $('#msg').value; (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).catch(() => { const m = $('#msg'); m.select(); document.execCommand('copy'); }).finally(() => toast(t('copied'))); break; }
    case 'pdf': makePdf().catch(fail); break;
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
  if (ev.isComposing) return; // don't touch text while a Bangla keyboard is still composing
  if (id === 'f_amt') { fixDigits(el); amtHint('f_amt', 'amt_hint'); }
  else if (id === 'p_amt') { fixDigits(el); const e = S.entries.find((x) => x.id === S.payId); amtHint('p_amt', 'p_hint', e ? e.amount : 0); }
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
  else if (id === 'p_amt') { ev.preventDefault(); doPay(); }
  else if (el.tagName === 'INPUT' && el.closest('#sheet')) {
    const order = ['f_name', 'f_phone', 'f_vil', 'f_amt', 'f_date', 'f_pur'], i = order.indexOf(id);
    if (i < 0) return; ev.preventDefault();
    if (id === 'f_pur') { const b = $('[data-act="saveEntry"]'); if (b) saveEntry(b.dataset.id); } else $('#' + order[i + 1])?.focus();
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
