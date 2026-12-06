import { z } from "zod";
import { BadRequest } from "../errors";

export function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  const flat = z.flattenError(r.error);
  const first = r.error.issues[0];
  throw BadRequest(first ? first.message : "Invalid input", flat.fieldErrors as Record<string, string[]>);
}
