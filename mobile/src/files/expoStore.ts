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
