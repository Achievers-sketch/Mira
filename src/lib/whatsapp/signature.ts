import { createHmac, timingSafeEqual } from "node:crypto";

/** Verifies Meta's X-Hub-Signature-256 header ("sha256=<hex>") against the raw request body. */
export function verifySignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!header || !appSecret) return false;
  const [scheme, sig] = header.split("=");
  if (scheme !== "sha256" || !sig || !/^[0-9a-f]{64}$/i.test(sig)) return false;
  const expected = createHmac("sha256", appSecret).update(rawBody, "utf8").digest();
  const given = Buffer.from(sig, "hex");
  return given.length === expected.length && timingSafeEqual(given, expected);
}

/** One-time link codes are stored only as an HMAC, so a database leak cannot reveal live codes. */
export function hashLinkCode(code: string, secret: string): string {
  return createHmac("sha256", secret).update(code.trim().toUpperCase(), "utf8").digest("hex");
}

const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
export function newLinkCode(random: (n: number) => Uint8Array): string {
  const bytes = random(8);
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join("");
}
