// Customer orders (advance, price decided later, receipts, cancel/refund, handover) and the shop's stock list
// merged with the items of waiting customer orders.
import { collection, doc, addDoc, setDoc, updateDoc, deleteDoc, writeBatch } from 'firebase/firestore';
import { db } from './firebase.js';
import { initSlips } from './slips.js';
import { initSlipList } from './slip-list.js';
import { parseAmount, cleanName, cleanPhone, digits, normName, isDate, isId, signed, round2, chunk, clip, fillTpl, paidSum, orderDue, mergeItems } from './util.js';

const ST = ['pending', 'ready', 'done', 'cancelled'];
const OPEN = ['pending', 'ready']; // orders that are still running
const BADGE = { pending: 'mid2', ready: 'ok', done: 'dn', cancelled: 'bad' };
const AMT = { opay: { title: 'o_take_pay', label: 'pay_amt', note: '' }, oprice: { title: 'o_set_price', label: 'o_price', note: 'o_price_hint' }, orefund: { title: 'o_do_refund', label: 'o_refund_amt', note: '' } };

export function initOrders(x) {
  const { S, $, esc, t, num, money, today, fmtDate, toast, fail, openSheet, closeSheet, ico, shopHead, pageFoot, saveFiles, printPdf, contactHTML, custFieldsHTML, readPerson, fixDigits, amtHint, pagesToPdf, copyText, shareText, entriesCol, rerender } = x;
  const ordersCol = () => collection(db, 'users', S.user.uid, 'orders');
  const orderDoc = (id) => doc(db, 'users', S.user.uid, 'orders', id);
  const stockCol = () => collection(db, 'users', S.user.uid, 'stock');
  const stockDoc = (id) => doc(db, 'users', S.user.uid, 'stock', id);
  const $$ = (s) => [...document.querySelectorAll(s)];
  let amt = null; // the open amount sheet: { kind, id }

  const slips = initSlips({ S, $, esc, t, toast, fail, ico, saveFiles, printPdf });
  const list = initSlipList({ S, $, esc, t, num, toast, openSheet, closeSheet, ico, slips, stockItems: () => mergeItems(S.stock.filter((s) => !s.done), S.orders.filter((o) => o.status === 'pending')) });

  /* ---------- data shapes (whatever is stored, the app works with clean objects) ---------- */
  function normOrder(id, v) {
    const raw = Array.isArray(v.items) ? v.items : [];
    let price = v.price == null || v.price === '' ? null : Number(v.price);
    if (price == null && raw.length && raw.every((i) => Number(i && i.p) > 0)) price = round2(raw.reduce((s, i) => s + (Number(i.q) || 1) * Number(i.p), 0)); // earlier test build: per-item prices
    const pays = Array.isArray(v.pays) ? v.pays : Array.isArray(v.payments) ? v.payments : [];
    return { ...v, id, name: v.name || '', phone: v.phone || '', village: v.village || '', note: v.note || '', date: isDate(v.date) ? v.date : today(), no: Number(v.no) || Number(v.seq) || 0, moved: Number(v.moved) || 0,
      price: price != null && Number.isFinite(price) ? price : null, status: v.status === 'delivered' ? 'done' : ST.includes(v.status) ? v.status : 'pending',
      items: raw.map((i) => ({ n: String(i && i.n != null ? i.n : ''), q: Number(i && i.q) > 0 ? Number(i.q) : 1 })), pays: pays.map((p) => ({ a: Number(p && p.a) || 0, d: p && p.d ? p.d : '', t: Number(p && p.t) || 0 })) };
  }
  const normStock = (id, v) => ({ ...v, id, name: v.name || '', qty: Number(v.qty) > 0 ? Number(v.qty) : 1, note: v.note || '', done: v.done === true });
  function cleanOrder(e) {
    if (!e || typeof e !== 'object') return null;
    const name = cleanName(e.name), date = isDate(e.date) ? e.date : today();
    const items = (Array.isArray(e.items) ? e.items : []).map((i) => ({ n: cleanName(i && i.n), q: parseAmount(String(i && i.q != null ? i.q : 1)) })).filter((i) => i.n && i.q > 0 && i.q <= 1e6).slice(0, 200);
    if (!name || !items.length) return null;
    const price = e.price == null || e.price === '' ? NaN : parseAmount(String(e.price));
    const pays = (Array.isArray(e.pays) ? e.pays : []).map((p) => ({ a: signed(p && p.a), d: isDate(p && p.d) ? p.d : date, t: Number(p && p.t) || 0 })).filter((p) => p.a !== 0);
    const o = { name, phone: cleanPhone(e.phone), village: cleanName(e.village), items, price: price > 0 && price <= 1e9 ? price : null, note: String(e.note ?? '').trim(), date, status: ST.includes(e.status) ? e.status : 'pending',
      no: Math.max(0, Math.floor(Number(e.no) || 0)), moved: Math.max(0, signed(e.moved)), pays, createdAt: Number(e.createdAt) || Date.now() };
    if (isDate(e.doneDate)) o.doneDate = e.doneDate;
    return { id: isId(e.id) ? String(e.id) : '', o };
  }
  function cleanStock(e) {
    if (!e || typeof e !== 'object') return null;
    const name = cleanName(e.name), qty = e.qty == null ? 1 : parseAmount(String(e.qty));
    if (!name || !(qty > 0) || qty > 1e6) return null;
    return { id: isId(e.id) ? String(e.id) : '', o: { name, qty, note: String(e.note ?? '').trim(), done: e.done === true, createdAt: Number(e.createdAt) || Date.now() } };
  }
  // change an order: shown at once (local copy) and written to Firestore (offline-safe, not awaited)
  function patch(o, p) { Object.assign(o, p); updateDoc(orderDoc(o.id), p).catch(fail); refresh(); return o; }

  /* ---------- page: orders / stock list ---------- */
  const itemsText = (o) => o.items.map((i) => `${i.n} ×${num(i.q)}`).join(', ');
  const payAmt = (p) => (p.a < 0 ? `${t('o_refunded')} ${money(-p.a)}` : money(p.a)); // a negative payment = money given back
  const nextNo = () => S.orders.reduce((m, o) => Math.max(m, o.no), 0) + 1;
  const segLabel = (s) => (OPEN.includes(s) ? `${t('o_' + s)} (${num(S.orders.filter((o) => o.status === s).length)})` : t('o_' + s));
  const refundTotal = (L) => round2(L.reduce((a, o) => a + Math.max(0, -(orderDue(o) || 0)), 0));
  function pageHTML() {
    const top = `<div class="seg"><button data-act="o_seg" data-s="orders" class="${S.oseg === 'orders' ? 'on' : ''}">${t('o_seg_orders')}</button><button data-act="o_seg" data-s="stock" class="${S.oseg === 'stock' ? 'on' : ''}">${t('o_seg_stock')}</button><button data-act="o_seg" data-s="slip" class="${S.oseg === 'slip' ? 'on' : ''}">${t('o_seg_slip')}</button></div>`;
    if (S.oseg === 'slip') return top + list.pageHTML();
    if (S.oseg === 'stock') return top + `<div class="seg">${['all', 'shop', 'cust'].map((m) => `<button data-act="st_mode" data-m="${m}" class="${S.stMode === m ? 'on' : ''}">${t('st_' + m)}</button>`).join('')}</div>
      <p class="note" id="st_h"></p><div class="row" id="st_act" style="margin-bottom:10px"><button class="btn" data-act="st_slip">${ico('print')}${t('st_pdf')}</button><button class="btn sec" data-act="st_copy">${t('st_copy')}</button><button class="btn wa" data-act="st_share">${t('st_share')}</button></div><div id="st_body"></div>`;
    return top + `<div class="seg">${ST.map((s) => `<button data-act="o_status" data-s="${s}" class="${S.ordTab === s ? 'on' : ''}">${segLabel(s)}</button>`).join('')}</div>
      <input id="oq" type="search" placeholder="${esc(t('o_search'))}" value="${esc(S.oq)}" autocomplete="off" style="margin-bottom:10px"><div id="o_results"></div>`;
  }
  const after = () => { if (S.oseg === 'stock') renderStock(); else if (S.oseg === 'orders') renderResults(); };
  function dashHTML() {
    if (!S.orders.length) return '';
    const c = (s) => S.orders.filter((o) => o.status === s).length;
    const due = round2(S.orders.filter((o) => OPEN.includes(o.status)).reduce((a, o) => a + Math.max(0, orderDue(o) || 0), 0)), refund = refundTotal(S.orders), ready = c('ready');
    return `<div class="card tap" data-act="tab" data-tab="orders"><h3>${t('o_card')}</h3><div class="mini"><div><b>${num(c('pending'))}</b><small>${t('o_pending')}</small></div><div class="${ready ? 'hot' : ''}"><b>${num(ready)}</b><small>${t('o_ready')}</small></div><div><b>${money(due)}</b><small>${t('o_all_due')}</small></div></div>
      ${refund > 0 ? `<div class="kv" style="margin-top:8px"><span>${t('o_refund_pend')}</span><b style="color:var(--red)">${money(refund)}</b></div>` : ''}</div>`;
  }
  function filteredOrders() {
    const q = normName(S.oq), qd = digits(S.oq);
    const L = S.orders.filter((o) => o.status === S.ordTab && (!q || normName(o.name).includes(q) || o.items.some((i) => normName(i.n).includes(q)) || (qd && ((qd.length >= 3 && digits(o.phone).includes(qd)) || String(o.no) === qd))));
    return L.sort(!OPEN.includes(S.ordTab) ? (a, b) => (b.doneDate || b.date).localeCompare(a.doneDate || a.date) || b.no - a.no : (a, b) => a.date.localeCompare(b.date) || a.no - b.no);
  }
  function orderRow(o) {
    const due = orderDue(o), paid = paidSum(o);
    let amount, bd;
    if (due == null) { amount = paid ? `${t('o_paid')} ${money(paid)}` : '—'; bd = `<span class="bd mid2">${t('o_price_unset')}</span>`; }
    else if (due > 0.004) { amount = money(due); bd = `<span class="bd bad">${t('o_due')}</span>`; }
    else if (due < -0.004) { amount = money(-due); bd = `<span class="bd mid2">${t('o_refund')}</span>`; }
    else if (o.status === 'cancelled') { amount = '—'; bd = `<span class="bd dn">${t('o_cancelled')}</span>`; }
    else { amount = money(o.price); bd = `<span class="bd ok">${o.moved > 0 ? t('o_moved') : t('o_clear')}</span>`; }
    const call = (o.status === 'ready' || due < -0.004) && digits(o.phone) ? `<button type="button" class="ic" data-act="call" data-src="o" data-id="${esc(o.id)}" aria-label="${esc(t('call'))}">${ico('phone')}</button>` : '';
    return `<div class="it" data-act="o_open" data-id="${esc(o.id)}"><div class="av">${esc(([...o.name.trim()][0] || '?').toUpperCase())}</div><div class="mid"><b><span class="no">#${num(o.no)}</span> ${esc(o.name)}</b><small>${esc(itemsText(o))}</small></div>${call}<div class="rt"><b>${amount}</b>${bd}</div></div>`;
  }
  function renderResults() {
    const box = $('#o_results'); if (!box) return;
    $$('[data-act="o_status"]').forEach((b) => { b.classList.toggle('on', b.dataset.s === S.ordTab); b.textContent = segLabel(b.dataset.s); });
    const L = filteredOrders(), due = round2(L.reduce((a, o) => a + Math.max(0, orderDue(o) || 0), 0)), refund = refundTotal(L);
    const sum = OPEN.includes(S.ordTab) ? `<b>${t('o_due')}: ${money(due)}</b>` : refund > 0 ? `<b style="color:var(--red)">${t('o_refund')}: ${money(refund)}</b>` : '';
    box.innerHTML = `<div class="bar"><span>${t('items', { n: num(L.length) })}</span>${sum}</div>` + (L.length ? `<button class="btn sec full" data-act="o_slip" style="margin-bottom:10px">${ico('print')}${t('o_slip')}</button>` : '') + (L.length ? `<div class="res">${L.map(orderRow).join('')}</div>` : `<div class="empty"><i>📝</i>${t('o_none')}</div>`);
  }
  const refresh = () => { if (S.oseg === 'slip') { if (!$('#slip_rows')) rerender(); } else if (S.oseg === 'stock') { if ($('#st_body')) renderStock(); else rerender(); } else if ($('#o_results')) renderResults(); else rerender(); };

  /* ---------- order form ---------- */
  const itemRow = (i = {}, first = false) => `<div class="irow"><input class="oi-n" ${first ? 'data-fa' : ''} placeholder="${esc(t('o_item_ph'))}" autocomplete="off" enterkeyhint="next" value="${esc(i.n)}"><input class="oi-q" type="text" inputmode="decimal" autocomplete="off" aria-label="${esc(t('o_qty'))}" value="${i.q ?? 1}"><button type="button" class="btn red x" data-act="o_delitem" aria-label="${esc(t('delete'))}">×</button></div>`;
  function orderForm(o) {
    openSheet(`<h2>${o ? t('o_edit') : t('o_new')}</h2>${custFieldsHTML(o)}
    <div class="fld"><label>${t('o_items')}</label><div id="o_items">${(o ? o.items : [{}]).map((i, k) => itemRow(i, k === 0)).join('')}</div></div>
    <button type="button" class="btn sec full" data-act="o_additem" style="margin-bottom:12px">${t('o_add_item')}</button>
    <div class="row"><div class="fld"><label>${t('o_price')}</label><input id="o_price" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next" value="${o && o.price != null ? o.price : ''}"><div class="hint" id="price_hint"></div></div>
    ${o ? '' : `<div class="fld"><label>${t('o_adv')}</label><input id="o_adv" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="next"></div>`}</div>
    <p class="note" style="margin-top:-4px">${t('o_price_hint')}</p>
    <div class="fld"><label>${t('date')}</label><input id="f_date" type="date" value="${o?.date || today()}"></div>
    <div class="fld"><label>${t('note')}</label><textarea id="f_note">${esc(o?.note)}</textarea></div>
    <div class="err" id="ferr"></div>
    <div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn" data-act="o_save" data-id="${esc(o?.id || '')}">${t('save')}</button></div>`, true);
    if (o) amtHint('o_price', 'price_hint'); else setTimeout(() => $('#f_name') && $('#f_name').focus(), 60);
  }
  function saveOrder(id) {
    const err = $('#ferr'), bad = (k, el) => { err.textContent = t(k); if (el) el.focus(); };
    const o = id ? S.orders.find((z) => z.id === id) : null; if (id && !o) { closeSheet(); return; }
    const person = readPerson(err); if (!person) return;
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
    if (!o) { const aRaw = $('#o_adv').value.trim(); adv = aRaw === '' ? 0 : parseAmount(aRaw); if (Number.isNaN(adv) || adv > 1e9) return bad('err_amount', $('#o_adv')); }
    const data = { ...person, items, price, note: $('#f_note').value.trim(), date: $('#f_date').value || today() };
    if (o) { patch(o, data); closeSheet(); toast(t('saved')); orderSheet(o); return; }
    const ref = doc(ordersCol()), full = { ...data, status: 'pending', no: nextNo(), moved: 0, pays: adv > 0 ? [{ a: adv, d: today(), t: Date.now() }] : [], createdAt: Date.now() };
    setDoc(ref, full).catch(fail);
    const made = normOrder(ref.id, full);
    if (!S.orders.some((z) => z.id === made.id)) S.orders = [...S.orders, made]; // the live snapshot may already have delivered it
    S.ordTab = 'pending'; S.oq = ''; if (S.tab === 'orders') rerender(true); else refresh();
    closeSheet(); toast(t('saved'));
    orderSheet(made); // straight to the receipt / call buttons
  }

  /* ---------- order details ---------- */
  function orderMsg(o) {
    const due = orderDue(o), shop = S.settings.shop || t('app');
    const info = due == null ? t('omsg_info_noprice') : due < -0.004 ? t('omsg_info_refund', { total: num(o.price), refund: num(-due) }) : t('omsg_info_price', { total: num(o.price), due: num(Math.max(0, due)) });
    if (S.settings.orderMsg) return fillTpl(S.settings.orderMsg, { name: o.name, no: num(o.no), items: itemsText(o), total: o.price == null ? '-' : num(o.price), paid: num(paidSum(o)), due: due == null ? '-' : num(Math.max(0, due)), shop });
    if (o.status === 'cancelled') {
      const c = due < -0.004 ? t('omsg_cancel_refund', { refund: num(-due) }) : o.pays.some((p) => p.a < 0) ? t('omsg_cancel_refunded') : '';
      return fillTpl(t('omsg_cancel'), { name: o.name, no: num(o.no), items: itemsText(o), info: c, shop }).replace(/ {2,}/g, ' ');
    }
    return fillTpl(t(o.status === 'ready' ? 'omsg_ready' : 'omsg_pend'), { name: o.name, no: num(o.no), items: itemsText(o), paid: num(paidSum(o)), info, shop });
  }
  function orderSheet(o0) {
    const o = S.orders.find((z) => z.id === o0.id) || o0, due = orderDue(o), paid = paidSum(o), st = o.status, id = esc(o.id), open = OPEN.includes(st);
    const dueTxt = due == null ? '—' : due > 0.004 ? `<span style="color:var(--red)">${money(due)}</span>` : due < -0.004 ? `${t('o_refund')}: ${money(-due)}` : t('o_clear');
    const btn = (act, label, cls = '', extra = '') => `<button class="btn ${cls}" data-act="${act}" data-id="${id}" ${extra}>${label}</button>`;
    const main = st === 'pending' ? btn('o_ready', t('o_mark_ready')) + btn('o_hand', t('o_handover'), 'gold') : st === 'ready' ? btn('o_hand', t('o_handover')) + btn('o_pending', t('o_back_pending'), 'sec') : btn('o_reopen', t('o_reopen'), 'sec', `data-s="${st === 'cancelled' ? 'pending' : 'ready'}"`);
    const kv = (l, v) => `<div class="kv"><span>${l}</span><b>${v}</b></div>`;
    const money1 = due < -0.004 ? btn('o_amount', t('o_do_refund'), 'gold', 'data-kind="orefund"') : due == null || due > 0.004 ? btn('o_amount', t('o_take_pay'), 'gold', 'data-kind="opay"') : '';
    openSheet(`<h2>#${num(o.no)} · ${esc(o.name)}</h2><span class="bd ${BADGE[st]}">${t('o_' + st)}</span>
    ${o.phone ? kv(t('phone'), esc(o.phone)) : ''}${o.village ? kv(t('village'), esc(o.village)) : ''}${kv(t('date'), fmtDate(o.date))}${o.note ? kv(t('note'), esc(o.note)) : ''}
    <div class="sub">${t('o_items_lbl')}</div>${o.items.map((i) => kv(esc(i.n), `× ${num(i.q)}`)).join('')}
    <div class="sub">${t('o_sum')}</div>${kv(t('o_total'), o.price == null ? t('o_price_unset') : money(o.price))}${kv(t('o_paid'), money(paid))}${o.moved > 0 ? kv(t('o_moved'), money(o.moved)) : ''}${kv(t('o_due'), dueTxt)}
    ${o.pays.length ? `<div class="sub">${t('o_pays')}</div>${o.pays.map((p, k) => kv(fmtDate(p.d), `${payAmt(p)} <button type="button" class="x2" data-act="o_delpay" data-id="${id}" data-i="${k}" aria-label="${esc(t('delete'))}">×</button>`)).join('')}` : ''}
    ${open || st === 'cancelled' ? contactHTML(o, orderMsg(o), 'o') : '<div style="height:12px"></div>'}
    ${open || due < -0.004 ? `<div class="row" style="margin-bottom:8px">${money1}${open ? btn('o_amount', due == null ? t('o_set_price') : t('o_chg_price'), 'sec', 'data-kind="oprice"') : ''}</div>` : ''}
    <div class="row" style="margin-bottom:8px">${main}</div>
    ${open ? `<div class="row" style="margin-bottom:8px">${btn('o_cancel', t('o_cancel'), 'red')}</div>` : ''}
    <div class="row" style="margin-bottom:8px">${open ? `<button class="btn sec" data-act="r_new" data-title="${esc(t('r_for_order', { no: num(o.no), name: o.name }))}" data-name="${esc(o.name)}" data-phone="${esc(o.phone)}">⏰ ${t('r_add_from')}</button>` : ''}${btn('o_receipt', t('o_receipt'), 'sec')}</div>
    <div class="row">${btn('o_edit', t('edit'), 'sec')}${btn('o_del', t('delete'), 'red')}</div>`);
  }
  const endOrder = (o, status, extra = {}) => { patch(o, { status, doneDate: today(), ...extra }); closeSheet(); toast(t(status === 'done' ? 'o_hand_ok' : 'o_cancel_ok')); };
  // goods not available: cancelled; the advance is returned now or later (it stays on the refund list until then)
  function cancelOrder(o) {
    const paid = paidSum(o);
    if (paid <= 0.004) { openSheet(`<h2>${t('o_cancel_q')}</h2><div class="row"><button class="btn sec" data-act="close">${t('o_back')}</button><button class="btn red" data-act="o_cancel_keep" data-id="${esc(o.id)}">${t('o_cancel')}</button></div>`, true); return; }
    openSheet(`<h2>${t('o_cancel')}</h2><div class="kv"><span>${esc(o.name)}</span><b>#${num(o.no)}</b></div><div class="kv"><span>${t('o_refund')}</span><b style="color:var(--red)">${money(paid)}</b></div>
    <p class="note" style="margin:10px 0 14px">${t('o_cancel_hint')}</p>
    <div class="row"><button class="btn sec" data-act="close">${t('o_back')}</button><button class="btn gold" data-act="o_cancel_keep" data-id="${esc(o.id)}">${t('o_cancel_later')}</button><button class="btn" data-act="o_cancel_refund" data-id="${esc(o.id)}">${t('o_cancel_refund')}</button></div>`, true);
  }
  function handover(o) {
    if (o.price == null) { toast(t('o_need_price')); amountSheet('oprice', o); return; }
    const due = orderDue(o), head = `<h2>${t('o_hand_title')}</h2><div class="kv"><span>${esc(o.name)}</span><b>#${num(o.no)}</b></div>`;
    if (due > 0.004) openSheet(`${head}<div class="kv"><span>${t('o_hand_due')}</span><b style="color:var(--red)">${money(due)}</b></div><div class="row" style="margin-top:14px"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn gold" data-act="o_toledger" data-id="${esc(o.id)}">${t('o_to_ledger')}</button><button class="btn" data-act="o_gotall" data-id="${esc(o.id)}">${t('o_got_all')}</button></div>`, true);
    else if (due < -0.004) openSheet(`${head}<div class="kv"><span>${t('o_refund')}</span><b style="color:var(--red)">${money(-due)}</b></div><div class="row" style="margin-top:14px"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn" data-act="o_refunddone" data-id="${esc(o.id)}">${t('o_refund_hand')}</button></div>`, true);
    else endOrder(o, 'done');
  }
  function toLedger(o) {
    const due = orderDue(o), b = writeBatch(db);
    b.update(orderDoc(o.id), { status: 'done', doneDate: today(), moved: round2(o.moved + due) });
    b.set(doc(entriesCol()), { name: o.name, phone: o.phone, village: o.village, amount: due, purpose: t('o_ledger_purpose', { no: o.no }), note: '', date: today(), payments: [], status: 'due', createdAt: Date.now() });
    b.commit().catch(fail);
    Object.assign(o, { status: 'done', doneDate: today(), moved: round2(o.moved + due) }); refresh(); closeSheet(); toast(t('o_hand_ok'));
  }

  /* ---------- amount sheets: take a payment / set the price / refund ---------- */
  const base = (o, kind) => (kind === 'opay' ? orderDue(o) : kind === 'orefund' ? -orderDue(o) : null);
  function amountSheet(kind, o) {
    const c = AMT[kind], b = base(o, kind); amt = { kind, id: o.id };
    const kv = (l, v, red) => `<div class="kv"><span>${l}</span><b${red ? ' style="color:var(--red)"' : ''}>${v}</b></div>`;
    const head = kv(esc(o.name), o.price == null ? t('o_price_unset') : money(o.price)) + (kind === 'opay' && b != null ? kv(t('o_due'), money(Math.max(0, b)), true) : '')
      + (kind === 'oprice' ? kv(t('o_paid'), money(paidSum(o) + o.moved)) : '') + (kind === 'orefund' ? kv(t('o_refund'), money(b), true) : '');
    const init = kind === 'oprice' && o.price != null ? o.price : kind === 'orefund' ? b : '';
    openSheet(`<h2>${t(c.title)}</h2>${head}<div class="fld" style="margin-top:12px"><label>${t(c.label)}</label><input id="o_amt" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="${init}"></div>
    <div class="hint" id="o_hint"></div><div class="err" id="o_err"></div>${c.note ? `<p class="note">${t(c.note)}</p>` : ''}
    <div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn" data-act="o_doamount">${t('pay_ok')}</button></div>`, true);
    amtLive(); setTimeout(() => $('#o_amt') && $('#o_amt').focus(), 60);
  }
  function amtLive() { // what the typed number would leave behind
    if (!amt) return;
    const o = S.orders.find((z) => z.id === amt.id), el = $('#o_hint'), v = parseAmount($('#o_amt').value);
    if (!o || !el || Number.isNaN(v)) { if (el) el.textContent = ''; return; }
    if (amt.kind === 'oprice') { const d = round2(v - paidSum(o) - o.moved); el.textContent = d >= 0 ? `${t('o_due')}: ${money(d)}` : `${t('o_refund')}: ${money(-d)}`; }
    else if (amt.kind === 'orefund') el.textContent = `${t('o_refund')}: ${money(Math.max(0, round2(base(o, 'orefund') - v)))}`;
    else { const b = base(o, 'opay'); el.textContent = b == null ? money(v) : `${t('pay_left')}: ${money(Math.max(0, round2(b - v)))}`; }
  }
  function doAmount() {
    if (!amt) return;
    const o = S.orders.find((z) => z.id === amt.id); if (!o) { closeSheet(); return; }
    const err = $('#o_err'), v = parseAmount($('#o_amt').value), kind = amt.kind;
    if (!(v > 0)) { err.textContent = t(kind === 'oprice' ? 'err_price' : 'err_amount'); return; }
    if (v > 1e9) { err.textContent = t('err_big'); return; }
    if (kind === 'oprice') patch(o, { price: v }); // may be less than what was paid: the order then shows "to refund"
    else {
      const due = orderDue(o);
      if (kind === 'orefund' ? v > -due + 0.004 : due != null && v > due + 0.004) { err.textContent = t('err_over'); return; }
      patch(o, { pays: [...o.pays, { a: kind === 'orefund' ? -v : v, d: today(), t: Date.now() }] });
    }
    toast(t('saved')); amt = null; orderSheet(o);
  }

  /* ---------- receipt: one A5 PDF per order (6 items per page, totals on the last page) ---------- */
  async function receipt(o) {
    toast(t('rp_busy'));
    const due = orderDue(o), pays = o.pays.slice(-3), more = o.pays.length - pays.length, parts = chunk(o.items, 6);
    const info = `<div class="bx2"><div><small>${t('name')}</small><b>${esc(o.name)}</b></div><div><small>${t('phone')}</small><b>${esc(o.phone) || '—'}</b></div><div><small>${t('date')}</small><b>${fmtDate(o.date)}</b></div></div>`;
    const pages = parts.map((c, pi) => {
      const last = pi === parts.length - 1;
      let h = shopHead(`${t('o_receipt_t')} #${num(o.no)}`, fmtDate(o.date)) + (pi === 0 ? info : '') + `<h2>${t('o_items_lbl')}</h2><table><colgroup><col style="width:10%"><col style="width:70%"><col style="width:20%"></colgroup><tr><th>${t('sr')}</th><th>${t('st_item')}</th><th class="r">${t('o_qty')}</th></tr>${c.map((i, k) => `<tr><td>${num(pi * 6 + k + 1)}</td><td>${esc(i.n)}</td><td class="r">${num(i.q)}</td></tr>`).join('')}</table>`;
      if (last) {
        h += `<div class="boxes b3"><div class="bx"><small>${t('o_total')}</small><b>${o.price == null ? t('o_price_unset') : money(o.price)}</b></div><div class="bx"><small>${t('o_paid')}</small><b>${money(paidSum(o))}</b></div><div class="bx"><small>${t('o_due')}</small><b>${due == null ? '—' : money(Math.max(0, due))}</b></div></div>`;
        if (pays.length) h += `<h2>${t('o_pays')}</h2><table><colgroup><col style="width:50%"><col style="width:50%"></colgroup>${pays.map((p) => `<tr><td>${fmtDate(p.d)}</td><td class="r">${payAmt(p)}</td></tr>`).join('')}${more > 0 ? `<tr><td colspan="2">${t('o_more_pays', { n: num(more) })}</td></tr>` : ''}</table>`;
        h += `<div class="sig"><span>${t('o_sign1')}</span><span>${t('o_sign2')}</span></div>`;
      }
      return h + pageFoot(pi, parts.length);
    });
    await pagesToPdf(pages, { cls: 'rp a5', format: 'a5', mm: [148, 210], width: 559, name: `receipt-${o.no}-${today()}.pdf` });
    toast(t('rp_done'));
  }

  /* ---------- shop stock list, merged with the items of waiting customer orders ---------- */
  const whoText = (r) => [...r.who.map(([n, q]) => `${n} ×${num(q)}`), r.shop ? `${t('st_shop_lbl')} ×${num(r.shop)}` : ''].filter(Boolean).join(', ');
  const stockRows = () => mergeItems(S.stMode === 'cust' ? [] : S.stock.filter((s) => !s.done), S.stMode === 'shop' ? [] : S.orders.filter((o) => o.status === 'pending'));
  function renderStock() {
    const box = $('#st_body'); if (!box) return;
    $$('[data-act="st_mode"]').forEach((b) => b.classList.toggle('on', b.dataset.m === S.stMode));
    $('#st_h').textContent = t('st_h_' + S.stMode);
    const rows = stockRows(), shop = S.stMode === 'shop', doneN = S.stock.filter((s) => s.done).length;
    $('#st_act').style.display = rows.length ? '' : 'none';
    const bar = `<div class="bar"><span>${t('st_kinds', { n: num(rows.length) })}</span><b>${t('st_total_q')}: ${num(round2(rows.reduce((a, r) => a + r.q, 0)))}</b></div>`;
    if (shop) {
      const L = [...S.stock].sort((a, b) => Number(a.done) - Number(b.done) || a.name.localeCompare(b.name, 'bn'));
      box.innerHTML = bar + (L.length ? `<div class="res">${L.map((s) => `<div class="it${s.done ? ' done' : ''}" data-act="st_open" data-id="${esc(s.id)}"><button type="button" class="chk${s.done ? ' on' : ''}" data-act="st_toggle" data-id="${esc(s.id)}" aria-label="${esc(t(s.done ? 'st_unbought' : 'st_bought'))}">${s.done ? '✓' : ''}</button><div class="mid"><b>${esc(s.name)}</b><small>${esc(s.note)}</small></div><div class="rt"><b>×${num(s.qty)}</b></div></div>`).join('')}</div>` : `<div class="empty"><i>📦</i>${t('st_none')}</div>`)
        + (doneN ? `<button class="btn sec full" data-act="st_cleardone" style="margin-top:6px">${t('st_clear_done')} (${num(doneN)})</button>` : '');
      return;
    }
    box.innerHTML = bar + (rows.length ? `<div class="res">${rows.map((r) => `<div class="it" style="cursor:default"><div class="av">${esc(([...r.name][0] || '?').toUpperCase())}</div><div class="mid"><b>${esc(r.name)}</b><small class="wrap">${esc(whoText(r))}</small></div><div class="rt"><b>×${num(r.q)}</b></div></div>`).join('')}</div>` : `<div class="empty"><i>📦</i>${t('st_none')}</div>`);
  }
  function stockSheet(s) {
    openSheet(`<h2>${s ? t('st_edit') : t('st_add')}</h2>
    <div class="fld"><label>${t('st_name')}</label><input id="s_name" autocomplete="off" enterkeyhint="next" value="${esc(s?.name)}"></div>
    <div class="fld"><label>${t('st_qty')}</label><input id="s_qty" type="text" inputmode="decimal" autocomplete="off" enterkeyhint="done" value="${s ? s.qty : 1}"></div>
    <div class="fld"><label>${t('note')}</label><textarea id="s_note">${esc(s?.note)}</textarea></div>
    <div class="err" id="ferr"></div>
    <div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button>${s ? `<button class="btn red" data-act="st_del" data-id="${esc(s.id)}">${t('delete')}</button>` : `<button class="btn gold" data-act="st_save" data-more="1">${t('st_save_more')}</button>`}<button class="btn" data-act="st_save" data-id="${esc(s?.id || '')}">${t('save')}</button></div>`, true);
    setTimeout(() => $('#s_name') && $('#s_name').focus(), 60);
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
  const stockText = (rows) => `${t('st_title')} — ${S.settings.shop || t('app')}\n${fmtDate(today())}\n\n` + rows.map((r, i) => `${num(i + 1)}. ${r.name} — ${num(r.q)}`).join('\n');
  /* ---------- 2-strip A4 slips of the stock list and of the orders shown ---------- */
  const stockSource = () => {
    const rows = stockRows(); if (!rows.length) return null;
    return { id: 'stock', file: 'purchase-list', title: t('st_title'), toggles: [['qty', 'sl_qty'], ['price', 'sl_price'], ...(S.stMode === 'shop' ? [] : [['who', 'st_for']])],
      build: (opt, label) => ({ qty: opt.qty, price: opt.price, blocks: rows.map((r, i) => ({ no: label(i + 1), name: r.name, qty: num(r.q), sub: opt.who && r.who.length ? whoText(r) : '' })) }) };
  };
  function orderSums(o) {
    const due = orderDue(o), paid = `${t('o_paid')}: ${money(paidSum(o))}`;
    if (due == null) return [`${t('o_price_unset')} • ${paid}`];
    const rest = due < -0.004 ? `${t('o_refund')}: ${money(-due)}` : `${t('o_due')}: ${money(Math.max(0, due))}`;
    return o.price == null ? [`${paid} • ${rest}`] : [`${t('o_total')}: ${money(o.price)} • ${paid} • ${rest}`];
  }
  const orderSource = () => {
    const L = filteredOrders(); if (!L.length) return null;
    return { id: 'orders', file: 'order-list', title: `${t('o_list_t')} (${t('o_' + S.ordTab)})`, toggles: [['qty', 'sl_qty'], ['orderPhone', 'phone'], ['orderMoney', 'o_sum']],
      build: (opt, label) => ({ qty: opt.qty, price: false, blocks: L.map((o) => ({
        head: `#${num(o.no)} ${clip(o.name, 120)}`, cont: t('sl_cont'),
        meta: [opt.orderPhone ? o.phone : '', clip(o.village, 80), fmtDate(o.date)].filter(Boolean).join(' • '),
        items: o.items.map((i, k) => ({ no: label(k + 1), name: i.n, qty: num(i.q) })),
        sums: opt.orderMoney ? orderSums(o) : [] })) }) };
  };
  const openSlips = (src) => { if (src) slips.open(src); else toast(t('sl_empty')); };

  /* ---------- events ---------- */
  function handle(act, el) {
    const id = el.dataset.id, o = id ? S.orders.find((z) => z.id === id) : null, s = id ? S.stock.find((z) => z.id === id) : null;
    switch (act) {
      case 'o_seg': S.oseg = el.dataset.s; rerender(true); return true;
      case 'o_status': S.ordTab = el.dataset.s; renderResults(); return true;
      case 'st_mode': S.stMode = el.dataset.m; renderStock(); return true;
      case 'o_open': if (o) orderSheet(o); return true;
      case 'o_edit': if (o) orderForm(o); return true;
      case 'o_save': saveOrder(id); return true;
      case 'o_additem': { const box = $('#o_items'); box.insertAdjacentHTML('beforeend', itemRow()); const f = box.lastElementChild.querySelector('.oi-n'); f.scrollIntoView({ block: 'center' }); f.focus(); return true; }
      case 'o_delitem': { const row = el.closest('.irow'); if ($$('#o_items .irow').length > 1) row.remove(); else { row.querySelector('.oi-n').value = ''; row.querySelector('.oi-q').value = '1'; } return true; }
      case 'o_amount': if (o) amountSheet(el.dataset.kind, o); return true;
      case 'o_doamount': doAmount(); return true;
      case 'o_delpay': if (o) { patch(o, { pays: o.pays.filter((_, k) => k !== Number(el.dataset.i)) }); orderSheet(o); toast(t('saved')); } return true;
      case 'o_ready': if (o) { patch(o, { status: 'ready' }); orderSheet(o); toast(t('saved')); } return true;
      case 'o_pending': if (o) { patch(o, { status: 'pending' }); orderSheet(o); toast(t('saved')); } return true;
      case 'o_reopen': if (o) { patch(o, { status: el.dataset.s === 'pending' ? 'pending' : 'ready', doneDate: '' }); orderSheet(o); toast(t('saved')); } return true;
      case 'o_hand': if (o) handover(o); return true;
      case 'o_gotall': if (o && orderDue(o) > 0.004) endOrder(o, 'done', { pays: [...o.pays, { a: orderDue(o), d: today(), t: Date.now() }] }); return true;
      case 'o_toledger': if (o && orderDue(o) > 0.004) toLedger(o); return true;
      case 'o_refunddone': if (o && orderDue(o) < -0.004) endOrder(o, 'done', { pays: [...o.pays, { a: orderDue(o), d: today(), t: Date.now() }] }); return true;
      case 'o_cancel': if (o) cancelOrder(o); return true;
      case 'o_cancel_keep': if (o) endOrder(o, 'cancelled'); return true;
      case 'o_cancel_refund': if (o) endOrder(o, 'cancelled', { pays: [...o.pays, { a: -paidSum(o), d: today(), t: Date.now() }] }); return true;
      case 'o_receipt': if (o) receipt(o).catch(fail); return true;
      case 'o_del': if (o) openSheet(`<h2>${t('o_confirm_del')}</h2><p>#${num(o.no)} · ${esc(o.name)}</p><div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn red" data-act="o_delyes" data-id="${esc(id)}">${t('yes_del')}</button></div>`); return true;
      case 'o_delyes': deleteDoc(orderDoc(id)).catch(fail); S.orders = S.orders.filter((z) => z.id !== id); closeSheet(); refresh(); toast(t('deleted')); return true;
      case 'st_open': if (s) stockSheet(s); return true;
      case 'st_toggle': if (s) { s.done = !s.done; updateDoc(stockDoc(id), { done: s.done }).catch(fail); renderStock(); } return true;
      case 'st_save': saveStock(id, el.dataset.more === '1'); return true;
      case 'st_del': if (s) openSheet(`<h2>${t('st_confirm_del')}</h2><p>${esc(s.name)}</p><div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn red" data-act="st_delyes" data-id="${esc(id)}">${t('yes_del')}</button></div>`); return true;
      case 'st_delyes': deleteDoc(stockDoc(id)).catch(fail); S.stock = S.stock.filter((z) => z.id !== id); closeSheet(); renderStock(); toast(t('deleted')); return true;
      case 'st_cleardone': {
        const L = S.stock.filter((z) => z.done);
        openSheet(`<h2>${t('st_clear_q', { n: num(L.length) })}</h2><div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn red" data-act="st_cleardone_yes">${t('yes_del')}</button></div>`); return true;
      }
      case 'st_cleardone_yes': {
        const L = S.stock.filter((z) => z.done);
        chunk(L, 400).forEach((part) => { const b = writeBatch(db); part.forEach((z) => b.delete(stockDoc(z.id))); b.commit().catch(fail); });
        S.stock = S.stock.filter((z) => !z.done); closeSheet(); renderStock(); toast(t('deleted')); return true;
      }
      case 'st_slip': openSlips(stockSource()); return true;
      case 'o_slip': openSlips(orderSource()); return true;
      case 'st_copy': { const r = stockRows(); if (r.length) copyText(stockText(r), t('st_copied')); return true; }
      case 'st_share': { const r = stockRows(); if (r.length) shareText(stockText(r)); return true; }
      default: return slips.handle(act, el) || list.handle(act, el);
    }
  }
  function onInput(ev) {
    const el = ev.target, id = el.id;
    if (slips.onInput(ev) || list.onInput(ev)) return true;
    if (id === 'oq') { S.oq = el.value; renderResults(); return true; }
    if (ev.isComposing) return false;
    if (id === 'o_amt') { fixDigits(el); amtLive(); return true; }
    if (id === 'o_price') { fixDigits(el); amtHint('o_price', 'price_hint'); return true; }
    if (id === 'o_adv' || id === 's_qty' || el.classList.contains('oi-q')) { fixDigits(el); return true; }
    return false;
  }
  return { normOrder, normStock, cleanOrder, cleanStock, ordersCol, orderDoc, stockCol, stockDoc, pageHTML, after, renderResults, refresh, dashHTML, handle, onInput, onEnter: list.onEnter, closeSlips: slips.close, fab: () => (S.oseg === 'stock' ? stockSheet(null) : orderForm(null)) };
}
