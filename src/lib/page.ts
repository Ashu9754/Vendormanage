import "server-only";
import { notFound } from "next/navigation";
import { AppError } from "./errors";

/** Runs a service call for a server page: 404 → notFound(); 403 → { denied }. Other errors propagate to error.tsx. */
export async function load<T>(p: Promise<T>): Promise<{ data: T; denied: false } | { denied: true; message: string }> {
  try {
    return { data: await p, denied: false };
  } catch (e) {
    if (e instanceof AppError && e.status === 404) notFound();
    if (e instanceof AppError && e.status === 403) return { denied: true, message: e.message };
    throw e;
  }
}

export type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export async function flatParams(sp: SearchParams): Promise<Record<string, string | undefined>> {
  const o = await sp;
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
}
