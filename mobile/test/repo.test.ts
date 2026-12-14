import * as repo from "../src/db/repo";
import { migrate } from "../src/db/db";
import { memoryDb, newId } from "./nodeDb";

const sample = { file: "voices/x/sample.wav", seconds: 6, bytes: 1000 };

describe("phone library", () => {
  it("adds, finds, edits and deletes voices with their collections", async () => {
    const db = await memoryDb();
    await repo.createCollection(db, "c1", "Family");
    await expect(repo.createCollection(db, "c2", "family")).rejects.toThrow("already a collection");
    const v = await repo.createVoice(db, "v1", { name: " Amma ", language: "ta", consent: true, collection_ids: ["c1", "missing"] }, sample);
    expect(v.name).toBe("Amma");
    expect(v.collection_ids).toEqual(["c1"]);
    expect(v.consent_confirmed_at).toMatch(/^\d{4}-/);
    await repo.createVoice(db, "v2", { name: "Narrator 100%", consent: true }, sample);
    expect((await repo.listVoices(db, { q: "amm" })).map((x) => x.id)).toEqual(["v1"]);
    expect((await repo.listVoices(db, { q: "100%" })).map((x) => x.id)).toEqual(["v2"]);
    expect((await repo.listVoices(db, { language: "ta" })).length).toBe(1);
    expect((await repo.listVoices(db, { collectionId: "c1" })).length).toBe(1);
    expect((await repo.listCollections(db))[0].voice_count).toBe(1);
    const edited = await repo.updateVoice(db, "v1", { name: "Amma (Tamil)", collection_ids: [] });
    expect(edited.collection_ids).toEqual([]);
    expect(await repo.deleteVoice(db, "v1", false)).toEqual([sample.file]);
    await expect(repo.getVoice(db, "v1")).rejects.toThrow("isn't on this phone");
  });

  it("refuses a voice without consent or a name", async () => {
    const db = await memoryDb();
    await expect(repo.createVoice(db, "v", { name: "A", consent: false }, sample)).rejects.toThrow("allowed to use this voice");
    await expect(repo.createVoice(db, "v", { name: "  ", consent: true }, sample)).rejects.toThrow("name");
  });

  it("queues clips and keeps finished ones when their voice is deleted", async () => {
    const db = await memoryDb();
    await repo.createVoice(db, "v1", { name: "A", consent: true }, sample);
    await expect(repo.queueClip(db, newId(), { voice_id: "v1", text: "   ", language: "en", engine_id: "f5-en", settings: {}, format: "wav" }, "t"))
      .rejects.toThrow("Type some text");
    await expect(repo.queueClip(db, newId(), { voice_id: "v1", text: "x".repeat(5001), language: "en", engine_id: "f5-en", settings: {}, format: "wav" }, "t"))
      .rejects.toThrow("limit is 5000");
    const c = await repo.queueClip(db, "c1", { voice_id: "v1", text: "Hello", language: "en", engine_id: "f5-en", settings: { speed: 1 }, format: "mp3" }, "Hello");
    expect(c.status).toBe("waiting");
    expect(c.settings).toEqual({ speed: 1 });
    await repo.updateClip(db, "c1", { status: "done", file: "clips/c1.mp3" });
    expect((await repo.stats(db)).clips).toBe(1);
    await repo.deleteVoice(db, "v1", false);
    const kept = await repo.getClip(db, "c1");
    expect(kept.voice_id).toBeNull();
    expect(kept.voice_name).toBe("A");
    await expect(repo.requeueClip(db, "c1", "c2")).rejects.toThrow("deleted");
  });

  it("deleting a voice with its clips returns every file to remove", async () => {
    const db = await memoryDb();
    await repo.createVoice(db, "v1", { name: "A", consent: true }, sample);
    await repo.queueClip(db, "c1", { voice_id: "v1", text: "Hi", language: "en", engine_id: "e", settings: {}, format: "wav" }, "Hi");
    await repo.updateClip(db, "c1", { status: "done", file: "clips/c1.wav" });
    expect((await repo.deleteVoice(db, "v1", true)).sort()).toEqual(["clips/c1.wav", sample.file]);
    expect(await repo.listClips(db)).toEqual([]);
  });

  it("puts clips that were mid-send back in the queue after a restart", async () => {
    const db = await memoryDb();
    await repo.createVoice(db, "v1", { name: "A", consent: true }, sample);
    await repo.queueClip(db, "c1", { voice_id: "v1", text: "Hi", language: "en", engine_id: "e", settings: {}, format: "wav" }, "Hi");
    await repo.updateClip(db, "c1", { status: "sending" });
    await migrate(db);
    expect((await repo.getClip(db, "c1")).status).toBe("waiting");
  });

  it("refuses to open a library from a newer app version", async () => {
    const db = await memoryDb();
    await db.exec("PRAGMA user_version = 99");
    await expect(migrate(db)).rejects.toThrow("newer Voice Studio");
  });

  it("replacing a sample forgets the copy on the computer", async () => {
    const db = await memoryDb();
    await repo.createVoice(db, "v1", { name: "A", consent: true }, sample);
    await repo.setRemoteVoice(db, "v1", "pc", "r1");
    await repo.replaceVoiceSample(db, "v1", { file: "voices/v1/sample.m4a", seconds: 7, bytes: 5 });
    expect(await repo.getRemoteVoice(db, "v1", "pc")).toBeNull();
  });

  it("keeps one linked computer and app preferences", async () => {
    const db = await memoryDb();
    await repo.saveComputer(db, { id: "a", name: "Laptop", hosts: ["192.168.1.5"], port: 8751 });
    await repo.saveComputer(db, { id: "b", name: "Desk", hosts: ["192.168.1.6"], port: 8751 });
    expect((await repo.getComputer(db))?.name).toBe("Desk");
    await repo.markComputerSeen(db, "b", "192.168.1.6");
    expect((await repo.getComputer(db))?.last_host).toBe("192.168.1.6");
    await repo.forgetComputer(db);
    expect(await repo.getComputer(db)).toBeNull();
    expect((await repo.getPrefs(db)).theme).toBe("system");
    await repo.setPrefs(db, { theme: "light" });
    expect((await repo.getPrefs(db)).theme).toBe("light");
  });
});
