export function fmtDate(d: Date | string | null | undefined) {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
}

export function fmtDateTime(d: Date | string | null | undefined) {
  if (!d) return "—";
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleString("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export function fmtMoney(v: string | number | null | undefined, currency = "INR") {
  if (v === null || v === undefined || v === "") return "—";
  const n = typeof v === "string" ? Number(v) : v;
  return new Intl.NumberFormat("en-IN", { style: "currency", currency, maximumFractionDigits: 2 }).format(n);
}

export const isoDate = (d: Date | string | null | undefined) => (d ? new Date(d).toISOString().slice(0, 10) : "");

/** Acronyms that stay upper case when an enum value is turned into a label ("QC", not "Qc"). */
const ACRONYMS = new Set(["qc", "upi", "id", "ids", "pdf", "csv", "gst", "tds", "neft", "rtgs", "imps"]);
export const humanize = (s: string) =>
  s
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b[a-z]+\b/g, (w) => (ACRONYMS.has(w) ? w.toUpperCase() : w))
    .replace(/^\w/, (c) => c.toUpperCase());

/** "1 row", "3 rows", "1,204 work records": a count with its noun in the right number. */
export function plural(n: number, noun: string, many = `${noun}s`) {
  return `${n.toLocaleString("en-IN")} ${n === 1 ? noun : many}`;
}
