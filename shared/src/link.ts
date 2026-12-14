// Phone link protocol pieces that need no crypto library: the pairing code and the frame inside
// each encrypted envelope. Mirrors backend/voice_studio/phone_link.py.
//
// Envelope = nonce(24) || XSalsa20-Poly1305(frame); frame = u32 big-endian header length || JSON header || body.

export const LINK_PROTOCOL = 1;

export interface Pairing {
  hosts: string[];
  port: number;
  deviceId: string;
  key: string; // base64url, 32 bytes
  computer: string;
}

export function parsePairing(uri: string): Pairing {
  const text = uri.trim();
  const m = /^voicestudio:\/\/link\?(.*)$/.exec(text);
  if (!m) throw new Error("That isn't a Voice Studio pairing code.");
  const q: Record<string, string> = {};
  for (const part of m[1].split("&")) {
    const i = part.indexOf("=");
    if (i > 0) q[part.slice(0, i)] = decodeURIComponent(part.slice(i + 1).replace(/\+/g, " "));
  }
  if (q.v !== String(LINK_PROTOCOL)) throw new Error("This pairing code is from a different Voice Studio version.");
  const hosts = (q.h ?? "").split(",").map((h) => h.trim()).filter((h) => /^[0-9a-fA-F.:]+$/.test(h) || /^[a-z0-9.-]+$/i.test(h));
  const port = Number(q.p);
  if (!hosts.length || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error("This pairing code has no computer address.");
  if (!/^[0-9a-f]{16,64}$/.test(q.d ?? "")) throw new Error("This pairing code is damaged.");
  if (!/^[A-Za-z0-9_-]{43}$/.test(q.k ?? "")) throw new Error("This pairing code is damaged.");
  return { hosts, port, deviceId: q.d, key: q.k, computer: (q.n ?? "Computer").slice(0, 40) };
}

export interface RequestHeader {
  v: number;
  ts: number;
  id: string;
  method: string;
  path: string;
  content_type?: string;
  multipart?: { fields: Record<string, string>; file_field: string; filename: string; mime: string };
}

export interface ResponseHeader {
  v: number;
  id: string;
  status: number;
  content_type: string;
  disposition?: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function packFrame(header: object, body: Uint8Array = new Uint8Array()): Uint8Array {
  const raw = enc.encode(JSON.stringify(header));
  const out = new Uint8Array(4 + raw.length + body.length);
  new DataView(out.buffer).setUint32(0, raw.length, false);
  out.set(raw, 4);
  out.set(body, 4 + raw.length);
  return out;
}

export function unpackFrame<T = unknown>(frame: Uint8Array): { header: T; body: Uint8Array } {
  if (frame.length < 4) throw new Error("short frame");
  const n = new DataView(frame.buffer, frame.byteOffset, frame.byteLength).getUint32(0, false);
  if (n > frame.length - 4 || n > 64 * 1024) throw new Error("bad header length");
  return { header: JSON.parse(dec.decode(frame.subarray(4, 4 + n))) as T, body: frame.subarray(4 + n) };
}

export function b64urlEncode(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function b64urlDecode(text: string): Uint8Array {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (text.length % 4)) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
