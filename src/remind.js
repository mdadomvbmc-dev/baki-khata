// Reminders: your own reminders (time, repeat, alarm) + automatic "promised to pay today" notices.
// Phone: scheduled Android notifications with an alarm sound (work with the app closed).
// Computer / browser: notification + looping alarm while the app (or its tab) is open.
import { collection, doc, addDoc, updateDoc, deleteDoc } from 'firebase/firestore';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { db } from './firebase.js';
import { cleanName, cleanPhone, digits, isDate, isId, isTime, round2, fillTpl } from './util.js';

export const REPEATS = ['none', 'daily', 'weekly', 'monthly'];
const MIN = 60000, CH_ALARM = 'baki_alarm_v1', CH_QUIET = 'baki_quiet_v1';

/* ---------- pure helpers (unit-tested in Node) ---------- */
/** Stable positive 31-bit id for a notification key. */
export function hashId(key) { let h = 2166136261; for (const c of String(key)) { h ^= c.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; } return (h % 2147483000) + 1; }
/** First occurrence of a repeating reminder strictly after `from` (a once-reminder has just one time). */
export function nextOccurrence(at, repeat, from) {
  if (repeat === 'none' || at > from) return at;
  const base = new Date(at);
  for (let n = 1; n < 6000; n++) {
    let d;
    if (repeat === 'daily') d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + n, base.getHours(), base.getMinutes());
    else if (repeat === 'weekly') d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + 7 * n, base.getHours(), base.getMinutes());
    else { const y = base.getFullYear(), m = base.getMonth() + n, last = new Date(y, m + 1, 0).getDate(); d = new Date(y, m, Math.min(base.getDate(), last), base.getHours(), base.getMinutes()); }
    if (d.getTime() > from) return d.getTime();
  }
  return at;
}
export const effAt = (r) => Math.max(r.at, r.snooze || 0);
export const isDue = (r, now) => !r.done && effAt(r) <= now;
/** What to write when a reminder is marked done: once -> done, repeating -> moves to its next time. */
export const completePatch = (r, now) => (r.repeat === 'none' ? { done: true, doneAt: now, snooze: 0 } : { at: nextOccurrence(r.at, r.repeat, Math.max(now, r.at)), snooze: 0, doneAt: now });
export const localTs = (dateStr, timeStr) => { const [y, m, d] = String(dateStr).split('-').map(Number), [hh, mm] = String(timeStr).split(':').map(Number); const x = new Date(y, m - 1, d, hh, mm); return [y, m, d, hh, mm].some((n) => !Number.isFinite(n)) || Number.isNaN(x.getTime()) ? NaN : x.getTime(); };
const ymd = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const hm = (ts) => { const d = new Date(ts); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
/**
 * Everything that should notify, in time order: [{ key, id, at, title, body, alarm, kind, remId? }].
 * Custom reminders: their next time(s); promise notices: one per promise date (at the daily time), listing the customers.
 */
export function buildPlan({ rems, entries, settings, now, past = 0, tx }) {
  const out = [];
  if (settings.remOn === 'off') return out;
  for (const r of rems) {
    if (r.done) continue;
    let at = effAt(r);
    const count = r.repeat === 'none' ? 1 : r.repeat === 'monthly' ? 6 : 8;
    for (let k = 0; k < count; k++) {
      if (at >= now - past) out.push({ key: `r:${r.id}:${at}`, id: hashId(`r:${r.id}:${at}`), at, title: r.title, body: [r.name, r.note].filter(Boolean).join(' — '), alarm: r.alarm, kind: 'rem', remId: r.id });
      if (r.repeat === 'none') break;
      at = nextOccurrence(r.at, r.repeat, at);
    }
  }
  if (settings.remPromise !== 'off') {
    const [hh, mm] = (isTime(settings.remTime) ? settings.remTime : '09:00').split(':').map(Number), byDay = new Map();
    for (const e of entries) if (e.status === 'due' && isDate(e.promise)) { const L = byDay.get(e.promise) || []; L.push(e); byDay.set(e.promise, L); }
    for (const [day, L] of byDay) {
      const at = localTs(day, `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`);
      if (!(at >= now - past) || at > now + 60 * 86400000) continue;
      const names = [...new Set(L.map((e) => e.name))], total = round2(L.reduce((a, e) => a + e.rem, 0));
      out.push({ key: `p:${day}`, id: hashId(`p:${day}`), at, title: fillTpl(tx.promTitle, { n: names.length }), body: fillTpl(tx.promBody, { names: names.slice(0, 4).join(', ') + (names.length > 4 ? '…' : ''), total: tx.money(total) }), alarm: true, kind: 'promise' });
    }
  }
  return out.sort((a, b) => a.at - b.at);
}

/* ---------- data shapes ---------- */
export function normRem(id, v) {
  const at = Number(v.at);
  return { ...v, id, title: v.title || '', note: v.note || '', name: v.name || '', phone: v.phone || '', at: Number.isFinite(at) ? at : Date.now(), snooze: Number(v.snooze) || 0, repeat: REPEATS.includes(v.repeat) ? v.repeat : 'none', alarm: v.alarm !== false, done: v.done === true };
}
export function cleanRem(e) {
  if (!e || typeof e !== 'object') return null;
  const title = cleanName(e.title), at = Number(e.at);
  if (!title || !Number.isFinite(at) || at < 0) return null;
  return { id: isId(e.id) ? String(e.id) : '', o: { title, note: String(e.note ?? '').trim(), at, snooze: Math.max(0, Number(e.snooze) || 0), repeat: REPEATS.includes(e.repeat) ? e.repeat : 'none', alarm: e.alarm !== false, done: e.done === true, name: cleanName(e.name), phone: cleanPhone(e.phone), createdAt: Number(e.createdAt) || Date.now() } };
}

export function initReminders(x) {
  const { S, $, esc, t, num, money, toast, fail, openSheet, closeSheet, ico, go, intl, custFieldsHTML, rerender, nloc } = x;
  const NATIVE = Capacitor.isNativePlatform();
  const remsCol = () => collection(db, 'users', S.user.uid, 'reminders');
  const remDoc = (id) => doc(db, 'users', S.user.uid, 'reminders', id);
  const fmtDT = (ts) => new Date(ts).toLocaleString(nloc(), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  const tx = () => ({ promTitle: t('r_n_prom_title'), promBody: t('r_n_prom_body'), money });
  const plan = (past = 0) => buildPlan({ rems: S.rems, entries: S.entries, settings: S.settings, now: Date.now(), past, tx: tx() });
  const patch = (r, p) => { Object.assign(r, p); updateDoc(remDoc(r.id), p).catch(fail); };

  /* ---------- alarm: modal + looping sound + notification ---------- */
  let ctxAudio = null, beepTimer = null, ringQ = [], ringing = null, tickTimer = null;
  const firedGet = () => { try { return JSON.parse(localStorage.getItem('bk_fired')) || {}; } catch { return {}; } };
  const firedSet = (m) => { try { localStorage.setItem('bk_fired', JSON.stringify(m)); } catch { /* ignore */ } };
  function unlockAudio() { try { if (!ctxAudio) ctxAudio = new (window.AudioContext || window.webkitAudioContext)(); if (ctxAudio.state === 'suspended') ctxAudio.resume(); } catch { /* no audio */ } }
  function beepOnce() {
    if (!ctxAudio) return;
    [[880, 0], [1175, 0.2], [880, 0.4], [1175, 0.6]].forEach(([f, d]) => {
      const o = ctxAudio.createOscillator(), g = ctxAudio.createGain(), s = ctxAudio.currentTime + d;
      o.type = 'sine'; o.frequency.value = f; g.gain.setValueAtTime(0.0001, s); g.gain.exponentialRampToValueAtTime(0.35, s + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, s + 0.17);
      o.connect(g); g.connect(ctxAudio.destination); o.start(s); o.stop(s + 0.18);
    });
    if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
  }
  const startSound = () => { unlockAudio(); stopSound(); beepOnce(); beepTimer = setInterval(beepOnce, 1800); };
  function stopSound() { if (beepTimer) clearInterval(beepTimer); beepTimer = null; if (navigator.vibrate) navigator.vibrate(0); }
  function webNotify(title, body, tag) {
    if (NATIVE || typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
    try { if (S.reg && S.reg.showNotification) S.reg.showNotification(title, { body, tag, icon: './icon-192.png', requireInteraction: true }); else new Notification(title, { body, tag, icon: './icon-192.png' }); } catch { /* ignore */ }
  }
  function ring(item) { ringQ.push(item); if (!ringing) nextRing(); }
  function nextRing() {
    ringing = ringQ.shift() || null;
    const box = $('#ring');
    if (!ringing || !box) { ringing = null; stopSound(); if (box) box.innerHTML = ''; updateBell(); return; }
    const it = ringing, r = it.remId ? S.rems.find((z) => z.id === it.remId) : null, ph = r ? digits(r.phone) : '';
    box.innerHTML = `<div class="ov"><div class="sh"><div class="ring"><div class="bell">⏰</div><h2>${esc(it.title)}</h2>${it.body ? `<p>${esc(it.body)}</p>` : ''}<small>${fmtDT(it.at)}</small></div>
    ${r ? `<div class="row" style="margin-top:14px"><button class="btn" data-act="r_done" data-id="${esc(r.id)}">✓ ${t('r_done')}</button><button class="btn gold" data-act="r_snooze" data-m="10" data-id="${esc(r.id)}">${t('r_snooze10')}</button><button class="btn gold" data-act="r_snooze" data-m="60" data-id="${esc(r.id)}">${t('r_snooze60')}</button></div>
    ${ph ? `<div class="row" style="margin-top:8px"><button class="btn sec" data-act="r_call" data-id="${esc(r.id)}">${ico('phone')} ${t('call')}</button><button class="btn wa" data-act="r_wa" data-id="${esc(r.id)}">${t('whatsapp')}</button></div>` : ''}`
      : `<div class="row" style="margin-top:14px"><button class="btn" data-act="r_goto" data-k="${it.kind}">${t('r_view')}</button></div>`}
    <div class="row" style="margin-top:8px"><button class="btn sec" data-act="r_stop">${t('r_stop')}</button></div></div></div>`;
    if (it.alarm) startSound(); else stopSound();
    webNotify(it.title, it.body, it.key);
    updateBell();
  }
  function tick() {
    if (!S.user || S.locked) return;
    const now = Date.now(), fired = firedGet();
    for (const p of plan(12 * 3600000)) {
      if (p.at > now || fired[p.key]) continue;
      fired[p.key] = now; ring(p);
    }
    for (const k of Object.keys(fired)) if (now - fired[k] > 3 * 86400000) delete fired[k];
    firedSet(fired);
    updateBell();
  }
  const dueCount = () => S.rems.filter((r) => isDue(r, Date.now())).length;
  function bellHTML() { const n = dueCount(); return `<button type="button" class="bellbtn" id="bell" data-act="r_open" aria-label="${esc(t('r_title'))}">🔔<i ${n ? '' : 'hidden'}>${num(n)}</i></button>`; }
  function updateBell() { const b = $('#bell'); if (!b) return; const n = dueCount(), i = b.querySelector('i'); i.textContent = num(n); i.hidden = !n; }

  /* ---------- permissions + scheduling on the phone ---------- */
  async function permState() {
    if (NATIVE) { try { return (await LocalNotifications.checkPermissions()).display; } catch { return 'denied'; } }
    return typeof Notification === 'undefined' ? 'unsupported' : Notification.permission === 'default' ? 'prompt' : Notification.permission;
  }
  async function askPermission() {
    unlockAudio();
    try {
      if (NATIVE) { const r = await LocalNotifications.requestPermissions(); if (r.display === 'granted') await ensureChannels(); return r.display; }
      if (typeof Notification === 'undefined') return 'unsupported';
      return (await Notification.requestPermission()) === 'default' ? 'prompt' : Notification.permission;
    } catch { return 'denied'; } finally { sync(); }
  }
  async function exactState() { if (!NATIVE) return 'granted'; try { return (await LocalNotifications.checkExactNotificationSetting()).exact_alarm; } catch { return 'granted'; } }
  let channelsOk = false;
  async function ensureChannels() {
    if (!NATIVE || channelsOk) return;
    try {
      await LocalNotifications.createChannel({ id: CH_ALARM, name: t('r_ch_alarm'), description: t('r_ch_alarm_d'), importance: 5, visibility: 1, sound: 'baki_alarm.wav', vibration: true, lights: true });
      await LocalNotifications.createChannel({ id: CH_QUIET, name: t('r_ch_quiet'), description: t('r_ch_quiet_d'), importance: 4, visibility: 1, vibration: true });
      channelsOk = true;
    } catch { /* channel API unavailable */ }
  }
  let syncing = false, again = false, syncT = null;
  async function syncNative() {
    if (!NATIVE || !S.user) return;
    if (syncing) { again = true; return; }
    syncing = true;
    try {
      if ((await permState()) !== 'granted') return;
      await ensureChannels();
      const pend = await LocalNotifications.getPending();
      if (pend.notifications.length) await LocalNotifications.cancel({ notifications: pend.notifications.map((n) => ({ id: n.id })) });
      const list = plan().filter((p) => p.at > Date.now() + 3000).slice(0, 60);
      if (list.length) await LocalNotifications.schedule({ notifications: list.map((p) => ({ id: p.id, title: p.title, body: p.body || ' ', schedule: { at: new Date(p.at), allowWhileIdle: true }, channelId: p.alarm ? CH_ALARM : CH_QUIET, extra: { kind: p.kind } })) });
    } catch { /* scheduling is best effort */ } finally { syncing = false; if (again) { again = false; sync(); } }
  }
  function sync() { clearTimeout(syncT); syncT = setTimeout(syncNative, 1500); }
  async function clearNative() { if (!NATIVE) return; try { const p = await LocalNotifications.getPending(); if (p.notifications.length) await LocalNotifications.cancel({ notifications: p.notifications.map((n) => ({ id: n.id })) }); } catch { /* ignore */ } }
  function start() {
    unlockAudio(); clearInterval(tickTimer); tickTimer = setInterval(tick, 15000); setTimeout(tick, 800); sync();
    if (NATIVE && !start.bound) {
      start.bound = true;
      LocalNotifications.addListener('localNotificationActionPerformed', (e) => { const k = e.notification && e.notification.extra && e.notification.extra.kind; S.tab = k === 'promise' ? 'list' : 'remind'; if (S.user) { if (k === 'promise') { S.status = 'due'; S.group = false; } rerender(true); } }).catch(() => {});
      LocalNotifications.addListener('localNotificationReceived', () => setTimeout(tick, 300)).catch(() => {});
    }
  }
  function stop() { clearInterval(tickTimer); tickTimer = null; ringQ = []; ringing = null; stopSound(); clearNative(); }

  /* ---------- pages ---------- */
  const repLbl = (r) => (r.repeat === 'none' ? '' : `<span class="bd ok">${t('r_rep_' + r.repeat)}</span>`);
  function pageHTML() {
    const now = Date.now(), open = S.rems.filter((r) => !r.done), done = S.rems.filter((r) => r.done).sort((a, b) => (b.doneAt || 0) - (a.doneAt || 0)).slice(0, 30);
    const now_ = open.filter((r) => isDue(r, now)).sort((a, b) => effAt(a) - effAt(b)), up = open.filter((r) => !isDue(r, now)).sort((a, b) => effAt(a) - effAt(b));
    const row = (r, cls) => `<div class="it ${cls}" data-act="r_open_one" data-id="${esc(r.id)}"><div class="av">${r.alarm ? '⏰' : '🔔'}</div><div class="mid"><b>${esc(r.title)}</b><small>${esc([r.name, r.note].filter(Boolean).join(' • ') || ' ')}</small></div><div class="rt"><b style="font-size:.85rem">${fmtDT(effAt(r))}</b>${repLbl(r)}</div></div>`;
    const head = `<div class="seg"><button data-act="r_tab" data-s="open" class="${S.remTab === 'open' ? 'on' : ''}">${t('r_open')} (${num(open.length)})</button><button data-act="r_tab" data-s="done" class="${S.remTab === 'done' ? 'on' : ''}">${t('r_done_tab')}</button></div>`;
    const banner = `<div id="r_banner"></div>`;
    if (S.remTab === 'done') return head + (done.length ? `<div class="res">${done.map((r) => row(r, 'done')).join('')}</div>` : `<div class="empty"><i>✅</i>${t('r_none')}</div>`);
    return banner + head + (now_.length ? `<div class="sub">${t('r_now')}</div><div class="res">${now_.map((r) => row(r, 'over')).join('')}</div>` : '') + (up.length ? `<div class="sub">${t('r_upcoming')}</div><div class="res">${up.map((r) => row(r, '')).join('')}</div>` : '')
      + (!open.length ? `<div class="empty"><i>⏰</i>${t('r_none')}<br><small>${t('r_none_hint')}</small></div>` : '');
  }
  async function after() { // the "notifications are off" banner
    const box = $('#r_banner'); if (!box) return;
    const st = await permState();
    if (st !== 'granted' && st !== 'unsupported' && $('#r_banner')) $('#r_banner').innerHTML = `<div class="card" style="border-left:4px solid var(--gold)"><b>${t('r_perm_banner')}</b><button class="btn gold full" style="margin-top:10px" data-act="r_perm">${t('r_perm_btn')}</button></div>`;
  }
  function dashHTML() {
    const now = Date.now(), td = ymdNow();
    const rem = S.rems.filter((r) => isDue(r, now)).length, ready = S.orders.filter((o) => o.status === 'ready').length;
    const prom = new Set(S.entries.filter((e) => e.status === 'due' && e.promise && e.promise <= td).map((e) => e.phone || e.name)).size;
    if (!rem && !prom && !ready) return '';
    const line = (act, k, txt) => `<div class="kv tap" data-act="${act}" data-k="${k}"><span>${txt}</span><b>›</b></div>`;
    return `<div class="card"><h3>${t('r_today')}</h3>${rem ? line('r_open', '', `⏰ ${t('r_t_rem', { n: num(rem) })}`) : ''}${prom ? line('r_goto', 'promise', `💰 ${t('r_t_prom', { n: num(prom) })}`) : ''}${ready ? line('r_goto', 'ready', `📦 ${t('r_t_ready', { n: num(ready) })}`) : ''}</div>`;
  }
  const ymdNow = () => ymd(Date.now());

  /* ---------- form + details ---------- */
  function remForm(r, pre = {}) {
    const base = r ? new Date(r.at) : new Date(Date.now() + 60 * MIN), d = ymd(base.getTime()), tm = hm(base.getTime()), src = r || pre;
    openSheet(`<h2>${r ? t('r_edit') : t('r_new')}</h2>
    <div class="fld"><label>${t('r_what')}</label><input id="r_title" autocomplete="off" enterkeyhint="next" value="${esc(src.title)}"></div>
    <div class="fld"><label>${t('r_note')}</label><textarea id="r_note" style="min-height:64px">${esc(src.note)}</textarea></div>
    <div class="chips"><button type="button" class="chip" data-act="r_preset" data-p="1h">${t('r_quick_1h')}</button><button type="button" class="chip" data-act="r_preset" data-p="eve">${t('r_quick_eve')}</button><button type="button" class="chip" data-act="r_preset" data-p="tom">${t('r_quick_tom')}</button></div>
    <div class="row"><div class="fld"><label>${t('date')}</label><input id="r_date" type="date" value="${d}"></div><div class="fld"><label>${t('r_time')}</label><input id="r_time" type="time" value="${tm}"></div></div>
    <div class="fld"><label>${t('r_repeat')}</label><select id="r_rep">${REPEATS.map((k) => `<option value="${k}" ${(r ? r.repeat : 'none') === k ? 'selected' : ''}>${t('r_rep_' + k)}</option>`).join('')}</select></div>
    <label class="tgl"><input id="r_alarm" type="checkbox" ${!r || r.alarm ? 'checked' : ''}><span>${t('r_alarm')}</span></label>
    <div class="sub">${t('r_cust_opt')}</div>${custFieldsHTML({ name: src.name, phone: src.phone, village: '' })}
    <div class="err" id="ferr"></div>
    <div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn" data-act="r_save" data-id="${esc(r?.id || '')}">${t('save')}</button></div>`, true);
    setTimeout(() => $('#r_title') && $('#r_title').focus(), 60);
  }
  function preset(p) {
    const n = new Date(); let d = n;
    if (p === '1h') d = new Date(n.getTime() + 60 * MIN); else if (p === 'eve') { d = new Date(n.getFullYear(), n.getMonth(), n.getDate(), 18, 0); if (d <= n) d = new Date(d.getTime() + 86400000); } else d = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 9, 0);
    $('#r_date').value = ymd(d.getTime()); $('#r_time').value = hm(d.getTime());
  }
  function saveRem(id) {
    const err = $('#ferr'), old = id ? S.rems.find((z) => z.id === id) : null, name = cleanName($('#f_name').value), phone = cleanPhone($('#f_phone').value), ph = digits(phone);
    const title = cleanName($('#r_title').value) || (name ? `${name}` : '');
    if (!title) { err.textContent = t('r_err_title'); $('#r_title').focus(); return; }
    if (ph && (ph.length < 9 || ph.length > 15)) { err.textContent = t('err_phone'); $('#f_phone').focus(); return; }
    const at = localTs($('#r_date').value, $('#r_time').value);
    if (Number.isNaN(at)) { err.textContent = t('r_err_time'); return; }
    if (at < Date.now() - MIN && (!old || old.at !== at)) { err.textContent = t('r_err_past'); return; }
    const data = { title, note: $('#r_note').value.trim(), at, repeat: $('#r_rep').value, alarm: $('#r_alarm').checked, name, phone, snooze: 0 };
    if (old) patch(old, { ...data, done: false }); else { const ref = doc(remsCol()); const full = { ...data, done: false, createdAt: Date.now() }; addDoc(remsCol(), full).catch(fail); S.rems = [...S.rems, normRem(ref.id, full)]; }
    closeSheet(); toast(t('saved')); if (S.tab === 'remind') rerender(); updateBell(); sync();
    askPermissionOnce();
  }
  async function askPermissionOnce() { if (localStorage.getItem('bk_perm_asked')) return; localStorage.setItem('bk_perm_asked', '1'); const st = await permState(); if (st === 'prompt') await askPermission(); }
  function remSheet(r) {
    const next = r.repeat !== 'none' ? `<div class="kv"><span>${t('r_repeat')}</span><b>${t('r_rep_' + r.repeat)}</b></div>` : '', ph = digits(r.phone);
    openSheet(`<h2>${esc(r.title)}</h2>${r.done ? `<span class="bd dn">${t('r_done_tab')}</span>` : isDue(r, Date.now()) ? `<span class="bd bad">${t('r_overdue_lbl')}</span>` : ''}
    <div class="kv"><span>⏰</span><b>${fmtDT(effAt(r))}</b></div>${next}${r.name ? `<div class="kv"><span>${t('name')}</span><b>${esc(r.name)}</b></div>` : ''}${r.phone ? `<div class="kv"><span>${t('phone')}</span><b>${esc(r.phone)}</b></div>` : ''}${r.note ? `<div class="kv"><span>${t('note')}</span><b>${esc(r.note)}</b></div>` : ''}
    <div class="row" style="margin-top:14px">${r.done ? `<button class="btn" data-act="r_reopen" data-id="${esc(r.id)}">${t('r_reopen')}</button>` : `<button class="btn" data-act="r_done" data-id="${esc(r.id)}">✓ ${t('r_done')}</button>`}</div>
    ${r.done ? '' : `<div class="row" style="margin-top:8px"><button class="btn gold" data-act="r_snooze" data-m="10" data-id="${esc(r.id)}">${t('r_snooze10')}</button><button class="btn gold" data-act="r_snooze" data-m="60" data-id="${esc(r.id)}">${t('r_snooze60')}</button><button class="btn gold" data-act="r_snooze" data-m="tom" data-id="${esc(r.id)}">${t('r_snooze_tom')}</button></div>`}
    ${ph ? `<div class="row" style="margin-top:8px"><button class="btn sec" data-act="r_call" data-id="${esc(r.id)}">${ico('phone')} ${t('call')}</button><button class="btn wa" data-act="r_wa" data-id="${esc(r.id)}">${t('whatsapp')}</button></div>` : ''}
    <div class="row" style="margin-top:8px"><button class="btn sec" data-act="r_edit" data-id="${esc(r.id)}">${t('edit')}</button><button class="btn red" data-act="r_del" data-id="${esc(r.id)}">${t('delete')}</button></div>`);
  }
  // an action taken on the alarm overlay closes only the overlay; on a normal sheet it closes the sheet
  const leave = (el) => { if (el.closest('#ring')) { stopSound(); nextRing(); } else closeSheet(); };
  const afterChange = () => { if (S.tab === 'remind' || S.tab === 'home') rerender(); updateBell(); sync(); };

  /* ---------- settings card ---------- */
  async function settingsCardHTML() {
    const st = await permState(), ex = await exactState(), s = S.settings;
    const seg = (k, v1, l1, v2, l2) => `<div class="seg" style="margin:0"><button data-act="set" data-k="${k}" data-v="${v1}" class="${s[k] === v1 ? 'on' : ''}">${l1}</button><button data-act="set" data-k="${k}" data-v="${v2}" class="${s[k] === v2 ? 'on' : ''}">${l2}</button></div>`;
    const permTxt = st === 'granted' ? `<span style="color:var(--ac);font-weight:600">✓ ${t('r_perm_ok')}</span>` : st === 'unsupported' ? t('r_perm_unsup') : `<span style="color:var(--red)">${t('r_perm_no')}</span> <button class="btn gold" style="padding:6px 12px;margin-left:6px" data-act="r_perm">${t('r_perm_btn')}</button>`;
    return `<h3>${t('s_rem')}</h3><div class="fld"><label>${t('r_on')}</label>${seg('remOn', 'on', t('on'), 'off', t('off'))}</div>
    <div class="fld"><label>${t('r_prom_on')}</label>${seg('remPromise', 'on', t('on'), 'off', t('off'))}</div>
    <div class="fld"><label>${t('r_time_lbl')}</label><input data-set="remTime" type="time" value="${esc(s.remTime)}"></div>
    <div class="kv"><span>${t('r_perm')}</span><b style="font-weight:500;text-align:right">${permTxt}</b></div>
    ${ex === 'denied' ? `<div class="kv"><span>${t('r_exact')}</span><b><button class="btn gold" style="padding:6px 12px" data-act="r_exact">${t('r_exact_btn')}</button></b></div>` : ''}
    <button class="btn sec full" style="margin-top:12px" data-act="r_test">${t('r_test')}</button><p class="hint">${NATIVE ? t('r_native_note') : t('r_web_note')}</p>`;
  }
  async function fillSettingsCard() { const box = $('#remSet'); if (box) box.innerHTML = await settingsCardHTML(); }

  /* ---------- events ---------- */
  const rec = (id) => S.rems.find((z) => z.id === id);
  function handle(act, el) {
    const id = el.dataset.id, r = id ? rec(id) : null;
    switch (act) {
      case 'r_open': S.tab = 'remind'; rerender(true); return true;
      case 'r_back': S.tab = 'home'; rerender(true); return true;
      case 'r_tab': S.remTab = el.dataset.s; rerender(true); return true;
      case 'r_open_one': if (r) remSheet(r); return true;
      case 'r_edit': if (r) remForm(r); return true;
      case 'r_new': remForm(null, { title: el.dataset.title || '', name: el.dataset.name || '', phone: el.dataset.phone || '' }); return true;
      case 'r_preset': preset(el.dataset.p); return true;
      case 'r_save': saveRem(id); return true;
      case 'r_done': if (r) { patch(r, completePatch(r, Date.now())); leave(el); toast(t('saved')); afterChange(); } return true;
      case 'r_reopen': if (r) { patch(r, { done: false, snooze: 0, at: Math.max(r.at, Date.now() + MIN) }); closeSheet(); toast(t('saved')); afterChange(); } return true;
      case 'r_snooze': if (r) {
        const m = el.dataset.m, n = new Date(), ts = m === 'tom' ? new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1, 9, 0).getTime() : Date.now() + Number(m) * MIN;
        patch(r, { snooze: ts }); leave(el); toast(t('r_snoozed', { t: fmtDT(ts) })); afterChange();
      } return true;
      case 'r_stop': stopSound(); nextRing(); return true;
      case 'r_goto': { const k = el.dataset.k; if (el.closest('#ring')) { stopSound(); nextRing(); } closeSheet(); S.tab = k === 'ready' ? 'orders' : k === 'promise' ? 'list' : 'remind'; if (k === 'ready') { S.oseg = 'orders'; S.ordTab = 'ready'; } if (k === 'promise') { S.status = 'due'; S.group = false; S.q = ''; } rerender(true); return true; }
      case 'r_call': if (r) go(`tel:${digits(r.phone)}`); return true;
      case 'r_wa': if (r) go(`https://wa.me/${intl(r.phone, S.settings.cc)}?text=${encodeURIComponent(r.title)}`); return true;
      case 'r_del': if (r) openSheet(`<h2>${t('r_del_q')}</h2><p>${esc(r.title)}</p><div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn red" data-act="r_delyes" data-id="${esc(id)}">${t('yes_del')}</button></div>`); return true;
      case 'r_delyes': deleteDoc(remDoc(id)).catch(fail); S.rems = S.rems.filter((z) => z.id !== id); closeSheet(); toast(t('deleted')); afterChange(); return true;
      case 'r_perm': askPermission().then(() => { fillSettingsCard(); after(); }); return true;
      case 'r_exact': if (NATIVE) LocalNotifications.changeExactNotificationSetting().catch(() => {}); return true;
      case 'r_test': testAlarm(); return true;
      default: return false;
    }
  }
  async function testAlarm() {
    unlockAudio();
    if ((await permState()) !== 'granted') { const st = await askPermission(); if (st !== 'granted' && NATIVE) { toast(t('r_perm_no')); return; } }
    if (NATIVE) {
      await ensureChannels();
      try { await LocalNotifications.schedule({ notifications: [{ id: hashId('test'), title: t('r_test_title'), body: t('r_test_body'), schedule: { at: new Date(Date.now() + 5000), allowWhileIdle: true }, channelId: CH_ALARM }] }); toast(t('r_test_native')); } catch (e) { fail(e); }
    } else ring({ key: 'test:' + Date.now(), at: Date.now(), title: t('r_test_title'), body: t('r_test_body'), alarm: true, kind: 'rem' });
  }
  return { normRem, cleanRem, remsCol, remDoc, pageHTML, after, dashHTML, bellHTML, updateBell, handle, start, stop, sync, tick, fillSettingsCard, unlockAudio, fab: () => remForm(null) };
}
