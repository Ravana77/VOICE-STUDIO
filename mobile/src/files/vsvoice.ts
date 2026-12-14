// Reads and writes .vsvoice files (see shared/src/voicePackage.ts and backend/voice_studio/voice_package.py).
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import {
  buildManifest, checkManifest, MAX_PACKAGE_BYTES, PackageError, type ManifestText,
} from "../../../shared/src/voicePackage";

export function buildPackage(voice: Partial<ManifestText>, sampleExt: string, sample: Uint8Array, exportedBy: string): Uint8Array {
  const manifest = buildManifest(voice, sampleExt, exportedBy);
  return zipSync({
    "manifest.json": strToU8(JSON.stringify(manifest, null, 2)),
    [manifest.sample]: [sample, { level: 0 }], // audio is already compressed or small; don't spend battery on it
  }, { level: 6 });
}

export function readPackage(data: Uint8Array): { text: ManifestText; sampleExt: string; sample: Uint8Array } {
  if (data.length > MAX_PACKAGE_BYTES) throw new PackageError("This voice file is larger than 60 MB.");
  let files: Record<string, Uint8Array>;
  let total = 0;
  let count = 0;
  const names: string[] = [];
  try {
    files = unzipSync(data, {
      filter: (f) => {
        names.push(f.name);
        total += f.originalSize;
        count++;
        // Refuse zip bombs before anything is unpacked.
        if (total > MAX_PACKAGE_BYTES || count > 8) throw new PackageError("This voice file is too large.");
        return f.name === "manifest.json" || /^sample\.[a-z0-9]+$/.test(f.name);
      },
    });
  } catch (e) {
    if (e instanceof PackageError) throw e;
    throw new PackageError("This isn't a Voice Studio voice file.");
  }
  if (!files["manifest.json"]) throw new PackageError("This isn't a Voice Studio voice file.");
  let raw: unknown;
  try {
    raw = JSON.parse(strFromU8(files["manifest.json"]));
  } catch {
    throw new PackageError("This voice file is damaged.");
  }
  const { text, sample } = checkManifest(raw, names);
  const bytes = files[sample];
  if (!bytes) throw new PackageError("This voice file has no usable voice sample.");
  return { text, sampleExt: sample.split(".")[1], sample: bytes };
}
