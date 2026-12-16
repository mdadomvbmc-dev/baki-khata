// 2-strip A4 slips: drawing, full-screen preview and Print / PDF / JPG.
// The preview, the JPG, the PDF and the print-out are all drawn by the same function, so they always match.
import { PAGE, CW, fontOf, layout } from './slip-layout.js';

const EXPORT_SCALE = 4 / 3; // 200 dpi
const OPT_KEY = 'bk_slip_opt';
const DEF = { shop: '', titles: {}, num: 'bn', fs: 26, qty: true, price: true, orderMoney: true, orderPhone: true, who: true, date: true, cut: true };

export function drawPage(ctx, L, page, scale, cut, label) {
  const { W, H, M, TOP, BOT, PAD } = PAGE;
  ctx.setTransform(scale, 0, 0, scale, 0, 0);
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H);
  ctx.textBaseline = 'middle';
  const text = (s, x, y, size, bold, max, align = 'left', color = '#000') => {
    ctx.font = fontOf(size, bold); ctx.textAlign = align; ctx.fillStyle = color;
    ctx.fillText(s, x, y, max);
  };
  const rule = (x, y, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, CW, h); };
  for (let side = 0; side < 2; side++) {
    const i = page * 2 + side; if (i >= L.cols.length) break;
    const x0 = side * (W / 2) + M, { head, lh, x, w, small } = L;
    let y = TOP;
    head.shop.forEach((s) => { text(s, x0 + CW / 2, y + head.shopLh / 2, head.shopSize, true, CW, 'center'); y += head.shopLh; });
    head.title.forEach((s) => { text(s, x0 + CW / 2, y + lh / 2, L.fs, true, CW, 'center'); y += lh; });
    rule(x0, y + 2, 2, '#000'); y += 8;
    ctx.fillStyle = '#e9e9e9'; ctx.fillRect(x0, y, CW, lh + 2 * PAD);
    for (const k of ['no', 'name', 'qty', 'price']) head.cols[k].forEach((l) => text(l.x, x0 + x[k], y + PAD + lh / 2, l.s, true, w[k]));
    y += lh + 2 * PAD;
    for (const r of L.cols[i]) {
      const top = y + r.y;
      if (r.kind === 'item') {
        for (const [k, cell] of Object.entries(r.cells)) cell.forEach((l, n) => text(l.x, x0 + x[k], top + PAD + n * lh + lh / 2, l.s, l.bold, w[k], 'left', l.muted ? '#555' : '#000'));
        rule(x0, top + r.h - 1, 1, '#bbb');
      } else {
        if (r.kind === 'group') { ctx.fillStyle = '#f3f3f3'; ctx.fillRect(x0, top, CW, r.h); rule(x0, top, 2, '#555'); }
        const right = r.kind === 'sum';
        r.lines.forEach((l, n) => text(l.x, right ? x0 + CW : x0 + 4, top + PAD + n * lh + lh / 2, l.s, l.bold, CW - 4, right ? 'right' : 'left'));
        if (right) rule(x0, top + r.h - 2, 2, '#555');
      }
    }
    const fy = H - BOT - lh / 2;
    if (L.date) text(L.date, x0, fy, small, false, CW * 0.6, 'left', '#444');
    text(label(i + 1, L.cols.length), x0 + CW, fy, small, false, CW * 0.35, 'right', '#444');
  }
  if (cut) {
    ctx.save(); ctx.strokeStyle = '#999'; ctx.lineWidth = 1.5; ctx.setLineDash([10, 8]);
    ctx.beginPath(); ctx.moveTo(W / 2, 0); ctx.lineTo(W / 2, H); ctx.stroke(); ctx.restore();
  }
}

export function initSlips({ S, $, esc, t, toast, fail, ico, saveFiles, printPdf }) {
  let opt = { ...DEF };
  try { opt = { ...DEF, ...JSON.parse(localStorage.getItem(OPT_KEY)) }; } catch { /* first use */ }
  const keep = () => { try { localStorage.setItem(OPT_KEY, JSON.stringify(opt)); } catch { /* ignore */ } };
  let cur = null, L = null, busy = false, el = null;

  const n = (v) => (opt.num === 'en' ? String(v) : String(v).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]));
  const numLabel = (k) => (opt.num === 'dot' ? '•' : `${n(k)}.`);
  const pageCount = () => Math.ceil(L.cols.length / 2);
  const slipLabel = (i, total) => `${n(i)} / ${n(total)}`;

  async function loadFonts() {
    if (!document.fonts) return;
    await Promise.all(['400', '700'].map((w) => document.fonts.load(`${w} 26px "Hind Siliguri"`, 'বাংলা ০১২৩ ৳ ABC 0123').catch(() => {})));
  }
  function makeLayout() {
    const m = document.createElement('canvas').getContext('2d');
    const measure = (s, font) => { m.font = font; return m.measureText(s).width; };
    const model = cur.build(opt, numLabel);
    const d = new Date(), p2 = (v) => String(v).padStart(2, '0');
    return layout({ ...model,
      shop: opt.shop.trim() || S.settings.shop || t('app'),
      title: (opt.titles[cur.id] || '').trim() || cur.title,
      date: opt.date ? n(`${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`) : '',
      heads: { no: opt.num === 'dot' ? '' : t('sl_no'), name: t('sl_name'), qty: t('sl_qty'), price: t('sl_price') } }, opt.fs, measure);
  }
  const paint = (canvas, page, scale) => {
    canvas.width = Math.round(PAGE.W * scale); canvas.height = Math.round(PAGE.H * scale);
    drawPage(canvas.getContext('2d'), L, page, scale, opt.cut, slipLabel);
  };

  function render() {
    if (!cur) return;
    L = makeLayout();
    const box = el.querySelector('.slv-pages'); box.innerHTML = '';
    for (let p = 0; p < pageCount(); p++) { const c = document.createElement('canvas'); paint(c, p, 0.8); box.appendChild(c); }
    el.querySelector('.slv-info').textContent = t('sl_info', { p: n(pageCount()), s: n(L.cols.length) });
  }

  /* ---------- export ---------- */
  function jpegs() { // one canvas at a time keeps memory low on phones
    const c = document.createElement('canvas'), out = [];
    for (let p = 0; p < pageCount(); p++) { paint(c, p, EXPORT_SCALE); out.push(c.toDataURL('image/jpeg', 0.93)); }
    c.width = c.height = 0;
    return out;
  }
  async function makePdf(images) {
    const { jsPDF } = await import('jspdf');
    const pdf = new jsPDF({ unit: 'mm', format: 'a4', compress: true });
    images.forEach((img, i) => { if (i) pdf.addPage(); pdf.addImage(img, 'JPEG', 0, 0, 210, 297); });
    return pdf.output('blob');
  }
  async function output(kind) {
    if (busy || !cur) return;
    busy = true; el.classList.add('busy'); toast(t('rp_busy'));
    try {
      await new Promise((r) => setTimeout(r, 60)); // let the message appear
      const images = jpegs(), base = `${cur.file}-${Date.now()}`;
      if (kind === 'jpg') await saveFiles(await Promise.all(images.map(async (u, i) => ({ blob: await (await fetch(u)).blob(), name: `${base}-${i + 1}.jpg` }))));
      else if (kind === 'pdf') await saveFiles([{ blob: await makePdf(images), name: `${base}.pdf` }]);
      else await printPdf(() => makePdf(images), images, `${base}.pdf`);
    } catch (e) {
      if (!/cancel/i.test(e && e.message)) fail(e); // closing the share sheet is not an error
    } finally { busy = false; if (el) el.classList.remove('busy'); }
  }

  /* ---------- preview screen ---------- */
  function optionsHTML() {
    const chk = (k, label) => `<label class="slv-chk"><input type="checkbox" data-slo="${k}" ${opt[k] ? 'checked' : ''}><span>${label}</span></label>`;
    const sel = (k, label, list) => `<label class="slv-f">${label}<select data-slo="${k}">${list.map(([v, l]) => `<option value="${v}" ${String(opt[k]) === String(v) ? 'selected' : ''}>${l}</option>`).join('')}</select></label>`;
    return `<label class="slv-f wide">${t('sl_shop')}<input data-slo="shop" value="${esc(opt.shop)}" placeholder="${esc(S.settings.shop || t('app'))}" maxlength="80"></label>
      <label class="slv-f wide">${t('sl_title')}<input data-slo="title" value="${esc(opt.titles[cur.id] || '')}" placeholder="${esc(cur.title)}" maxlength="60"></label>
      ${sel('num', t('sl_num'), [['bn', '১, ২, ৩'], ['en', '1, 2, 3'], ['dot', t('sl_bullet')]])}${sel('fs', t('sl_size'), [[22, t('sl_small')], [26, t('sl_medium')], [30, t('sl_large')]])}
      <div class="slv-checks wide">${cur.toggles.map(([k, label]) => chk(k, t(label))).join('')}${chk('date', t('date'))}${chk('cut', t('sl_cut'))}</div>`;
  }
  async function open(source) {
    close();
    cur = source;
    el = document.createElement('div');
    el.id = 'slipv';
    el.innerHTML = `<div class="slv-top"><button type="button" data-act="sl_close" aria-label="${esc(t('back'))}">‹</button><div><b>${esc(t('sl_preview'))}</b><small class="slv-info"></small></div></div>
      <div class="slv-body"><details class="slv-opt card"><summary>⚙ ${t('sl_settings')}</summary><div class="slv-grid">${optionsHTML()}</div></details><div class="slv-pages"></div></div>
      <div class="slv-act"><button class="btn" data-act="sl_out" data-k="print">${ico('print')}${t('sl_print')}</button><button class="btn sec" data-act="sl_out" data-k="pdf">${ico('report')}PDF</button><button class="btn sec" data-act="sl_out" data-k="jpg">${ico('image')}JPG</button></div>`;
    document.body.appendChild(el);
    document.body.classList.add('slv-open');
    const mine = el;
    await loadFonts();
    if (el === mine) render();
  }
  function close() {
    if (!el) return false;
    el.remove(); el = null; cur = null; L = null;
    document.body.classList.remove('slv-open');
    return true;
  }
  let timer;
  function onInput(ev) {
    const f = ev.target, k = f.dataset && f.dataset.slo;
    if (!k || !cur) return false;
    if (k === 'title') opt.titles = { ...opt.titles, [cur.id]: f.value };
    else opt[k] = f.type === 'checkbox' ? f.checked : k === 'fs' ? Number(f.value) : f.value;
    keep(); clearTimeout(timer); timer = setTimeout(render, 200);
    return true;
  }
  function handle(act, target) {
    if (act === 'sl_close') { close(); return true; }
    if (act === 'sl_out') { output(target.dataset.k); return true; }
    return false;
  }
  return { open, close, onInput, handle };
}
