/**
 * Text normalization and phrase/fact matching (spec §3 evidence discipline).
 * NFC, trim, collapse whitespace. Case-insensitive membership because the
 * reviewed phrase list is the authority, not string casing.
 */
export function normalizeText(s: string): string {
  return s.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** Exact membership after normalization. Unrecognized alternatives go to review. */
export function matchesAcceptedPhrase(text: string, acceptedPhrases: string[]): boolean {
  const t = normalizeText(text);
  return acceptedPhrases.some((p) => normalizeText(p) === t);
}

/** Typed fact comparison with unit conversion for byte sizes (spec R04 and controls). */
export function structuredFactsEqual(observed: Record<string, unknown>, expected: Record<string, unknown>): boolean {
  const norm = (v: unknown): unknown => {
    if (typeof v === "number") return v;
    if (typeof v === "string") {
      const b = toBytes(v);
      return Number.isNaN(b) ? v : b;
    }
    return v;
  };
  const obs: Record<string, unknown> = {};
  const exp: Record<string, unknown> = {};
  for (const k of new Set([...Object.keys(observed), ...Object.keys(expected)])) {
    obs[k] = norm(observed[k]);
    exp[k] = norm(expected[k]);
    if (k === "types" && Array.isArray(obs[k]) && Array.isArray(exp[k])) {
      // MIME type vs shorthand: "application/pdf" and "pdf" name the same type.
      const strip = (arr: string[]) => arr.map((t) => t.toLowerCase().replace(/^application\//, "")).sort();
      obs[k] = strip(obs[k] as string[]);
      exp[k] = strip(exp[k] as string[]);
    }
  }
  return JSON.stringify(sortKeys(obs)) === JSON.stringify(sortKeys(exp));
}

/** Accepts raw byte counts or "<n> mb|mib|kb|kib|gb|gib" strings; returns bytes. */
export function toBytes(v: number | string): number {
  if (typeof v === "number") return v;
  const m = /^(\d+(?:\.\d+)?)\s*(b|kb|kib|mb|mib|gb|gib)$/i.exec(v.trim());
  if (!m) return Number.NaN;
  const n = Number(m[1]);
  const unit = (m[2] ?? "b").toLowerCase();
  const mult: Record<string, number> = { b: 1, kb: 1e3, mb: 1e6, gb: 1e9, kib: 1024, mib: 1024 ** 2, gib: 1024 ** 3 };
  return Math.round(n * (mult[unit] ?? 1));
}

function sortKeys(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(obj).sort()) out[k] = obj[k];
  return out;
}
