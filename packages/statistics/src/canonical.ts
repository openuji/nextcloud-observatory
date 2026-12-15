import { createHash } from "node:crypto";

/** Object keys are unordered. Array order is meaningful and is never changed here. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (value !== null && typeof value === "object") {
    return `{${Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => a.localeCompare(b, "en"))
      .map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}
export const digest = (value: unknown): string =>
  createHash("sha256").update(canonical(value)).digest("hex");
export const unique = (values: string[]): string[] =>
  [...new Set(values)].sort();
export const byId = <T extends { id: string }>(a: T, b: T): number =>
  a.id.localeCompare(b.id, "en");

export function deduplicate<T extends { id: string }>(
  values: T[],
  kind: string,
): T[] {
  const found = new Map<string, T>();
  for (const value of values) {
    const previous = found.get(value.id);
    if (previous && canonical(previous) !== canonical(value))
      throw new Error(`Conflicting immutable ${kind}: ${value.id}`);
    found.set(value.id, value);
  }
  return [...found.values()];
}
