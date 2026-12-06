import type { Db } from "./db";

export type CodeKind = "candidate" | "vendor" | "project" | "assignment" | "import" | "report" | "work" | "rate" | "payable" | "txn" | "adjustment" | "batch";

export const CODE_FORMATS: Record<CodeKind, { prefix: string; width: number }> = {
  candidate: { prefix: "CAND-", width: 4 },
  vendor: { prefix: "VND-", width: 4 },
  project: { prefix: "TSB-PRJ-", width: 4 },
  assignment: { prefix: "ASN-", width: 5 },
  import: { prefix: "IMP-", width: 5 },
  report: { prefix: "RPT-", width: 5 },
  work: { prefix: "WRK-", width: 6 },
  rate: { prefix: "RATE-", width: 5 },
  payable: { prefix: "PAY-", width: 5 },
  txn: { prefix: "TXN-", width: 6 },
  adjustment: { prefix: "ADJ-", width: 5 },
  batch: { prefix: "BAT-", width: 5 },
};

/** Mirror of the SQL tsb_format_code() function, used for display and tests. */
export function formatCode(kind: CodeKind, n: number | bigint): string {
  const { prefix, width } = CODE_FORMATS[kind];
  const s = n.toString();
  return prefix + (s.length >= width ? s : s.padStart(width, "0"));
}

/**
 * Allocates the next permanent ID from the PostgreSQL sequence for `kind`.
 * Sequences are concurrency-safe and never hand out the same value twice
 * (a rolled-back insert leaves a gap; the value is never reused).
 */
export async function nextCode(db: Db, kind: CodeKind): Promise<string> {
  const rows = await db.$queryRaw<{ code: string }[]>`SELECT tsb_next_code(${kind}) AS code`;
  const code = rows[0]?.code;
  if (!code) throw new Error(`Failed to allocate ${kind} code`);
  return code;
}
