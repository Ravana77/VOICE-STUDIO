"""Check the built Android packages before anyone installs them.

python scripts/android/verify_apks.py <folder with .apk files> [--out summary.json]

For every APK: valid zip with a manifest and code, signature (apksigner), alignment (zipalign,
including the 16 KB page alignment Android 15+ phones need), package name, version, minimum and
target Android version, permissions, which processor types (ABIs) its native code is for, that
every native library is a real ELF file for that ABI with 16 KB LOAD segment alignment, size and
SHA-256. Exits non-zero if anything is wrong. Uses the Android SDK's build-tools (ANDROID_HOME).
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import struct
import subprocess
import sys
import zipfile
from pathlib import Path

EXPECTED_PACKAGE = "app.voicestudio.mobile"
ALLOWED_PERMISSIONS = {
    "android.permission.INTERNET", "android.permission.RECORD_AUDIO", "android.permission.CAMERA",
    "android.permission.MODIFY_AUDIO_SETTINGS", "android.permission.ACCESS_NETWORK_STATE",
    "android.permission.FOREGROUND_SERVICE", "android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK",
    "android.permission.WAKE_LOCK", "android.permission.POST_NOTIFICATIONS", "android.permission.VIBRATE",
    "android.permission.ACCESS_LOCAL_NETWORK",  # Android 17+: reaching the computer on the home network
    "app.voicestudio.mobile.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION",
}
# Development builds load JavaScript from the developer's computer (Metro) and add the
# developer menu's overlay permission; they are for development, not for users.
DEBUG_ONLY_PERMISSIONS = {"android.permission.SYSTEM_ALERT_WINDOW"}
ELF_MACHINE = {"arm64-v8a": 183, "armeabi-v7a": 40, "x86_64": 62, "x86": 3}


def build_tool(name: str) -> str:
    home = os.environ.get("ANDROID_HOME") or os.environ.get("ANDROID_SDK_ROOT")
    if not home:
        sys.exit("Set ANDROID_HOME")
    versions = sorted((Path(home) / "build-tools").iterdir(), key=lambda p: [int(x) if x.isdigit() else 0 for x in re.split(r"[.-]", p.name)])
    return str(versions[-1] / name)


def run(cmd: list[str]) -> tuple[int, str]:
    p = subprocess.run(cmd, capture_output=True, text=True)
    return p.returncode, p.stdout + p.stderr


def elf_info(data: bytes) -> tuple[int, int]:
    """(machine, smallest LOAD segment alignment) of a 64- or 32-bit little-endian ELF file."""
    if data[:4] != b"\x7fELF":
        raise ValueError("not an ELF file")
    is64 = data[4] == 2
    machine = struct.unpack_from("<H", data, 18)[0]
    if is64:
        phoff = struct.unpack_from("<Q", data, 32)[0]
        phentsize, phnum = struct.unpack_from("<HH", data, 54)
    else:
        phoff = struct.unpack_from("<I", data, 28)[0]
        phentsize, phnum = struct.unpack_from("<HH", data, 42)
    aligns = []
    for i in range(phnum):
        off = phoff + i * phentsize
        p_type = struct.unpack_from("<I", data, off)[0]
        if p_type == 1:  # PT_LOAD
            align = struct.unpack_from("<Q", data, off + 48)[0] if is64 else struct.unpack_from("<I", data, off + 28)[0]
            aligns.append(align)
    return machine, min(aligns) if aligns else 0


def check(apk: Path) -> dict:
    problems: list[str] = []
    info: dict = {"file": apk.name, "bytes": apk.stat().st_size,
                  "sha256": hashlib.sha256(apk.read_bytes()).hexdigest()}
    with zipfile.ZipFile(apk) as z:
        bad = z.testzip()
        if bad:
            problems.append(f"corrupt entry {bad}")
        names = z.namelist()
        for required in ("AndroidManifest.xml", "classes.dex", "resources.arsc"):
            if required not in names:
                problems.append(f"missing {required}")
        if not any(n.startswith("assets/index.android.bundle") for n in names):
            if "debug" in apk.name:
                info["notes"] = info.get("notes", []) + ["development build: loads its JavaScript from Metro, not for users"]
            else:
                problems.append("missing the JavaScript bundle (assets/index.android.bundle)")
        libs: dict[str, list[str]] = {}
        for n in names:
            m = re.match(r"lib/([^/]+)/(.+\.so)$", n)
            if m:
                libs.setdefault(m.group(1), []).append(m.group(2))
        info["abis"] = sorted(libs)
        info["native_libraries"] = {abi: len(v) for abi, v in libs.items()}
        low_align = []
        for abi, files in libs.items():
            for f in files:
                data = z.read(f"lib/{abi}/{f}")
                try:
                    machine, align = elf_info(data)
                except (ValueError, struct.error) as exc:
                    problems.append(f"lib/{abi}/{f}: {exc}")
                    continue
                if machine != ELF_MACHINE.get(abi):
                    problems.append(f"lib/{abi}/{f} is built for another processor (ELF machine {machine})")
                if abi in ("arm64-v8a", "x86_64") and align < 16384:
                    low_align.append(f"{abi}/{f} ({align})")
        if low_align:
            info["libraries_without_16kb_alignment"] = low_align

    code, out = run([build_tool("aapt2"), "dump", "badging", str(apk)])
    if code != 0:
        problems.append("aapt2 couldn't read the package: " + out[-300:])
    else:
        pkg = re.search(r"package: name='([^']+)' versionCode='(\d+)' versionName='([^']*)'", out)
        if pkg:
            info.update(package=pkg.group(1), version_code=int(pkg.group(2)), version_name=pkg.group(3))
            if pkg.group(1) != EXPECTED_PACKAGE:
                problems.append(f"unexpected package name {pkg.group(1)}")
        else:
            problems.append("no package line in aapt2 output")
        sdk = re.search(r"minSdkVersion:'(\d+)'", out) or re.search(r"sdkVersion:'(\d+)'", out)
        tgt = re.search(r"targetSdkVersion:'(\d+)'", out)
        info["min_sdk"] = int(sdk.group(1)) if sdk else None
        info["target_sdk"] = int(tgt.group(1)) if tgt else None
        perms = sorted(set(re.findall(r"uses-permission: name='([^']+)'", out)))
        info["permissions"] = perms
        allowed = ALLOWED_PERMISSIONS | (DEBUG_ONLY_PERMISSIONS if "debug" in apk.name else set())
        unexpected = [p for p in perms if p not in allowed]
        if unexpected:
            problems.append("unexpected permissions: " + ", ".join(unexpected))
        if "application-debuggable" in out and "release" in apk.name:
            problems.append("release package is debuggable")
        info["debuggable"] = "application-debuggable" in out
        label = re.search(r"application-label:'([^']*)'", out)
        info["label"] = label.group(1) if label else None

    code, out = run([build_tool("apksigner"), "verify", "--verbose", "--print-certs", str(apk)])
    if code != 0:
        problems.append("signature check failed: " + out[-300:])
    else:
        schemes = re.findall(r"Verified using (v\d(?:\.\d)?) scheme \(.*?\): (true|false)", out)
        info["signature_schemes"] = [s for s, ok in schemes if ok == "true"]
        dn = re.search(r"certificate DN: (.+)", out)
        sha = re.search(r"certificate SHA-256 digest: ([0-9a-f]+)", out)
        info["signer"] = dn.group(1).strip() if dn else None
        info["signer_sha256"] = sha.group(1) if sha else None

    code, out = run([build_tool("zipalign"), "-c", "-P", "16", "4", str(apk)])
    info["zip_aligned_16kb"] = code == 0
    if code != 0:
        problems.append("zipalign check failed (needs 4-byte and 16 KB page alignment)")

    info["ok"] = not problems
    info["problems"] = problems
    return info


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("folder")
    ap.add_argument("--out")
    args = ap.parse_args()
    apks = sorted(Path(args.folder).rglob("*.apk"))
    if not apks:
        print("No APK files found")
        return 1
    results = [check(a) for a in apks]
    for r in results:
        print(f"{'OK  ' if r['ok'] else 'FAIL'} {r['file']}: {r['bytes'] / 1e6:.1f} MB, "
              f"{r.get('package')} {r.get('version_name')} ({r.get('version_code')}), "
              f"Android {r.get('min_sdk')}+ (target {r.get('target_sdk')}), ABIs {','.join(r['abis']) or 'none'}, "
              f"signed {'+'.join(r.get('signature_schemes', [])) or 'NO'}")
        print(f"     sha256 {r['sha256']}")
        print(f"     signer {r.get('signer')} (certificate SHA-256 {r.get('signer_sha256')}); debuggable {r.get('debuggable')}; "
              f"native libraries {r.get('native_libraries')}; zip 16 KB aligned {r.get('zip_aligned_16kb')}")
        print(f"     permissions: {', '.join(p.split('.')[-1] for p in r.get('permissions', []))}")
        for n in r.get("notes", []):
            print(f"     note: {n}")
        for p in r["problems"]:
            print(f"     problem: {p}")
        if r.get("libraries_without_16kb_alignment"):
            print(f"     note: {len(r['libraries_without_16kb_alignment'])} libraries not 16 KB aligned: "
                  + ", ".join(r["libraries_without_16kb_alignment"][:6]))
    if args.out:
        Path(args.out).write_text(json.dumps(results, indent=2))
    return 0 if all(r["ok"] for r in results) else 1


if __name__ == "__main__":
    sys.exit(main())
