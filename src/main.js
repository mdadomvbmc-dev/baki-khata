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

Chart.register(...registerables);

const LOGO = import.meta.env.BASE_URL + 'logo.png';
const GH_REPO = import.meta.env.VITE_GH_REPO || '';
const NATIVE = Capacitor.isNativePlatform();
const $ = (s) => document.querySelector(s);
const p2 = (n) => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`; };
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const loc = () => (getLang() === 'bn' ? 'bn-BD' : 'en-US');
const money = (n) => '৳' + Number(n || 0).toLocaleString(loc());
const digits = (s) => String(s || '').replace(/\D/g, '');
const sum = (a) => a.reduce((x, e) => x + (Number(e.amount) || 0), 0);
const custKey = (e) => digits(e.phone) || String(e.name || '').trim().toLowerCase();
const daysAgo = (d) => { const t0 = new Date(); t0.setHours(0, 0, 0, 0); return Math.max(0, Math.floor((t0 - new Date(d + 'T00:00:00')) / 864e5)); };
const fmtDate = (d) => (d ? new Date(d + 'T00:00:00').toLocaleDateString(loc(), { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const monthLabel = (m) => { const [y, mo] = m.split('-').map(Number); return new Date(y, mo - 1, 1).toLocaleDateString(loc(), { month: 'short', year: '2-digit' }); };
const shiftMonth = (m, k) => { const [y, mo] = m.split('-').map(Number); const d = new Date(y, mo - 1 + k, 1); return `${d.getFullYear()}-${p2(d.getMonth() + 1)}`; };
const intl = (p) => { const d = digits(p); if (d.startsWith('880')) return d; if (d.startsWith('0')) return '88' + d; if (d.length === 10 && d.startsWith('1')) return '880' + d; return d; };

const S = { user: null, ready: false, entries: [], settings: { shop: '', msg: '' }, tab: 'home', status: 'due', q: '', village: '', month: today().slice(0, 7), authMode: 'login', unsubs: [], charts: [], sheetOpen: false, rpPeriod: 'all', rpMonth: today().slice(0, 7) };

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
function openSheet(html) { S.sheetOpen = true; $('#sheet').innerHTML = `<div class="ov" data-act="close"><div class="sh">${html}</div></div>`; }
function closeSheet() { S.sheetOpen = false; $('#sheet').innerHTML = ''; }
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
  <button class="link" data-act="lang">${getLang() === 'bn' ? 'English' : 'বাংলা'}</button></div>`;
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
  root.innerHTML = `<header class="top"><img src="${LOGO}" alt=""><h1 id="shopname">${esc(S.settings.shop || t('app'))}</h1><span class="pill ${navigator.onLine ? '' : 'off'}" id="net">${navigator.onLine ? t('online') : t('offline')}</span></header>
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
function refresh() { if (!S.user) return; if (S.tab === 'list') renderResults(); else if (S.tab === 'home') { const y = window.scrollY; renderPage(); window.scrollTo(0, y); } }

/* ---------- dashboard ---------- */
function homeHTML() {
  const E = S.entries, due = E.filter((e) => e.status === 'due'), m = S.month;
  const mDue = due.filter((e) => e.date.startsWith(m));
  const agg = {};
  due.forEach((e) => { const k = custKey(e); (agg[k] = agg[k] || { name: e.name, amount: 0, oldest: e.date }); agg[k].amount += e.amount; if (e.date < agg[k].oldest) agg[k].oldest = e.date; });
  const top = Object.values(agg).sort((a, b) => b.amount - a.amount).slice(0, 5);
  const given = sum(E.filter((e) => e.date.startsWith(m)));
  const coll = sum(E.filter((e) => e.status === 'paid' && (e.paidDate || e.date).startsWith(m)));
  return `<div class="mrow"><label>${t('month')}</label><input type="month" id="mon" value="${m}"></div>
  <div class="grid">
   <div class="stat red"><small>${t('total_due')}</small><b>${money(sum(due))}</b></div>
   <div class="stat gold"><small>${t('due_cust')}</small><b>${Object.keys(agg).length.toLocaleString(loc())}</b></div>
   <div class="stat blue"><small>${t('given')}</small><b>${money(given)}</b></div>
   <div class="stat"><small>${t('collected')}</small><b>${money(coll)}</b></div></div>
  <div class="card"><h3>${t('month_due_n', { n: new Set(mDue.map(custKey)).size.toLocaleString(loc()) })}</h3><b style="font-size:20px;color:var(--red)">${money(sum(mDue))}</b></div>
  <div class="card"><h3>${t('chart_trend')}</h3><div class="chart"><canvas id="c1"></canvas></div></div>
  <div class="card"><h3>${t('chart_ratio')}</h3><div class="chart"><canvas id="c2"></canvas></div></div>
  <div class="card"><h3>${t('top_debtors')}</h3>${top.length ? top.map((c) => `<div class="kv" data-act="gotoq" data-q="${esc(c.name)}" style="cursor:pointer"><b>${esc(c.name)}</b><span><b style="color:var(--red)">${money(c.amount)}</b> · ${t('days', { n: daysAgo(c.oldest).toLocaleString(loc()) })}</span></div>`).join('') : `<div class="empty">${t('no_data')}</div>`}</div>`;
}
function drawCharts() {
  const E = S.entries, ms = [5, 4, 3, 2, 1, 0].map((i) => shiftMonth(S.month, -i));
  const c1 = $('#c1'), c2 = $('#c2'); if (!c1 || !c2) return;
  const opt = { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'bottom' } } };
  S.charts.push(new Chart(c1, { type: 'bar', data: { labels: ms.map(monthLabel), datasets: [
    { label: t('due'), data: ms.map((m) => sum(E.filter((e) => e.date.startsWith(m)))), backgroundColor: '#e8574d', borderRadius: 6 },
    { label: t('paid'), data: ms.map((m) => sum(E.filter((e) => e.status === 'paid' && (e.paidDate || e.date).startsWith(m)))), backgroundColor: '#1faa3b', borderRadius: 6 }] }, options: { ...opt, scales: { y: { beginAtZero: true } } } }));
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
  const q = S.q.trim().toLowerCase(), qd = digits(S.q);
  return S.entries.filter((e) => e.status === S.status && (!S.village || (e.village || '').trim() === S.village) &&
    (!q || e.name.toLowerCase().includes(q) || (qd && digits(e.phone).includes(qd)) || (e.village || '').toLowerCase().includes(q)))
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
  box.innerHTML = `<div class="bar"><span>${t('items', { n: L.length.toLocaleString(loc()) })}</span><b>${t('total')}: ${money(sum(L))}</b></div>` + (html || `<div class="empty">${t('no_data')}</div>`);
}

/* ---------- entry sheets ---------- */
const dl = (id, vals) => `<datalist id="${id}">${vals.map((v) => `<option value="${esc(v)}">`).join('')}</datalist>`;
function formSheet(e) {
  const names = [...new Set(S.entries.map((x) => x.name))], vills = [...new Set(S.entries.map((x) => (x.village || '').trim()).filter(Boolean))];
  openSheet(`<h2>${e ? t('edit') : t('add')}</h2>
  <div class="fld"><label>${t('name')}</label><input id="f_name" list="dn" autocomplete="off" value="${esc(e?.name)}"></div>${dl('dn', names)}
  <div class="row"><div class="fld"><label>${t('phone_opt')}</label><input id="f_phone" type="tel" inputmode="tel" value="${esc(e?.phone)}"></div>
  <div class="fld"><label>${t('village')}</label><input id="f_vil" list="dv" value="${esc(e?.village)}"></div>${dl('dv', vills)}</div>
  <div class="row"><div class="fld"><label>${t('amount')}</label><input id="f_amt" type="number" inputmode="decimal" min="0" step="any" value="${e ? e.amount : ''}"></div>
  <div class="fld"><label>${t('date')}</label><input id="f_date" type="date" value="${e?.date || today()}"></div></div>
  <div class="fld"><label>${t('purpose')}</label><input id="f_pur" value="${esc(e?.purpose)}"></div>
  <div class="fld"><label>${t('note')}</label><textarea id="f_note">${esc(e?.note)}</textarea></div>
  <div class="err" id="ferr"></div>
  <div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn" data-act="saveEntry" data-id="${esc(e?.id || '')}">${t('save')}</button></div>`);
  setTimeout(() => $('#f_name')?.focus(), 60);
}
function saveEntry(id) {
  const name = $('#f_name').value.trim(), amount = parseFloat($('#f_amt').value), err = $('#ferr');
  if (!name) { err.textContent = t('err_name'); return; }
  if (!(amount > 0)) { err.textContent = t('err_amount'); return; }
  const data = { name, phone: $('#f_phone').value.trim(), village: $('#f_vil').value.trim(), amount, purpose: $('#f_pur').value.trim(), note: $('#f_note').value.trim(), date: $('#f_date').value || today() };
  // Not awaited on purpose: offline writes resolve only after the server acknowledges them.
  if (id) updateDoc(entryDoc(id), data).catch(fail);
  else addDoc(entriesCol(), { ...data, status: 'due', createdAt: Date.now() }).catch(fail);
  closeSheet(); toast(t('saved'));
}
function fillMsg(e) {
  const total = sum(S.entries.filter((x) => x.status === 'due' && custKey(x) === custKey(e)));
  const tpl = S.settings.msg || t('defmsg');
  const vars = { name: e.name, amount: e.amount, total, days: daysAgo(e.date), shop: S.settings.shop || t('app') };
  return Object.keys(vars).reduce((s, k) => s.split('{' + k + '}').join(vars[k]), tpl);
}
function detailSheet(e) {
  const ph = digits(e.phone), dis = ph ? '' : 'disabled';
  openSheet(`<h2>${esc(e.name)}</h2><div class="big">${money(e.amount)}</div>
  ${e.phone ? `<div class="kv"><span>${t('phone')}</span><b>${esc(e.phone)}</b></div>` : ''}${e.village ? `<div class="kv"><span>${t('village')}</span><b>${esc(e.village)}</b></div>` : ''}${e.purpose ? `<div class="kv"><span>${t('purpose')}</span><b>${esc(e.purpose)}</b></div>` : ''}
  <div class="kv"><span>${t('date')}</span><b>${fmtDate(e.date)}${e.status === 'due' ? ' · ' + t('days', { n: daysAgo(e.date).toLocaleString(loc()) }) : ''}</b></div>${e.note ? `<div class="kv"><span>${t('note')}</span><b>${esc(e.note)}</b></div>` : ''}
  <div class="fld" style="margin-top:12px"><label>${t('message')}</label><textarea id="msg">${esc(fillMsg(e))}</textarea></div>
  <div class="row" style="margin-bottom:8px"><button class="btn wa" ${dis} data-act="wa" data-id="${esc(e.id)}">${t('whatsapp')}</button><button class="btn" ${dis} data-act="sms" data-id="${esc(e.id)}">${t('sms')}</button><button class="btn gold" ${dis} data-act="call" data-id="${esc(e.id)}">${t('call')}</button><button class="btn sec" data-act="copy">${t('copy')}</button></div>
  <div class="row"><button class="btn ${e.status === 'due' ? '' : 'sec'}" data-act="togglePaid" data-id="${esc(e.id)}">${e.status === 'due' ? t('mark_paid') : t('undo_paid')}</button><button class="btn sec" data-act="editEntry" data-id="${esc(e.id)}">${t('edit')}</button><button class="btn red" data-act="delEntry" data-id="${esc(e.id)}">${t('delete')}</button></div>`);
}

/* ---------- report ---------- */
function reportHTML() {
  return `<div class="card"><h3>${t('report_title')}</h3>
  <div class="fld"><label>${t('rp_period')}</label><select id="rp"><option value="all" ${S.rpPeriod === 'all' ? 'selected' : ''}>${t('rp_all')}</option><option value="month" ${S.rpPeriod === 'month' ? 'selected' : ''}>${t('rp_month')}</option></select></div>
  <div class="fld" id="rmw" style="display:${S.rpPeriod === 'month' ? 'block' : 'none'}"><input type="month" id="rm" value="${S.rpMonth}"></div>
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
  const listPage = (title, list, off, paid, total) => `<h2>${title}</h2><table><tr><th>${t('sr')}</th><th>${t('name')}</th><th>${t('phone')}</th><th>${t('village')}</th><th>${t('since')}</th>${paid ? '' : `<th class="r">${t('days', { n: '' }).trim() || ''}</th>`}<th class="r">${t('amount')}</th></tr>${list.length ? rows(list, paid, off) : `<tr><td colspan="7" style="text-align:center;padding:30px">${t('no_data')}</td></tr>`}</table>${total != null ? `<div class="tot">${t('total')}: ${money(total)}</div>` : ''}`;
  const pages = [];
  // page 1: summary
  const months = [...new Set(E.flatMap((e) => [e.date.slice(0, 7), e.status === 'paid' ? (e.paidDate || e.date).slice(0, 7) : null]).filter(Boolean))].sort().reverse().slice(0, 12);
  pages.push(`<h2>${t('summary')}</h2><div class="boxes">
   <div class="bx"><small>${t('total_due')}</small><b>${money(sum(dueL))}</b></div><div class="bx"><small>${t('paid_total')}</small><b>${money(sum(paidL))}</b></div>
   <div class="bx"><small>${t('due_cust')}</small><b>${N(new Set(dueL.map(custKey)).size)}</b></div><div class="bx"><small>${t('entries_n')}</small><b>${N(dueL.length + paidL.length)}</b></div></div>
   <h2>${t('chart_trend').split('(')[0].trim()}</h2><table><tr><th>${t('month')}</th><th class="r">${t('due_amt')}</th><th class="r">${t('paid_amt')}</th><th class="r">${t('due_cust')}</th></tr>${months.map((mm) => `<tr><td>${monthLabel(mm)}</td><td class="r">${money(sum(E.filter((e) => e.date.startsWith(mm))))}</td><td class="r">${money(sum(E.filter((e) => e.status === 'paid' && (e.paidDate || e.date).startsWith(mm))))}</td><td class="r">${N(new Set(E.filter((e) => e.status === 'due' && e.date.startsWith(mm)).map(custKey)).size)}</td></tr>`).join('') || `<tr><td colspan="4" style="text-align:center;padding:20px">${t('no_data')}</td></tr>`}</table>`);
  chunk(dueL, 22).forEach((c, i, a) => pages.push(listPage(t('due_list'), c, i * 22, false, i === a.length - 1 ? sum(dueL) : null)));
  chunk(paidL, 22).forEach((c, i, a) => pages.push(listPage(t('paid_list'), c, i * 22, true, i === a.length - 1 ? sum(paidL) : null)));
  // last page: villages + aging
  const vm = {};
  dueL.forEach((e) => { const v = (e.village || '').trim() || t('no_village'); (vm[v] = vm[v] || { c: new Set(), d: 0, p: 0 }).c.add(custKey(e)); vm[v].d += e.amount; });
  paidL.forEach((e) => { const v = (e.village || '').trim() || t('no_village'); (vm[v] = vm[v] || { c: new Set(), d: 0, p: 0 }).p += e.amount; });
  const age = [[0, 7, 'd0_7'], [8, 30, 'd8_30'], [31, 90, 'd31_90'], [91, 1e9, 'd90p']].map(([a, b, k]) => { const L = dueL.filter((e) => { const n = daysAgo(e.date); return n >= a && n <= b; }); return `<tr><td>${t(k)}</td><td class="r">${N(L.length)}</td><td class="r">${money(sum(L))}</td></tr>`; }).join('');
  pages.push(`<h2>${t('village_wise')}</h2><table><tr><th>${t('village')}</th><th class="r">${t('customers')}</th><th class="r">${t('due_amt')}</th><th class="r">${t('paid_amt')}</th></tr>${Object.entries(vm).sort((a, b) => b[1].d - a[1].d).slice(0, 18).map(([v, x]) => `<tr><td>${esc(v)}</td><td class="r">${N(x.c.size)}</td><td class="r">${money(x.d)}</td><td class="r">${money(x.p)}</td></tr>`).join('') || `<tr><td colspan="4" style="text-align:center;padding:20px">${t('no_data')}</td></tr>`}</table>
   <h2>${t('aging')}</h2><table><tr><th>${t('period')}</th><th class="r">${t('entries_n')}</th><th class="r">${t('due_amt')}</th></tr>${age}</table>`);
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
  <div class="card"><div class="kv"><span>${t('version')}</span><b id="ver">1.0</b></div><div class="row" style="margin-top:10px"><button class="btn sec" data-act="checkupdate">${t('update_check')}</button><button class="btn red" data-act="logout">${t('logout')}</button></div><p style="color:var(--mut);font-size:12px">${esc(S.user.email || '')}</p></div>`;
}
async function backup() {
  const data = { app: 'baki-khata', version: 1, exportedAt: new Date().toISOString(), settings: S.settings, entries: S.entries };
  await saveBlob(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `baki-khata-backup-${today()}.json`);
}
async function restore(file) {
  try {
    const j = JSON.parse(await file.text());
    if (j.app !== 'baki-khata' || !Array.isArray(j.entries)) throw new Error('bad');
    if (!window.confirm(t('restore_confirm', { n: j.entries.length }))) return;
    for (let i = 0; i < j.entries.length; i += 400) {
      const b = writeBatch(db);
      j.entries.slice(i, i + 400).forEach((e) => { const { id, ...rest } = e; b.set(id ? entryDoc(String(id)) : doc(entriesCol()), rest); });
      b.commit().catch(fail); // not awaited: resolves only when online
    }
    if (j.settings) setDoc(settingsDoc(), { shop: j.settings.shop || '', msg: j.settings.msg || '' }, { merge: true }).catch(fail);
    toast(t('restore_ok', { n: j.entries.length }));
  } catch { toast(t('restore_bad')); }
}
async function checkUpdate(manual) {
  if (!NATIVE || !GH_REPO) { if (manual) toast(t('native_only')); return; }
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

/* ---------- events ---------- */
document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act, id = el.dataset.id, ent = id ? S.entries.find((x) => x.id === id) : null;
  if (act === 'close' && el.classList.contains('ov') && ev.target !== el) return;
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
    case 'delEntry': if (ent && window.confirm(t('confirm_del'))) { deleteDoc(entryDoc(id)).catch(fail); closeSheet(); toast(t('deleted')); } break;
    case 'togglePaid': if (ent) { updateDoc(entryDoc(id), ent.status === 'due' ? { status: 'paid', paidDate: today() } : { status: 'due', paidDate: '' }).catch(fail); closeSheet(); toast(t('saved')); } break;
    case 'wa': if (ent) go(`https://wa.me/${intl(ent.phone)}?text=${encodeURIComponent($('#msg').value)}`); break;
    case 'sms': if (ent) go(`sms:${digits(ent.phone)}?body=${encodeURIComponent($('#msg').value)}`); break;
    case 'call': if (ent) go(`tel:${digits(ent.phone)}`); break;
    case 'copy': { const v = $('#msg').value; (navigator.clipboard ? navigator.clipboard.writeText(v) : Promise.reject()).catch(() => { const m = $('#msg'); m.select(); document.execCommand('copy'); }).finally(() => toast(t('copied'))); break; }
    case 'pdf': makePdf().catch(fail); break;
    case 'saveSettings': setDoc(settingsDoc(), { shop: $('#s_shop').value.trim(), msg: $('#s_msg').value.trim() }, { merge: true }).catch(fail); toast(t('saved')); break;
    case 'backup': backup().catch(fail); break;
    case 'restorePick': $('#rf').click(); break;
    case 'checkupdate': checkUpdate(true); break;
    case 'install': installUpdate(el.dataset.url); break;
    case 'logout': signOut(auth); break;
    default: break;
  }
});
document.addEventListener('input', (ev) => {
  const id = ev.target.id;
  if (id === 'q') { S.q = ev.target.value; renderResults(); }
  else if (id === 'f_name') { // auto-fill phone/village from an existing customer with the same name
    const m = S.entries.find((x) => x.name.trim().toLowerCase() === ev.target.value.trim().toLowerCase());
    if (m) { if (!$('#f_phone').value) $('#f_phone').value = m.phone || ''; if (!$('#f_vil').value) $('#f_vil').value = m.village || ''; }
  }
});
document.addEventListener('change', (ev) => {
  const id = ev.target.id;
  if (id === 'vil') { S.village = ev.target.value; renderResults(); }
  else if (id === 'mon') { if (ev.target.value) { S.month = ev.target.value; renderPage(); } }
  else if (id === 'rp') { S.rpPeriod = ev.target.value; $('#rmw').style.display = S.rpPeriod === 'month' ? 'block' : 'none'; }
  else if (id === 'rm') { if (ev.target.value) S.rpMonth = ev.target.value; }
  else if (id === 'rf') { const f = ev.target.files[0]; if (f) restore(f); ev.target.value = ''; }
});
document.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.id === 'pw') doAuth(S.authMode); });
const netUpdate = () => { const n = $('#net'); if (n) { n.textContent = navigator.onLine ? t('online') : t('offline'); n.classList.toggle('off', !navigator.onLine); } };
window.addEventListener('online', netUpdate); window.addEventListener('offline', netUpdate);
document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
if (NATIVE) {
  CapApp.addListener('backButton', () => { if (S.sheetOpen) closeSheet(); else if (S.user && S.tab !== 'home') { S.tab = 'home'; renderPage(); } else CapApp.exitApp(); });
  CapApp.getInfo().then((i) => { const v = $('#ver'); if (v) v.textContent = `${i.version} (${i.build})`; }).catch(() => {});
}
setLang(getLang());
renderRoot();
