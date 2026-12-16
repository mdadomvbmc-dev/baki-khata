// The hand-written "mal talika" (name, quantity, unit, price). Saved on this device while typing.
const UNITS = ['pc', 'bundle', 'box', 'packet', 'dozen', 'kg', 'liter', 'carton', ''];
const blank = (u = 'pc') => ({ n: '', q: '', u, p: '' });

export function initSlipList({ S, $, esc, t, num, toast, openSheet, closeSheet, ico, slips, stockItems }) {
  let items = [blank()], owner = null;
  const key = () => `bk_slip_${S.user.uid}`;
  const clean = (i) => ({ n: String(i.n || ''), q: String(i.q || ''), u: UNITS.includes(i.u) ? i.u : 'pc', p: String(i.p || '') });
  function load() {
    if (owner === S.user.uid) return;
    owner = S.user.uid; items = [blank()];
    try { const v = JSON.parse(localStorage.getItem(key())); if (Array.isArray(v) && v.length) items = v.map(clean); } catch { /* first use */ }
  }
  const save = () => { try { localStorage.setItem(key(), JSON.stringify(items)); } catch { toast(t('sl_nosave')); } };
  const unit = (u) => (u ? t('un_' + u) : '—');

  const rowHTML = (it, k) => `<div class="slr" data-i="${k}"><span class="slr-no">${num(k + 1)}</span>
    <input class="slr-n" data-f="n" placeholder="${esc(t('sl_name'))}" aria-label="${esc(t('sl_name'))}" value="${esc(it.n)}" maxlength="200" autocomplete="off" enterkeyhint="next">
    <button type="button" class="slr-x" data-act="sl_del" aria-label="${esc(t('delete'))}">×</button>
    <input class="slr-q" data-f="q" placeholder="${esc(t('sl_how'))}" aria-label="${esc(t('sl_qty'))}" value="${esc(it.q)}" maxlength="20" inputmode="decimal" autocomplete="off" enterkeyhint="next">
    <select class="slr-u" data-f="u" aria-label="${esc(t('sl_unit'))}">${UNITS.map((u) => `<option value="${u}" ${u === it.u ? 'selected' : ''}>${unit(u)}</option>`).join('')}</select>
    <input class="slr-p" data-f="p" placeholder="${esc(t('sl_price'))}" aria-label="${esc(t('sl_price'))}" value="${esc(it.p)}" maxlength="15" inputmode="decimal" autocomplete="off" enterkeyhint="next"></div>`;
  const pageHTML = () => { load(); return `<p class="note">${t('sl_hint')}</p><div id="slip_rows">${items.map(rowHTML).join('')}</div>
    <div class="row" style="margin-bottom:8px"><button class="btn sec" data-act="sl_add">+ ${t('sl_add')}</button><button class="btn sec" data-act="sl_stock">${t('sl_from_stock')}</button></div>
    <button class="btn full" data-act="sl_view" style="margin-bottom:8px">${ico('print')}${t('sl_make')}</button>
    <button class="btn red full" data-act="sl_clear">${t('sl_clear')}</button>`; };
  const draw = () => { const box = $('#slip_rows'); if (box) box.innerHTML = items.map(rowHTML).join(''); };
  const focusName = (k) => { const e = $(`.slr[data-i="${k}"] .slr-n`); if (e) { e.scrollIntoView({ block: 'center' }); e.focus(); } };
  function add() {
    items.push(blank(items[items.length - 1]?.u ?? 'pc'));
    save(); draw(); focusName(items.length - 1);
  }

  const source = () => ({ id: 'list', file: 'mal-talika', title: t('sl_t_list'), toggles: [['qty', 'sl_qty'], ['price', 'sl_price']],
    build: (opt, label) => ({ qty: opt.qty, price: opt.price,
      blocks: items.filter((i) => i.n.trim()).map((i, k) => ({ no: label(k + 1), name: i.n.trim(), qty: i.q.trim() ? `${i.q.trim()} ${i.u ? unit(i.u) : ''}`.trim() : '', price: i.p.trim() })) }) });

  function handle(act, el) {
    if (act === 'sl_add') { add(); return true; }
    if (act === 'sl_del') { items.splice(Number(el.closest('.slr').dataset.i), 1); if (!items.length) items = [blank()]; save(); draw(); return true; }
    if (act === 'sl_view') { if (items.some((i) => i.n.trim())) slips.open(source()); else { toast(t('sl_empty')); focusName(0); } return true; }
    if (act === 'sl_stock') { // add the stock list (not yet in this list) so prices can be written next to it
      const have = new Set(items.map((i) => i.n.trim().toLowerCase()));
      const more = stockItems().filter((r) => !have.has(r.name.toLowerCase())).map((r) => ({ n: r.name, q: String(r.q), u: '', p: '' }));
      if (!more.length) { toast(t('sl_nothing')); return true; }
      items = [...items.filter((i) => i.n.trim() || i.q.trim() || i.p.trim()), ...more]; save(); draw(); return true;
    }
    if (act === 'sl_clear') { openSheet(`<h2>${t('sl_clear_q')}</h2><div class="row"><button class="btn sec" data-act="close">${t('cancel')}</button><button class="btn red" data-act="sl_clear_yes">${t('yes_del')}</button></div>`); return true; }
    if (act === 'sl_clear_yes') { items = [blank()]; save(); draw(); closeSheet(); return true; }
    return false;
  }
  function onInput(ev) {
    const f = ev.target.dataset && ev.target.dataset.f, row = f && ev.target.closest('.slr');
    if (!row) return false;
    items[Number(row.dataset.i)][f] = ev.target.value; save();
    return true;
  }
  // Enter: name -> quantity -> price -> next line (a new one after the last)
  function onEnter(ev) {
    const row = ev.target.closest && ev.target.closest('.slr'), f = row && ev.target.dataset.f;
    if (!f) return false;
    ev.preventDefault();
    const k = Number(row.dataset.i);
    if (f === 'n') row.querySelector('.slr-q').focus();
    else if (f !== 'p') row.querySelector('.slr-p').focus();
    else if (k === items.length - 1) add();
    else focusName(k + 1);
    return true;
  }
  return { pageHTML, handle, onInput, onEnter };
}
