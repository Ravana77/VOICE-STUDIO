/**
 * @jest-environment node
 */
// End to end: the phone's queue talks to a real Voice Studio backend through the encrypted link.
// Uses the backend's test tone engine, so no speech model is needed. Skipped when the backend's
// Python environment isn't there (set VS_PYTHON to point at it).
import { spawn, type ChildProcess } from "child_process";
import { existsSync, mkdtempSync } from "fs";
import http from "http";
import { tmpdir } from "os";
import { join, resolve } from "path";
import { createInterface } from "readline";
import * as repo from "../src/db/repo";
import { LinkClient, LinkError, type FetchLike } from "../src/link/client";
import { keyFromText } from "../src/link/crypto";
import { cancelClip, fetchEngines, processQueue, saveComputerClip, saveComputerVoice, type QueueContext } from "../src/link/queue";
import { buildPackage } from "../src/files/vsvoice";
import { memoryDb, memoryFiles, newId } from "./nodeDb";
import type { Generation, Voice } from "../../shared/src/types";

const python = process.env.VS_PYTHON ?? resolve(__dirname, "../../.venv/bin/python");
const run = existsSync(python) ? describe : describe.skip;
jest.setTimeout(120000);

// Plain node:http, so nothing in the test environment (fetch mocks, proxies) sits in between.
const nodeFetch: FetchLike = (url, init) =>
  new Promise((ok, fail) => {
    const req = http.request(url, { method: init.method, headers: init.headers, signal: init.signal }, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => {
        const all = Buffer.concat(chunks);
        ok({ status: res.statusCode ?? 0, arrayBuffer: async () => all.buffer.slice(all.byteOffset, all.byteOffset + all.byteLength) });
      });
      res.on("error", fail);
    });
    req.on("error", fail);
    req.end(init.body ? Buffer.from(init.body) : undefined);
  });

const hello = (port: number) =>
  new Promise<boolean>((ok) => {
    http.get(`http://127.0.0.1:${port}/link/hello`, (res) => ok(res.statusCode === 200)).on("error", () => ok(false));
  });

function tone(seconds: number, rate = 16000): Uint8Array {
  const n = Math.round(seconds * rate);
  const out = new Uint8Array(44 + n * 2);
  const dv = new DataView(out.buffer);
  const w = (o: number, s: string) => [...s].forEach((c, i) => (out[o + i] = c.charCodeAt(0)));
  w(0, "RIFF"); dv.setUint32(4, 36 + n * 2, true); w(8, "WAVE"); w(12, "fmt ");
  dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, rate, true);
  dv.setUint32(28, rate * 2, true); dv.setUint16(32, 2, true); dv.setUint16(34, 16, true); w(36, "data"); dv.setUint32(40, n * 2, true);
  for (let i = 0; i < n; i++) {
    const env = 0.5 + 0.5 * Math.sin((2 * Math.PI * 3 * i) / rate); // syllable-like loudness changes
    dv.setInt16(44 + i * 2, Math.round(8000 * env * Math.sin((2 * Math.PI * 220 * i) / rate)), true);
  }
  return out;
}

run("phone ⇄ computer over the encrypted link", () => {
  let server: ChildProcess;
  let info: { api_port: number; link_port: number; device_id: string; key: string };
  let ctx: QueueContext;

  beforeAll(async () => {
    const dir = mkdtempSync(join(tmpdir(), "vs-link-"));
    server = spawn(python, [resolve(__dirname, "../../scripts/link_test_server.py"), dir], { stdio: ["ignore", "pipe", "inherit"] });
    info = await new Promise((ok, fail) => {
      const rl = createInterface({ input: server.stdout! });
      rl.once("line", (l) => ok(JSON.parse(l)));
      server.once("exit", (code) => fail(new Error(`backend exited ${code}`)));
    });
    // Wait until the link listener answers.
    for (let i = 0; i < 100; i++) {
      if (await hello(info.link_port)) break;
      await new Promise((r) => setTimeout(r, 200));
    }
    const client = new LinkClient({ deviceId: info.device_id, key: keyFromText(info.key), hosts: ["127.0.0.1"], port: info.link_port }, nodeFetch);
    ctx = { db: await memoryDb(), files: memoryFiles(), client, computerId: info.device_id, newId };
  });

  afterAll(() => {
    server?.kill();
  });

  it("refuses a phone with the wrong key", async () => {
    const wrong = new LinkClient({ deviceId: info.device_id, key: new Uint8Array(32).fill(7), hosts: ["127.0.0.1"], port: info.link_port }, nodeFetch);
    await expect(wrong.json("GET", "/api/health")).rejects.toMatchObject({ kind: "refused" });
  });

  it("can't reach the computer's link settings through the link", async () => {
    await expect(ctx.client.json("GET", "/api/link")).rejects.toMatchObject({ kind: "api", status: 403 });
  });

  it("reports a clock that's off", async () => {
    const skewed = new LinkClient({ deviceId: info.device_id, key: keyFromText(info.key), hosts: ["127.0.0.1"], port: info.link_port }, nodeFetch, () => Date.now() - 3600_000);
    await expect(skewed.json("GET", "/api/health")).rejects.toMatchObject({ kind: "clock" });
  });

  it("falls back to the next address and says so when none answer", async () => {
    const c = new LinkClient({ deviceId: info.device_id, key: keyFromText(info.key), hosts: ["127.0.0.9", "127.0.0.1"], port: info.link_port }, nodeFetch);
    expect((await c.json<{ status: string }>("GET", "/api/health")).status).toBe("ok");
    expect(c.lastHost).toBe("127.0.0.1");
    const none = new LinkClient({ deviceId: info.device_id, key: keyFromText(info.key), hosts: ["127.0.0.9"], port: info.link_port }, nodeFetch);
    await expect(none.json("GET", "/api/health")).rejects.toBeInstanceOf(LinkError);
  });

  it("asks the computer even with nothing to send, so an unlinked phone hears it", async () => {
    const empty = { db: await memoryDb(), files: memoryFiles(), computerId: info.device_id, newId };
    const ok = await processQueue({ ...empty, client: ctx.client });
    expect(ok).toMatchObject({ reachable: true, problem: null, sent: 0 });
    const wrong = new LinkClient({ deviceId: info.device_id, key: new Uint8Array(32).fill(7), hosts: ["127.0.0.1"], port: info.link_port }, nodeFetch);
    const refused = await processQueue({ ...empty, client: wrong });
    expect(refused.reachable).toBe(false);
    expect(refused.problem).toMatch(/didn't accept/);
  });

  it("sends a phone voice, makes a clip on the computer and brings it back", async () => {
    const sample = tone(6);
    await ctx.files.write("voices/v1/sample.wav", sample);
    await repo.createVoice(ctx.db, "v1", { name: "Phone voice", language: "en", ref_text: "Hello there.", consent: true },
      { file: "voices/v1/sample.wav", seconds: 6, bytes: sample.length });
    const engines = await fetchEngines(ctx);
    expect(engines.find((e) => e.id === "mock")?.ready).toBe(true);
    await repo.queueClip(ctx.db, "c1", { voice_id: "v1", text: "Hello from the phone.", language: "en", engine_id: "mock", settings: {}, format: "wav" }, "Hello");
    await repo.queueClip(ctx.db, "c2", { voice_id: "v1", text: "And an MP3.", language: "en", engine_id: "mock", settings: {}, format: "mp3" }, "MP3");

    let done = 0;
    for (let i = 0; i < 120 && done < 2; i++) {
      const r = await processQueue(ctx);
      expect(r.problem).toBeNull();
      done = (await repo.listClips(ctx.db, { status: ["done"] })).length;
      if (done < 2) await new Promise((res) => setTimeout(res, 500));
    }
    const c1 = await repo.getClip(ctx.db, "c1");
    expect(c1.status).toBe("done");
    expect(c1.duration_s).toBeGreaterThan(0);
    const wav = await ctx.files.read(c1.file!);
    expect(String.fromCharCode(...wav.subarray(0, 4))).toBe("RIFF");
    const mp3 = await ctx.files.read((await repo.getClip(ctx.db, "c2")).file!);
    expect(mp3[0] === 0x49 || mp3[0] === 0xff).toBe(true); // "ID3" or an MPEG frame
    // The voice went to the computer once, not once per clip.
    const remote = await ctx.client.json<Voice[]>("GET", "/api/voices");
    expect(remote.filter((v) => v.name === "Phone voice")).toHaveLength(1);
  });

  it("sends the voice again if it was deleted on the computer", async () => {
    const rid = await repo.getRemoteVoice(ctx.db, "v1", ctx.computerId);
    await ctx.client.json("DELETE", `/api/voices/${rid}`);
    await repo.queueClip(ctx.db, "c3", { voice_id: "v1", text: "Again.", language: "en", engine_id: "mock", settings: {}, format: "wav" }, "Again");
    for (let i = 0; i < 60 && (await repo.getClip(ctx.db, "c3")).status !== "done"; i++) {
      await processQueue(ctx);
      await new Promise((res) => setTimeout(res, 500));
    }
    expect((await repo.getClip(ctx.db, "c3")).status).toBe("done");
    expect(await repo.getRemoteVoice(ctx.db, "v1", ctx.computerId)).not.toBe(rid);
  });

  it("shows the computer's own message when it refuses a clip", async () => {
    await repo.queueClip(ctx.db, "c4", { voice_id: "v1", text: "Bad engine.", language: "en", engine_id: "no-such-engine", settings: {}, format: "wav" }, "Bad");
    await processQueue(ctx);
    const c4 = await repo.getClip(ctx.db, "c4");
    expect(c4.status).toBe("failed");
    expect(c4.error).toBeTruthy();
  });

  it("keeps clips waiting while the computer is off, then sends them", async () => {
    const offline = { ...ctx, client: new LinkClient({ deviceId: info.device_id, key: keyFromText(info.key), hosts: ["127.0.0.9"], port: info.link_port }, nodeFetch) };
    await repo.queueClip(ctx.db, "c5", { voice_id: "v1", text: "Later.", language: "en", engine_id: "mock", settings: {}, format: "wav" }, "Later");
    const r = await processQueue(offline);
    expect(r.reachable).toBe(false);
    expect((await repo.getClip(ctx.db, "c5")).status).toBe("waiting");
    await processQueue(ctx);
    expect(["making", "done"]).toContain((await repo.getClip(ctx.db, "c5")).status);
  });

  it("cancels a waiting clip without contacting the computer", async () => {
    await repo.queueClip(ctx.db, "c6", { voice_id: "v1", text: "Never mind.", language: "en", engine_id: "mock", settings: {}, format: "wav" }, "No");
    await cancelClip({ db: ctx.db, client: null }, "c6");
    expect((await repo.getClip(ctx.db, "c6")).status).toBe("cancelled");
  });

  it("copies the computer's voices and clips to the phone, and imports a phone voice file there", async () => {
    const pkg = buildPackage({ name: "From a file", language: "en", ref_text: "Hi." }, "wav", tone(5), "test");
    const imported = await ctx.client.json<Voice>("POST", "/api/voices/import", undefined,
      { fields: { consent: "true" }, fileField: "file", filename: "x.vsvoice", mime: "application/zip", data: pkg });
    expect(imported.name).toBe("From a file");
    const local = await saveComputerVoice(ctx, imported);
    expect(local.name).toBe("From a file");
    expect(local.ref_text).toBe("Hi.");
    const gens = await ctx.client.json<Generation[]>("GET", "/api/generations?status=done&limit=5");
    const clip = await saveComputerClip(ctx, gens[0], "wav");
    expect(clip.origin).toBe("computer");
    expect(ctx.files.exists(clip.file!)).toBe(true);
  });
});
