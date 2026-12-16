// 2-strip A4 list: pure layout (no DOM), so it can be tested in Node. Units: A4 at 150 per inch.
// Left strip is filled first, then the right strip, then the next page. Nothing is ever cut:
// long words shrink or break, tall rows continue in the next strip.

export const PAGE = { W: 1240, H: 1754, M: 34, TOP: 40, BOT: 40, GAP: 10, PAD: 8 };
export const CW = PAGE.W / 2 - 2 * PAGE.M; // usable width of one strip

/** Split into user-visible characters, keeping Bangla vowel signs and conjuncts (যুক্তাক্ষর) together. */
export const clusters = (s) => String(s).match(/\P{M}(?:\u09CD\u200D?\P{M}|\p{M}|\u200D)*|\p{M}+/gu) || [];

export const fontOf = (size, bold) => `${bold ? 700 : 400} ${size}px "Hind Siliguri", sans-serif`;

/** Word wrap to `max` width; a word wider than the line is broken between clusters. */
export function wrap(measure, text, max, font) {
  const out = [];
  for (const para of String(text).split(/\n/)) {
    let line = '';
    for (const w of para.split(/\s+/).filter(Boolean)) {
      const both = line ? line + ' ' + w : w;
      if (measure(both, font) <= max) { line = both; continue; }
      if (line) out.push(line);
      line = '';
      for (const c of clusters(w)) {
        if (line && measure(line + c, font) > max) { out.push(line); line = c; } else line += c;
      }
    }
    if (line) out.push(line);
  }
  return out;
}

/** Wrap, but first shrink the text (down to 60%) so numbers and single words are not broken in two. */
function fit(measure, text, max, size, bold) {
  const words = String(text).split(/\s+/).filter(Boolean), min = Math.ceil(size * 0.6);
  let s = size;
  while (s > min && words.some((w) => measure(w, fontOf(s, bold)) > max)) s--;
  return wrap(measure, text, max, fontOf(s, bold)).map((x) => ({ x, s, bold }));
}

/** The largest size (up to `size`) at which the whole text fits on ONE line of width `max`. */
function oneLine(measure, text, max, size) {
  const x = String(text).replace(/\s+/g, ' ').trim(), w = measure(x, fontOf(size, true));
  let s = w > max ? Math.max(1, Math.floor((size * max) / w)) : size;
  while (s > 1 && measure(x, fontOf(s, true)) > max) s--;
  return { x, s };
}

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

/**
 * model = { shop, title, date, qty, price, heads:{no,name,qty,price},
 *           blocks: [ {no,name,sub?,qty?,price?} | {head, meta?, cont, items:[...], sums?:[string]} ] }
 * Returns { cols: [ [row] ], head, x, ... }  (cols = strips)
 */
export function layout(model, fs, measure) {
  const { GAP, PAD, H, TOP, BOT } = PAGE;
  const lh = Math.round(fs * 1.5), small = Math.round(fs * 0.82);
  const items = model.blocks.flatMap((b) => b.items || [b]);
  const widest = (arr, bold, size = fs) => arr.reduce((m, v) => Math.max(m, v ? measure(String(v), fontOf(size, bold)) : 0), 0);

  const noW = Math.ceil(clamp(Math.max(widest(items.map((i) => i.no)), widest([model.heads.no], true, small)) + 4, fs * 1.1, CW * 0.14));
  const qW = model.qty ? Math.ceil(clamp(Math.max(widest(items.map((i) => i.qty)), widest([model.heads.qty], true, small)) + 2, CW * 0.14, CW * 0.27)) : 0;
  const pW = model.price ? Math.ceil(clamp(Math.max(widest(items.map((i) => i.price)), widest([model.heads.price], true, small)) + 2, CW * 0.17, CW * 0.24)) : 0;
  const nameW = CW - noW - GAP - (qW ? qW + GAP : 0) - (pW ? pW + GAP : 0);
  const x = { no: 0, name: noW + GAP, qty: noW + GAP + nameW + GAP, price: CW - pW };
  const w = { no: noW, name: nameW, qty: qW, price: pW };

  // header repeated on every strip
  // shop name and heading are always ONE line each: a long one gets smaller instead of wrapping
  const shop = oneLine(measure, model.shop, CW, Math.round(fs * 1.3));
  const head = {
    shop, shopLh: Math.round(shop.s * 1.5),
    title: oneLine(measure, model.title, CW, fs),
    cols: Object.fromEntries(['no', 'name', 'qty', 'price'].map((k) => [k, w[k] ? fit(measure, model.heads[k], w[k], small, true).slice(0, 1) : []]))
  };
  head.h = head.shopLh + lh + 8 + (lh + 2 * PAD);
  const footH = lh + 6;
  const avail = H - TOP - BOT - head.h - footH; // height for rows in one strip

  const span = (text, size, bold) => wrap(measure, text, CW, fontOf(size, bold)).map((t) => ({ x: t, s: size, bold }));
  const itemRow = (i) => {
    const name = fit(measure, i.name, w.name, fs, false);
    if (i.sub) name.push(...wrap(measure, i.sub, w.name, fontOf(small, false)).map((t) => ({ x: t, s: small, muted: true })));
    return { kind: 'item', cells: { no: [{ x: i.no, s: fs }], name, qty: w.qty && i.qty ? fit(measure, i.qty, w.qty, fs) : [], price: w.price && i.price ? fit(measure, i.price, w.price, fs) : [] } };
  };
  const lines = (r) => (r.kind === 'item' ? Math.max(1, ...Object.values(r.cells).map((c) => c.length)) : r.lines.length);
  const height = (r) => lines(r) * lh + 2 * PAD;
  const slice = (r, a, b) => (r.kind === 'item' ? { kind: 'item', cells: Object.fromEntries(Object.entries(r.cells).map(([k, c]) => [k, c.slice(a, b)])) } : { ...r, lines: r.lines.slice(a, b) });

  const cols = [[]];
  let y = 0;
  const newCol = () => { cols.push([]); y = 0; };
  const push = (r) => { cols[cols.length - 1].push({ ...r, y, h: height(r) }); y += height(r); };
  // place a row; `need` = space wanted to start it, `again` = header to repeat in a new strip
  const place = (row, need = height(row), again = null) => {
    const fresh = () => { newCol(); if (again) push(again); };
    const startH = again ? height(again) : 0;
    if (y + need > avail && y > startH) fresh();
    let r = row;
    while (y + height(r) > avail) {
      const room = Math.floor((avail - y - 2 * PAD) / lh);
      if (room < 1) { fresh(); continue; }
      push(slice(r, 0, room));
      r = slice(r, room, undefined);
      fresh();
    }
    push(r);
  };

  for (const b of model.blocks) {
    if (!b.items) { place(itemRow(b)); continue; }
    const top = { kind: 'group', lines: [...span(b.head, fs, true), ...(b.meta ? span(b.meta, small, false) : [])] };
    const again = { kind: 'group', lines: span(`${b.head} ${b.cont}`, small, true) };
    const rows = b.items.map(itemRow);
    const sums = b.sums && b.sums.length ? { kind: 'sum', lines: b.sums.flatMap((s) => span(s, small, true)) } : null;
    // the order's heading never stands alone at the bottom of a strip
    place(top, height(top) + (rows[0] ? height(rows[0]) : 0));
    // the totals stay with the last item when both fit in one strip
    rows.forEach((r, i) => place(r, height(r) + (sums && i === rows.length - 1 ? height(sums) : 0), again));
    if (sums) place(sums, height(sums), again);
  }
  return { cols, head, x, w, lh, fs, small, avail, date: model.date };
}
