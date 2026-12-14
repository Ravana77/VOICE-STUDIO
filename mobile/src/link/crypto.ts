// Envelope encryption for the phone link: XSalsa20-Poly1305 (NaCl secretbox), the same as PyNaCl on the computer.
import nacl from "tweetnacl";
import { b64urlDecode, packFrame, unpackFrame } from "../../../shared/src/link";

let prngSet = false;

/** tweetnacl needs a secure random source; the app passes expo-crypto's, tests pass Node's. */
export function useRandomSource(getRandomBytes: (n: number) => Uint8Array) {
  nacl.setPRNG((out: Uint8Array, n: number) => {
    const bytes = getRandomBytes(n);
    for (let i = 0; i < n; i++) out[i] = bytes[i];
  });
  prngSet = true;
}

export function keyFromText(key: string): Uint8Array {
  const bytes = b64urlDecode(key);
  if (bytes.length !== nacl.secretbox.keyLength) throw new Error("The link key is damaged. Pair this phone again.");
  return bytes;
}

export function seal(key: Uint8Array, header: object, body?: Uint8Array): Uint8Array {
  if (!prngSet) throw new Error("No random source for encryption");
  const nonce = nacl.randomBytes(nacl.secretbox.nonceLength);
  const box = nacl.secretbox(packFrame(header, body), nonce, key);
  const out = new Uint8Array(nonce.length + box.length);
  out.set(nonce);
  out.set(box, nonce.length);
  return out;
}

export function openSealed<T>(key: Uint8Array, data: Uint8Array): { header: T; body: Uint8Array } {
  const nonce = data.subarray(0, nacl.secretbox.nonceLength);
  const frame = nacl.secretbox.open(data.subarray(nacl.secretbox.nonceLength), nonce, key);
  if (!frame) throw new Error("The computer's answer couldn't be decrypted.");
  return unpackFrame<T>(frame);
}

export function randomId(): string {
  return Array.from(nacl.randomBytes(12), (b) => b.toString(16).padStart(2, "0")).join("");
}
