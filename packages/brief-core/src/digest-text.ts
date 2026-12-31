import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
export function digestText(text: string): string {
  const hash = sha256(utf8ToBytes(text));
  return bytesToHex(hash);
}
