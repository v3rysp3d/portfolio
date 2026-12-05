import crypto from 'node:crypto';

/**
 * Capability tokens for the interview gate (approval links and magic links).
 * A token is 32 random bytes; only its SHA-256 hash is ever persisted, so a
 * database leak does not leak working links. Lookups hash what was presented
 * and match on the hash, which also makes the comparison timing-safe by
 * construction (the attacker cannot choose the hash's prefix).
 */
export interface MintedToken {
  /** Goes into the emailed URL. Never stored. */
  raw: string;
  /** Stored in the database. */
  hash: string;
}

export function hashToken(raw: string): string {
  return crypto.createHash('sha256').update(raw).digest('hex');
}

export function mintToken(): MintedToken {
  const raw = crypto.randomBytes(32).toString('base64url');
  return { raw, hash: hashToken(raw) };
}
