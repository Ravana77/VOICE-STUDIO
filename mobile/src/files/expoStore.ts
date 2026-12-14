import { Directory, File, Paths } from "expo-file-system";
import type { FileStore } from "./store";

export function createExpoStore(): FileStore {
  const root = new Directory(Paths.document, "library");
  if (!root.exists) root.create({ intermediates: true });
  const file = (name: string) => new File(root, name);
  const ensureParent = (f: File) => {
    const dir = f.parentDirectory;
    if (!dir.exists) dir.create({ intermediates: true });
  };
  return {
    async write(name, data) {
      const f = file(name);
      ensureParent(f);
      const tmp = new File(f.parentDirectory, `${f.name}.part`);
      if (tmp.exists) tmp.delete();
      tmp.create();
      await tmp.write(data);
      if (f.exists) f.delete();
      tmp.moveSync(f); // write then rename, so a crash never leaves half a file under the real name
    },
    async read(name) {
      return file(name).bytes();
    },
    async importFrom(uri, name) {
      const f = file(name);
      ensureParent(f);
      if (f.exists) f.delete();
      await new File(uri).copy(f);
      return f.size ?? 0;
    },
    async remove(name) {
      const f = file(name);
      if (f.exists) f.delete();
    },
    exists: (name) => file(name).exists,
    uri: (name) => file(name).uri,
    size: (name) => (file(name).exists ? file(name).size ?? 0 : 0),
    freeBytes: () => {
      try {
        return Paths.availableDiskSpace;
      } catch {
        return 0;
      }
    },
  };
}

const TEMP_EXTENSIONS = /\.(vsvoice|wav|mp3|m4a|aac|flac|ogg|oga|opus|webm|mp4|3gp|caf|zip|part)$/i;

/**
 * Deletes temporary copies of voices and clips left in the app's cache: recordings not saved
 * as a voice, files chosen and then not added, and copies made for the share sheet. Runs when
 * the app opens, so nothing is in use; the library itself lives in documents/library and is
 * never touched. Returns how many files were removed.
 */
export function clearTempCopies(): number {
  let removed = 0;
  const walk = (dir: Directory, depth: number) => {
    if (depth > 4 || !dir.exists) return;
    for (const entry of dir.list()) {
      try {
        if (entry instanceof Directory) walk(entry, depth + 1);
        else if (TEMP_EXTENSIONS.test(entry.name)) {
          entry.delete();
          removed++;
        }
      } catch {
        // A file another process holds is left for next time.
      }
    }
  };
  try {
    walk(new Directory(Paths.cache), 0);
  } catch {
    return removed;
  }
  return removed;
}
