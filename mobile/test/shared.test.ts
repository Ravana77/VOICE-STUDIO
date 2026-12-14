import { readFileSync, writeFileSync } from "fs";
import { resolve } from "path";
import nacl from "tweetnacl";
import { b64urlDecode, b64urlEncode, packFrame, parsePairing, unpackFrame } from "../../shared/src/link";
import { clipTitle, describeDetail, formatBytes, formatDuration } from "../../shared/src/format";
import { keyFromText, openSealed, seal } from "../src/link/crypto";
import { buildPackage, readPackage } from "../src/files/vsvoice";
import { extensionOf, wavSeconds } from "../src/files/store";
import { zipSync, strToU8 } from "fflate";

const vector = JSON.parse(readFileSync(resolve(__dirname, "../../shared/test-vectors/link-v1.json"), "utf8"));

describe("phone link compatibility with the computer", () => {
  it("opens an envelope sealed by the Python backend", () => {
    const { header, body } = openSealed(keyFromText(vector.key), b64urlDecode(vector.sealed));
    expect(header).toEqual(vector.header);
    expect(new TextDecoder().decode(body)).toBe(vector.body);
  });

  it("seals envelopes the same way (round trip, and tampering is caught)", () => {
    const key = keyFromText(vector.key);
    const sealed = seal(key, vector.header, new TextEncoder().encode(vector.body));
    expect(openSealed(key, sealed).header).toEqual(vector.header);
    sealed[sealed.length - 1] ^= 1;
    expect(() => openSealed(key, sealed)).toThrow("couldn't be decrypted");
    expect(() => openSealed(nacl.randomBytes(32), seal(key, {}))).toThrow();
  });

  it("provides an envelope sealed here for the Python tests to open", () => {
    // VS_WRITE_VECTOR=1 npx jest test/shared.test.ts adds sealed_by_js; backend/tests/test_phone_link.py opens it.
    const key = keyFromText(vector.key);
    if (process.env.VS_WRITE_VECTOR) {
      vector.sealed_by_js = b64urlEncode(seal(key, vector.header, new TextEncoder().encode(vector.body)));
      writeFileSync(resolve(__dirname, "../../shared/test-vectors/link-v1.json"), JSON.stringify(vector, null, 2) + "\n");
    }
    expect(openSealed(key, b64urlDecode(vector.sealed_by_js)).header).toEqual(vector.header);
  });

  it("packs frames and base64url like the computer", () => {
    const frame = packFrame({ a: "சோதனை" }, new Uint8Array([1, 2, 3]));
    const { header, body } = unpackFrame(frame);
    expect(header).toEqual({ a: "சோதனை" });
    expect(Array.from(body)).toEqual([1, 2, 3]);
    expect(() => unpackFrame(new Uint8Array([0, 1, 0, 0, 1]))).toThrow("bad header length");
    const bytes = nacl.randomBytes(33);
    expect(b64urlDecode(b64urlEncode(bytes))).toEqual(bytes);
  });

  it("reads pairing codes and refuses bad ones", () => {
    const p = parsePairing(`voicestudio://link?v=1&h=192.168.1.20%2C10.0.0.4&p=8751&d=0123456789abcdef&k=${vector.key}&n=My%20PC`);
    expect(p).toEqual({ hosts: ["192.168.1.20", "10.0.0.4"], port: 8751, deviceId: "0123456789abcdef", key: vector.key, computer: "My PC" });
    expect(() => parsePairing("https://example.com")).toThrow("isn't a Voice Studio pairing code");
    expect(() => parsePairing("voicestudio://link?v=2")).toThrow("different Voice Studio version");
    expect(() => parsePairing(`voicestudio://link?v=1&h=1.2.3.4&p=8751&d=zz&k=${vector.key}`)).toThrow("damaged");
    expect(() => parsePairing(`voicestudio://link?v=1&h=1.2.3.4/evil&p=8751&d=0123456789abcdef&k=${vector.key}`)).toThrow("no computer address");
  });
});

describe("voice files", () => {
  it("round-trips a voice and refuses bad files", () => {
    const pkg = buildPackage({ name: "Amma", language: "ta", ref_text: "வணக்கம்", consent_confirmed_at: "2026-12-14T10:00:00Z" }, "m4a", new Uint8Array([9, 9]), "test");
    const read = readPackage(pkg);
    expect(read.text.name).toBe("Amma");
    expect(read.text.ref_text).toBe("வணக்கம்");
    expect(read.sampleExt).toBe("m4a");
    expect(Array.from(read.sample)).toEqual([9, 9]);
    expect(() => readPackage(new Uint8Array([1, 2, 3]))).toThrow("isn't a Voice Studio voice file");
    const newer = zipSync({ "manifest.json": strToU8(JSON.stringify({ format: "voice-studio-voice", version: 9, name: "x", sample: "sample.wav" })), "sample.wav": new Uint8Array(1) });
    expect(() => readPackage(newer)).toThrow("newer Voice Studio");
    const escape = zipSync({ "manifest.json": strToU8(JSON.stringify({ format: "voice-studio-voice", version: 1, name: "x", sample: "../x.wav" })) });
    expect(() => readPackage(escape)).toThrow("no usable voice sample");
    const many: Record<string, Uint8Array> = {};
    for (let i = 0; i < 10; i++) many[`f${i}`] = new Uint8Array(1);
    expect(() => readPackage(zipSync(many))).toThrow("too large");
  });
});

describe("helpers", () => {
  it("formats and recognises things", () => {
    expect(formatDuration(5.04)).toBe("5.0 s");
    expect(formatDuration(75)).toBe("1:15");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(describeDetail([{ msg: "a" }, { msg: "b" }])).toBe("a; b");
    expect(clipTitle("  hello   world ", 8)).toBe("hello w…");
    expect(extensionOf("rec.M4A")).toBe("m4a");
    expect(extensionOf("noext", "audio/mpeg")).toBe("mp3");
    expect(extensionOf("doc.pdf", "application/pdf")).toBeNull();
  });

  it("reads WAV length from the header", () => {
    const rate = 16000;
    const data = new Uint8Array(44 + rate * 2);
    const dv = new DataView(data.buffer);
    data.set(strToU8("RIFF"), 0); data.set(strToU8("WAVE"), 8); data.set(strToU8("fmt "), 12);
    dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true); dv.setUint32(28, rate * 2, true);
    data.set(strToU8("data"), 36); dv.setUint32(40, rate * 2, true);
    expect(wavSeconds(data)).toBeCloseTo(1);
    expect(wavSeconds(new Uint8Array(10))).toBeNull();
  });
});
