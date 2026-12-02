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

/** International form for wa.me (Bangladesh aware). */
export const intl = (p) => {
  const d = digits(p);
  if (d.startsWith('880')) return d;
  if (d.startsWith('0')) return '88' + d;
  if (d.length === 10 && d.startsWith('1')) return '880' + d;
  return d;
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
