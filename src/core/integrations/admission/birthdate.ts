// Reads a birth date typed by a customer in any of the usual ways (Bangla or English digits,
// "12-05-2014", "১২/৫/১৪"-style separators, "12 May 2014", "১২ মে ২০১৪", "2014-05-12").
// Returns ISO "YYYY-MM-DD" or null. Day-first, as people write it here; if that cannot be a real
// date the other order is tried ("05/13/2014" can only mean 13 May).

const BN = "০১২৩৪৫৬৭৮৯";
const ascii = (s: string) => s.replace(/[০-৯]/g, (d) => String(BN.indexOf(d)));
const NOT_BN = "(?<![\\u0980-\\u09FF])";
const NOT_BN_AFTER = "(?![\\u0980-\\u09FF])";

const MONTHS: [RegExp, number][] = [
  [new RegExp(`${NOT_BN}(জানুয়ারি|জানুয়ারী|জানুআরি|জানুআরী|জানু)${NOT_BN_AFTER}|\\bjan(uary)?\\b`, "i"), 1],
  [new RegExp(`${NOT_BN}(ফেব্রুয়ারি|ফেব্রুয়ারী|ফেব্রুআরি|ফেব্রুআরী|ফেব্রু)${NOT_BN_AFTER}|\\bfeb(ruary)?\\b`, "i"), 2],
  [new RegExp(`${NOT_BN}মার্চ${NOT_BN_AFTER}|\\bmar(ch)?\\b`, "i"), 3],
  [new RegExp(`${NOT_BN}এপ্রিল${NOT_BN_AFTER}|\\bapr(il)?\\b`, "i"), 4],
  [new RegExp(`${NOT_BN}মে${NOT_BN_AFTER}|\\bmay\\b`, "i"), 5],
  [new RegExp(`${NOT_BN}জুন${NOT_BN_AFTER}|\\bjun(e)?\\b`, "i"), 6],
  [new RegExp(`${NOT_BN}জুলাই${NOT_BN_AFTER}|\\bjul(y)?\\b`, "i"), 7],
  [new RegExp(`${NOT_BN}(আগস্ট|আগষ্ট)${NOT_BN_AFTER}|\\baug(ust)?\\b`, "i"), 8],
  [new RegExp(`${NOT_BN}সেপ্টেম্বর${NOT_BN_AFTER}|\\bsep(t|tember)?\\b`, "i"), 9],
  [new RegExp(`${NOT_BN}অক্টোবর${NOT_BN_AFTER}|\\boct(ober)?\\b`, "i"), 10],
  [new RegExp(`${NOT_BN}নভেম্বর${NOT_BN_AFTER}|\\bnov(ember)?\\b`, "i"), 11],
  [new RegExp(`${NOT_BN}ডিসেম্বর${NOT_BN_AFTER}|\\bdec(ember)?\\b`, "i"), 12],
];

function iso(y: number, m: number, d: number, now: Date): string | null {
  if (!Number.isInteger(y) || y < 1930 || y > now.getUTCFullYear()) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  if (dt.getTime() > now.getTime()) return null;
  return `${y}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function parseBirthDate(text: string, opts: { bare8?: boolean } = {}, now: Date = new Date()): string | null {
  const t = ascii(text).toLowerCase();

  // 2014-05-12 / 2014/5/12
  let m = t.match(/(?<!\d)(\d{4})\s*[\/.\-,\s]\s*(\d{1,2})\s*[\/.\-,\s]\s*(\d{1,2})(?!\d)/);
  if (m) {
    const r = iso(+m[1], +m[2], +m[3], now);
    if (r) return r;
  }

  // a month written as a word, with a day and a 4-digit year in any order
  for (const [re, mo] of MONTHS) {
    if (!re.test(t)) continue;
    const y = t.match(/(?<!\d)((?:19|20)\d{2})(?!\d)/);
    if (!y) return null;
    const rest = t.replace(y[0], " ");
    const d = rest.match(/(?<!\d)(\d{1,2})(?!\d)/);
    return d ? iso(+y[1], mo, +d[1], now) : null;
  }

  // 12-05-2014 / 12/5/2014 / 12.05.2014 / 12 05 2014
  m = t.match(/(?<!\d)(\d{1,2})\s*[\/.\-,\s]\s*(\d{1,2})\s*[\/.\-,\s]\s*(\d{4})(?!\d)/);
  if (m) return iso(+m[3], +m[2], +m[1], now) ?? iso(+m[3], +m[1], +m[2], now);

  // 12052014 on its own
  if (opts.bare8) {
    m = t.trim().match(/^(\d{2})(\d{2})(\d{4})$/);
    if (m) return iso(+m[3], +m[2], +m[1], now) ?? iso(+m[3], +m[1], +m[2], now);
  }
  return null;
}

/** The text without any "12-05-2014"-style dates, so a mobile number beside one is not glued to it. */
export function withoutDates(text: string): string {
  return ascii(text).replace(/(?<!\d)\d{1,4}\s*[\/.\-]\s*\d{1,2}\s*[\/.\-]\s*\d{1,4}(?!\d)/g, " ");
}
