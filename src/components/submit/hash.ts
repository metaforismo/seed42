/**
 * SHA-256 of a local file, computed in the browser with crypto.subtle. The file is read into memory and never
 * leaves the machine: there is no network call in here.
 */
export async function sha256File(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Human file size, for the note under the row. */
export function fmtBytes(n: number): string {
  if (n < 1024) return `${n} bytes`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

/** Files larger than this are refused: hashing reads the whole file into memory. */
export const MAX_HASH_BYTES = 2 * 1024 * 1024 * 1024;
