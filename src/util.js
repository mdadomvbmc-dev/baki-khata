// Pure helpers (no DOM / Firebase) so they can be unit-tested in Node.

const BN = '০১২৩৪৫৬৭৮৯';
/** Bangla digits (০-৯) -> English digits (0-9). Everything else is left as is. */
export const bnToEn = (s) => String(s ?? '').replace(/[০-৯]/g, (c) => String(BN.indexOf(c)));

/** Only the digits of a string; Bangla digits are accepted too. */
export const digits = (s) => bnToEn(s).replace(/\D/g, '');

/**
 * Parse a money amount typed in Bangla or English digits.
 * Accepts: "১২০০", "1,200", "৳ 1200.50", "১২০০।৫০" is NOT accepted (returns NaN).
 * Returns NaN if invalid, otherwise a number rounded to 2 decimals.
 */
export function parseAmount(s) {
  let x = bnToEn(s).replace(/[\s,৳٬]/g, '').replace(/tk|taka|টাকা/gi, '');
  if (x === '' || !/^\d*\.?\d*$/.test(x) || x === '.') return NaN;
  const n = parseFloat(x);
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : NaN;
}

/** Normalise a name for comparing/searching: NFC, no zero-width chars, single spaces, lower-case. */
export const normName = (s) => String(s ?? '').normalize('NFC').replace(/[\u200b-\u200d\ufeff]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** Name as it should be stored (keeps case, tidies spaces). */
export const cleanName = (s) => String(s ?? '').normalize('NFC').replace(/[\u200b\ufeff]/g, '').replace(/\s+/g, ' ').trim();

/** Phone as it should be stored: English digits, keeps a leading + and tidies spaces. */
export const cleanPhone = (s) => bnToEn(s).replace(/[^\d+]/g, '').replace(/(?!^)\+/g, '');

/** International form for wa.me / SMS. `cc` = country code (default Bangladesh 880). */
export const intl = (p, cc = '880') => {
  let d = digits(p);
  const c = digits(cc) || '880';
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith(c)) return d;
  if (d.startsWith('0')) return c + d.slice(1);
  return c + d;
};

/**
 * Returns a function entry -> customer key.
 * Same phone = same customer. An entry without a phone joins a customer with the same name
 * only if that name has exactly ONE phone number in the data (otherwise it is ambiguous and
 * stays as a name-only customer).
 */
export function makeKeyer(entries) {
  const byName = new Map();
  for (const e of entries) {
    const d = digits(e.phone);
    if (!d) continue;
    const n = normName(e.name);
    if (!byName.has(n)) byName.set(n, new Set());
    byName.get(n).add(d);
  }
  return (e) => {
    const d = digits(e.phone);
    if (d) return 'p:' + d;
    const n = normName(e.name);
    const set = byName.get(n);
    if (set && set.size === 1) return 'p:' + [...set][0];
    return 'n:' + n;
  };
}

/** Round to 2 decimals (money / quantity) without float noise. */
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

/** Split an array into pages; always returns at least one (empty) page. */
export const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o.length ? o : [[]]; };

/** Fill {placeholders} in one pass (a value that itself contains "{x}" is never re-expanded). */
export const fillTpl = (tpl, vars) => String(tpl).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m));

/* ---------- customer orders ---------- */
/** Total received so far on an order (advance + later payments). */
export const paidSum = (o) => round2((o.pays || []).reduce((s, p) => s + (Number(p.a) || 0), 0));
/**
 * What the customer still owes: null while the price is not decided yet.
 * Negative = money we must give back. A cancelled order owes nothing, so every taka paid is to be returned.
 */
export const orderDue = (o) => (o.status === 'cancelled' ? round2(-paidSum(o)) : o.price == null ? null : round2(o.price - paidSum(o) - (Number(o.moved) || 0)));

/**
 * One purchase list from the shop's own wanted items + the items of waiting customer orders.
 * Same item name (ignoring case/extra spaces) = one row with the summed quantity.
 * -> [{ name, q, shop, cust, who: [[customerName, qty], ...] }] sorted by name
 */
export function mergeItems(shopItems, orders) {
  const m = new Map();
  const row = (name) => { const k = normName(name); if (!m.has(k)) m.set(k, { name: cleanName(name), q: 0, shop: 0, cust: 0, who: new Map() }); return m.get(k); };
  for (const s of shopItems) { const r = row(s.name); r.q += s.qty; r.shop += s.qty; }
  for (const o of orders) {
    for (const i of o.items) {
      const r = row(i.n); r.q += i.q; r.cust += i.q;
      const w = normName(o.name); const prev = r.who.get(w) || [cleanName(o.name), 0]; prev[1] += i.q; r.who.set(w, prev);
    }
  }
  return [...m.values()].map((r) => ({ ...r, q: round2(r.q), shop: round2(r.shop), cust: round2(r.cust), who: [...r.who.values()].map(([n, q]) => [n, round2(q)]) }))
    .sort((a, b) => a.name.localeCompare(b.name, 'bn'));
}

/** Short one-line text, cut at `n` characters. */
export const clip = (s, n) => { const a = [...String(s ?? '')]; return a.length > n ? a.slice(0, n - 1).join('') + '…' : a.join(''); };

/* ---------- validation helpers used when restoring a backup ---------- */
export const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
export const isId = (s) => /^[A-Za-z0-9_-]{1,100}$/.test(String(s ?? ''));
/** Amount that may be negative (a refund); invalid -> 0. */
export const signed = (v) => { const x = String(v ?? '').trim(), neg = x.startsWith('-'), n = parseAmount(neg ? x.slice(1) : x); return Number.isNaN(n) ? 0 : neg ? -n : n; };

/** "HH:MM" (24 h) */
export const isTime = (s) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(s || ''));
