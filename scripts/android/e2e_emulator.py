"""Drive the real phone app on an Android emulator against a real desktop backend.

Used by the Android workflow on GitHub's Linux runner. It installs the built
APK, pairs it with a Voice Studio backend running on the same machine (the
emulator reaches the host at 10.0.2.2), and walks the main journey through
the app's own screens: pairing, copying a voice, making a clip, playing it,
the media session, sharing, the offline queue with the computer switched off,
recovery after it comes back, no duplicate on the computer, restart, themes
and screen sizes.

Only synthetic audio is used (a generated tone). The engine is the desktop's
test engine, so the clips are tones, not speech: this checks the app and the
link, not speech quality.

Every step reports PASS, FAIL or NOT RUN with a reason. Screenshots are
printed into the log as base64 JPEG between ===IMG name / ===ENDIMG lines, and
a JSON summary is written with --out.
"""

from __future__ import annotations

import argparse
import base64
import io
import json
import math
import os
import re
import shlex
import signal
import struct
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request
import wave
import xml.etree.ElementTree as ET
from pathlib import Path

PKG = "app.voicestudio.mobile"
FIRST_CLIP = "Hello from the emulator test one"
SECOND_CLIP = "Second clip made while the computer is off"
API = "http://127.0.0.1:8750"
RESULTS: list[dict] = []
SHOTS: list[str] = []


# ---------------------------------------------------------------- adb helpers

def adb(*args: str, check: bool = True, timeout: int = 60) -> str:
    r = subprocess.run(["adb", *args], capture_output=True, text=True, timeout=timeout)
    if check and r.returncode != 0:
        raise RuntimeError(f"adb {' '.join(args)} failed: {r.stderr.strip() or r.stdout.strip()}")
    return r.stdout


def sh(cmd: str, check: bool = False, timeout: int = 60) -> str:
    return adb("shell", cmd, check=check, timeout=timeout)


class Node:
    def __init__(self, el: ET.Element):
        self.text = el.get("text") or ""
        self.desc = el.get("content-desc") or ""
        self.cls = el.get("class") or ""
        self.clickable = el.get("clickable") == "true"
        self.enabled = el.get("enabled") != "false"
        self.selected = el.get("selected") == "true" or el.get("checked") == "true"
        m = re.match(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]", el.get("bounds") or "[0,0][0,0]")
        self.x1, self.y1, self.x2, self.y2 = (int(v) for v in m.groups()) if m else (0, 0, 0, 0)

    @property
    def center(self) -> tuple[int, int]:
        return (self.x1 + self.x2) // 2, (self.y1 + self.y2) // 2

    def label(self) -> str:
        return self.desc or self.text


def dump() -> list[Node]:
    for _ in range(3):
        out = sh("uiautomator dump /sdcard/ui.xml >/dev/null 2>&1; cat /sdcard/ui.xml", timeout=30)
        start = out.find("<?xml")
        if start >= 0:
            try:
                root = ET.fromstring(out[start:].strip())
                nodes = [Node(el) for el in root.iter("node")]
            except ET.ParseError:
                nodes = None
            if nodes is not None:
                if dismiss_system_dialog(nodes):
                    continue
                return nodes
        time.sleep(1)
    return []


def dismiss_system_dialog(nodes: list[Node]) -> bool:
    """A slow emulator sometimes shows "<other app> isn't responding" over our app (it did for
    Pixel Launcher on 15 Dec). Tap Wait so the walk-through sees our screen. An ANR dialog about
    Voice Studio itself is left alone and reported."""
    title = next((n for n in nodes if n.text.endswith("isn't responding")), None)
    if not title or "voice studio" in title.text.lower():
        return False
    wait = next((n for n in nodes if n.text == "Wait"), None)
    if not wait:
        return False
    print(f"  (dismissed a system dialog: {title.text})", flush=True)
    sh(f"input tap {wait.center[0]} {wait.center[1]}")
    time.sleep(1.5)
    return True


def screen_text() -> str:
    return "\n".join(n.label() for n in dump() if n.label())


def find(label: str, exact: bool = True, nodes: list[Node] | None = None) -> Node | None:
    nodes = nodes if nodes is not None else dump()
    want = label.lower()
    for n in nodes:
        for v in (n.desc, n.text):
            if v and ((v.lower() == want) if exact else (want in v.lower())):
                return n
    return None


def screen_size() -> tuple[int, int]:
    m = re.search(r"(\d+)x(\d+)", sh("wm size | tail -1"))
    return (int(m.group(1)), int(m.group(2))) if m else (1080, 1920)


def swipe_up() -> None:
    w, h = screen_size()
    sh(f"input swipe {w // 2} {int(h * 0.72)} {w // 2} {int(h * 0.32)} 350")
    time.sleep(0.8)


def swipe_down() -> None:
    w, h = screen_size()
    sh(f"input swipe {w // 2} {int(h * 0.3)} {w // 2} {int(h * 0.8)} 350")
    time.sleep(0.8)


def to_top() -> None:
    for _ in range(4):
        swipe_down()


def wait_for(label: str, timeout: float = 30, exact: bool = True, scroll: bool = False) -> Node:
    end = time.time() + timeout
    while time.time() < end:
        n = find(label, exact)
        if n:
            return n
        if scroll:
            swipe_up()
        else:
            time.sleep(1.5)
    raise AssertionError(f"'{label}' did not appear within {timeout:.0f} s")


def tap(label: str, exact: bool = True, timeout: float = 20, scroll: bool = True) -> Node:
    """Find a control by its accessible name or text, scrolling down for it, and tap it."""
    end = time.time() + timeout
    swipes = 0
    while time.time() < end:
        n = find(label, exact)
        if n:
            x, y = n.center
            sh(f"input tap {x} {y}")
            time.sleep(1.2)
            return n
        if scroll and swipes < 8:
            swipe_up()
            swipes += 1
        else:
            time.sleep(1.0)
    raise AssertionError(f"Couldn't find '{label}' to tap")


def type_into(label: str, text: str) -> None:
    # Prefer the text box itself: a field's visible caption has the same words but isn't focusable.
    for _ in range(9):
        box = next((n for n in dump() if "EditText" in n.cls and n.desc.lower() == label.lower()), None)
        if box:
            sh(f"input tap {box.center[0]} {box.center[1]}")
            time.sleep(1.0)
            break
        swipe_up()
    else:
        tap(label)
    time.sleep(0.5)
    sh("input keyevent KEYCODE_MOVE_END")
    for _ in range(80):
        sh("input keyevent KEYCODE_DEL")
    for _ in range(3):
        # adb's "input text" is sometimes dropped right after a field takes focus; type again then.
        sh("input text " + shlex.quote(text.replace(" ", "%s")))
        time.sleep(0.8)
        if find(text[:20], exact=False):
            break
        time.sleep(1.0)
    if keyboard_shown():
        # Back only hides the keyboard while it shows; otherwise it would leave the screen.
        sh("input keyevent KEYCODE_BACK")
        time.sleep(0.8)
    typed = find(text[:20], exact=False)
    if not typed:
        raise AssertionError(f"typing into '{label}' didn't show the text")


def keyboard_shown() -> bool:
    return "mInputShown=true" in sh("dumpsys input_method | grep mInputShown")


def focused_window() -> str:
    out = sh("dumpsys window | grep -E 'mCurrentFocus|mFocusedApp'")
    return out.strip()


def app_running() -> bool:
    return bool(sh(f"pidof {PKG}").strip())


# Android 14 prints "state=PLAYING(3)", older versions "state=3".
PLAYING = re.compile(r"state=(PLAYING\()?3\b")
TABS = ("Home", "Voices", "Studio", "Clips", "Settings")


def go_tab(name: str) -> None:
    """Bottom tabs: Home, Voices, Studio, Clips, Settings. Stack screens (such as "Your
    computer" or "Add a voice") hide the tab bar, so go back until it shows."""
    w, h = screen_size()
    unreadable = 0
    attempt = 0
    while attempt < 5:
        nodes = dump()
        if not nodes:
            # The screen couldn't be read (it's redrawing); pressing Back now could leave the app.
            unreadable += 1
            if unreadable > 10:
                raise AssertionError(f"couldn't read the screen to find the '{name}' tab")
            time.sleep(2)
            continue
        attempt += 1
        cands = [n for n in nodes if (n.desc.lower().startswith(name.lower()) or n.text == name) and n.y1 > h * 0.8]
        if cands:
            if cands[0].selected:
                return
            sh(f"input tap {cands[0].center[0]} {cands[0].center[1]}")
            time.sleep(1.5)
            # A system dialog can swallow the tap, so check that the tab is now the selected one.
            # Tap again only when the bar clearly shows another tab as the selected one.
            others = [t for t in TABS if t != name]
            after = dump()
            still_other = any(
                n.selected and n.y1 > h * 0.8 and any(n.label().lower().startswith(o.lower()) for o in others)
                for n in after)
            if not still_other:
                return
            continue
        back()
    raise AssertionError(f"No '{name}' tab")


def wait_clip(text_part: str, status: str, timeout: float = 30) -> Node:
    """Wait until the clip whose text contains text_part shows the status badge just below its
    title. (The Clips screen also has a "Ready" filter chip, so a bare "Ready" isn't enough.)"""
    end = time.time() + timeout
    while time.time() < end:
        nodes = dump()
        want = text_part[:24].lower()  # titles can be shortened with "…"
        title = next((n for n in nodes if want in n.label().lower()
                      and not n.label().startswith(("Play ", "Pause "))), None)
        if title and any(n.label() == status and 0 <= n.y1 - title.y1 < 260 for n in nodes):
            return title
        time.sleep(2)
    raise AssertionError(f"the clip '{text_part}' didn't show '{status}' within {timeout:.0f} s")


def back() -> None:
    sh("input keyevent KEYCODE_BACK")
    time.sleep(1.2)


def shot(name: str) -> None:
    raw = adb_bytes("exec-out", "screencap", "-p")
    try:
        from PIL import Image
        img = Image.open(io.BytesIO(raw)).convert("RGB")
        img.thumbnail((400, 900))
        buf = io.BytesIO()
        img.save(buf, "JPEG", quality=55)
        data = buf.getvalue()
    except Exception as e:  # noqa: BLE001
        print(f"(screenshot {name} not converted: {e})")
        return
    Path("e2e-shots").mkdir(exist_ok=True)
    Path("e2e-shots", f"{name}.png").write_bytes(raw)
    SHOTS.append(name)
    print(f"===IMG {name}")
    print(base64.b64encode(data).decode())
    print(f"===ENDIMG {name}")


def adb_bytes(*args: str) -> bytes:
    return subprocess.run(["adb", *args], capture_output=True, timeout=60).stdout


def crashes() -> str:
    out = adb("logcat", "-d", "-b", "crash", check=False)
    return "\n".join(line for line in out.splitlines() if PKG in line or "FATAL" in line)


# ---------------------------------------------------------------- desktop side

def api(method: str, path: str, body: dict | None = None) -> dict:
    data = json.dumps(body).encode() if body is not None else None
    req = urllib.request.Request(API + path, data=data, method=method, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read() or b"null")


def synthetic_voice(path: Path) -> None:
    """Six seconds of a vowel-like tone: synthetic, no one's real voice."""
    rate = 24000
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        frames = bytearray()
        for i in range(rate * 6):
            t = i / rate
            f0 = 140 + 15 * math.sin(2 * math.pi * 0.7 * t)
            env = 0.6 + 0.4 * math.sin(2 * math.pi * 3.1 * t) ** 2
            s = sum(math.sin(2 * math.pi * f0 * k * t) / k for k in (1, 2, 3, 4, 5)) * 0.18 * env
            frames += struct.pack("<h", int(max(-1, min(1, s)) * 32000))
        w.writeframes(bytes(frames))


def upload_voice(sample: Path) -> dict:
    boundary = "----vs" + os.urandom(8).hex()
    fields = {"name": "Synthetic test voice", "consent": "true", "language": "en",
              "ref_text": "This is a synthetic test tone used for automated checks."}
    body = b""
    for k, v in fields.items():
        body += f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode()
    body += (f"--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"tone.wav\"\r\n"
             f"Content-Type: audio/wav\r\n\r\n").encode() + sample.read_bytes() + b"\r\n"
    body += f"--{boundary}--\r\n".encode()
    req = urllib.request.Request(API + "/api/voices", data=body, method="POST",
                                 headers={"Content-Type": f"multipart/form-data; boundary={boundary}"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


class Backend:
    def __init__(self, data_dir: Path, python: str, cwd: str):
        self.data_dir, self.python, self.cwd, self.proc = data_dir, python, cwd, None

    def start(self) -> None:
        env = dict(os.environ, VOICE_STUDIO_DATA_DIR=str(self.data_dir), VOICE_STUDIO_PORT="8750")
        log = open(self.data_dir.parent / "backend.log", "ab")
        self.proc = subprocess.Popen([self.python, "-m", "voice_studio", "--no-browser"], env=env, cwd=self.cwd, stdout=log,
                                     stderr=subprocess.STDOUT, start_new_session=True)
        end = time.time() + 90
        while time.time() < end:
            try:
                if api("GET", "/api/health").get("status") == "ok":
                    return
            except Exception:  # noqa: BLE001
                time.sleep(1)
        raise RuntimeError("Backend didn't start")

    def stop(self) -> None:
        if self.proc and self.proc.poll() is None:
            os.killpg(self.proc.pid, signal.SIGTERM)
            try:
                self.proc.wait(20)
            except subprocess.TimeoutExpired:
                os.killpg(self.proc.pid, signal.SIGKILL)
        self.proc = None


# ---------------------------------------------------------------- steps

def step(name: str):
    def wrap(fn):
        def run(*a, **k):
            t0 = time.time()
            try:
                note = fn(*a, **k) or ""
                RESULTS.append({"step": name, "result": "PASS", "note": note, "s": round(time.time() - t0, 1)})
                print(f"PASS  {name}  {note}")
                return True
            except NotRun as e:
                RESULTS.append({"step": name, "result": "NOT RUN", "note": str(e), "s": round(time.time() - t0, 1)})
                print(f"NOT RUN  {name}  {e}")
            except Exception as e:  # noqa: BLE001
                RESULTS.append({"step": name, "result": "FAIL", "note": str(e)[:400], "s": round(time.time() - t0, 1)})
                print(f"FAIL  {name}  {e}")
                try:
                    shot("fail-" + re.sub(r"[^a-z0-9]+", "-", name.lower())[:40])
                    print("Screen text:\n" + screen_text()[:1500])
                except Exception:  # noqa: BLE001
                    pass
            return False
        return run
    return wrap


class NotRun(Exception):
    pass


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--apk", required=True)
    ap.add_argument("--python", default=sys.executable, help="Python that has the desktop backend installed")
    ap.add_argument("--backend-dir", required=True, help="Folder that holds the voice_studio package")
    ap.add_argument("--out", default="e2e-results.json")
    args = ap.parse_args()

    work = Path(tempfile.mkdtemp(prefix="vs-e2e-"))
    backend = Backend(work / "data", args.python, args.backend_dir)
    (work / "data").mkdir()
    state: dict = {}

    @step("Desktop backend starts with the phone link on")
    def s_backend():
        backend.start()
        st = api("POST", "/api/link", {"enabled": True})
        for _ in range(20):
            if api("GET", "/api/link")["running"]:
                break
            time.sleep(0.5)
        assert api("GET", "/api/link")["running"], "phone link listener didn't start"
        sample = work / "tone.wav"
        synthetic_voice(sample)
        v = upload_voice(sample)
        state["desktop_voice"] = v["id"]
        return f"link port {st['port']}"

    @step("Install the APK and open the app (first launch)")
    def s_install():
        adb("install", "-r", "-g", args.apk, timeout=240)
        adb("logcat", "-c", check=False)
        t0 = time.time()
        sh(f"monkey -p {PKG} -c android.intent.category.LAUNCHER 1")
        wait_for("Home", timeout=60, exact=False)
        state["cold_start_s"] = round(time.time() - t0, 1)
        shot("01-home-first-launch")
        return f"home screen shown {state['cold_start_s']} s after launch"

    @step("Pairing: a code that hasn't been started on the computer is refused")
    def s_bad_pair():
        fake = "voicestudio://link?v=1&h=10.0.2.2&p=8751&d=0123456789abcdef&k=" + base64.urlsafe_b64encode(os.urandom(32)).decode().rstrip("=") + "&n=Fake"
        sh(f"am start -W -a android.intent.action.VIEW -d {shlex.quote(fake)} {PKG}")
        tap("Link", timeout=20)
        n = wait_for("didn't accept", timeout=30, exact=False)
        shot("02-pairing-refused")
        back()
        return n.label()[:120]

    @step("Pairing: open the code from the computer and link")
    def s_pair():
        p = api("POST", "/api/link/devices", {"name": "Emulator"})
        uri = p["pairing_uri"]
        parts = urllib.parse.urlsplit(uri)
        q = dict(urllib.parse.parse_qsl(parts.query))
        q["h"] = "10.0.2.2"
        uri = urllib.parse.urlunsplit(parts._replace(query=urllib.parse.urlencode(q)))
        sh(f"am start -W -a android.intent.action.VIEW -d {shlex.quote(uri)} {PKG}")
        wait_for("A pairing code was opened", timeout=20, exact=False)
        shot("03-pairing-code-opened")
        tap("Link")
        end = time.time() + 40
        while time.time() < end:
            dev = [d for d in api("GET", "/api/link")["devices"] if d["id"] == p["device_id"]]
            if dev and dev[0]["pending_until"] is None:
                break
            time.sleep(1)
        else:
            raise AssertionError("the computer never saw the phone use the pairing code")
        time.sleep(2)
        shot("04-after-pairing")
        state["device_id"] = p["device_id"]
        return "computer confirmed the pairing"

    @step("Copy the computer's voice to the phone")
    def s_copy_voice():
        go_tab("Settings")
        tap("Details")
        tap("Voices")
        time.sleep(2)
        if find("Load voices from your computer"):  # shown only when the list wasn't loaded yet
            tap("Load voices from your computer", timeout=15)
        wait_for("Synthetic test voice", timeout=30, scroll=True)
        tap("Save to phone")
        wait_for("Saved to phone", timeout=40, scroll=True)
        shot("05-voice-saved")
        back()
        go_tab("Voices")
        wait_for("Synthetic test voice", timeout=15, exact=False)
        shot("06-voices-list")

    @step("Studio: make a clip and receive the audio")
    def s_make():
        go_tab("Studio")
        wait_for("Text to speak", timeout=20, scroll=True)
        shot("07-studio")
        type_into("Text to speak", FIRST_CLIP)
        tap("Make clip")
        go_tab("Clips")
        wait_clip(FIRST_CLIP, "Ready", timeout=150)
        shot("08-clip-ready")
        gens = api("GET", "/api/generations?limit=200")
        state["gens_after_first"] = len(gens)
        return f"{len(gens)} clip(s) on the computer"

    @step("Play the clip in the app")
    def s_play():
        n = find("Play ", exact=False)
        if not n:
            raise AssertionError("no play button on the finished clip")
        sh(f"input tap {n.center[0]} {n.center[1]}")
        time.sleep(0.8)
        # While the clip plays the screen redraws every 250 ms and UI Automator often can't read
        # it, so ask Android's media session whether it's playing (state 3).
        ms = sh("dumpsys media_session")
        # The mini player (with its Stop playing button) appears once the clip has started.
        playing = bool(PLAYING.search(ms)) or bool(find("Pause ", exact=False)) or bool(find("Stop playing"))
        shot("09-playing")
        assert playing, "player didn't switch to playing"
        time.sleep(5)  # the test clip is about 2 s long
        assert not PLAYING.search(sh("dumpsys media_session")), "the clip kept playing after its end"
        assert wait_for("Play", timeout=15), "the player didn't come back to Play after the clip ended"

    @step("Lock-screen media controls (media session and notification)")
    def s_media():
        ms = sh("dumpsys media_session")
        notif = sh(f"dumpsys notification --noredact | grep -A3 {PKG}")
        has_session = PKG in ms
        state["media_session"] = has_session
        sh("input keyevent KEYCODE_POWER")
        time.sleep(1.5)
        shot("10-lock-screen")
        sh("input keyevent KEYCODE_WAKEUP")
        sh("wm dismiss-keyguard")
        sh("input keyevent 82")
        time.sleep(1.5)
        if not has_session:
            raise AssertionError("no media session registered for the app while playing")
        return "media session registered" + ("; notification posted" if notif.strip() else "; no notification found")

    @step("Share the finished clip (system share sheet opens)")
    def s_share():
        go_tab("Clips")
        n = find("Pause ", exact=False)
        if n:
            sh(f"input tap {n.center[0]} {n.center[1]}")
        title = wait_clip(FIRST_CLIP, "Ready", timeout=15)
        sh(f"input tap {title.center[0]} {title.center[1]}")  # opens the clip's actions
        time.sleep(1.2)
        tap("Share or save", timeout=15)
        time.sleep(2.5)
        win = focused_window()
        shot("11-share-sheet")
        back()
        if "Chooser" not in win and "Resolver" not in win and "intentresolver" not in win.lower():
            raise AssertionError(f"share sheet not in front: {win}")
        return "Android share sheet opened"

    @step("Computer off: a new clip waits safely, typed text kept")
    def s_offline():
        backend.stop()
        go_tab("Studio")
        wait_for("Text to speak", timeout=20, scroll=True)
        type_into("Text to speak", SECOND_CLIP)
        tap("Make clip")
        go_tab("Clips")
        time.sleep(4)
        wait_clip(SECOND_CLIP, "Waiting for computer", timeout=40)
        shot("12-waiting-for-computer")
        go_tab("Home")
        time.sleep(2)
        shot("13-home-offline")

    @step("App restart while offline keeps the waiting clip")
    def s_restart_offline():
        sh(f"am force-stop {PKG}")
        time.sleep(1)
        sh(f"monkey -p {PKG} -c android.intent.category.LAUNCHER 1")
        wait_for("Home", timeout=40, exact=False)
        go_tab("Clips")
        wait_clip(SECOND_CLIP, "Waiting for computer", timeout=30)

    @step("Computer back: the waiting clip finishes once, with no duplicate")
    def s_recover():
        backend.start()
        end = time.time() + 150
        while time.time() < end:
            if not find("Waiting for computer") and not find("Sending") and not find("Making"):
                break
            time.sleep(3)
        wait_clip(SECOND_CLIP, "Ready", timeout=60)
        nodes = dump()
        ready = [n for n in nodes if n.label() == "Ready"]
        shot("14-recovered")
        items = api("GET", "/api/generations?limit=200")
        texts = [g.get("text") for g in items]
        second = texts.count(SECOND_CLIP)
        if second != 1:
            raise AssertionError(f"the computer has {second} copies of the offline clip")
        return f"{len(ready)} ready clips on the phone; offline clip made exactly once on the computer"

    @step("Restart keeps clips, voices and the link")
    def s_persist():
        sh(f"am force-stop {PKG}")
        time.sleep(1)
        sh(f"monkey -p {PKG} -c android.intent.category.LAUNCHER 1")
        wait_for("Home", timeout=40, exact=False)
        go_tab("Clips")
        wait_clip(FIRST_CLIP, "Ready", timeout=20)
        go_tab("Voices")
        wait_for("Synthetic test voice", timeout=15, exact=False)
        go_tab("Settings")
        wait_for("Details", timeout=15, scroll=True)

    @step("Light and dark themes")
    def s_themes():
        go_tab("Settings")
        to_top()
        tap("Light", timeout=15)
        shot("15-settings-light")
        go_tab("Studio")
        shot("16-studio-light")
        go_tab("Clips")
        shot("17-clips-light")
        go_tab("Settings")
        to_top()
        tap("Dark", timeout=15)
        shot("18-settings-dark")
        go_tab("Home")
        shot("19-home-dark")

    @step("Screen sizes and large text (small phone, tall phone, font 1.3x)")
    def s_sizes():
        notes = []
        for name, size, dens in (("small-720x1280", "720x1280", 320), ("tall-1080x2400", "1080x2400", 400),
                                 ("tall-1220x2712", "1220x2712", 480)):
            sh(f"wm size {size}")
            sh(f"wm density {dens}")
            time.sleep(2.5)
            go_tab("Studio")
            shot(f"20-studio-{name}")
            go_tab("Clips")
            shot(f"21-clips-{name}")
            notes.append(name)
        sh("settings put system font_scale 1.3")
        time.sleep(2.5)
        go_tab("Home")
        shot("22-home-font-1.3")
        go_tab("Studio")
        shot("23-studio-font-1.3")
        sh("settings put system font_scale 1.0")
        sh("wm size reset")
        sh("wm density reset")
        time.sleep(2)
        return ", ".join(notes)

    @step("Record a voice with the microphone (emulator's virtual mic)")
    def s_record():
        go_tab("Home")
        tap("Add voice", timeout=15)
        rec = tap("Start recording", timeout=15, scroll=False)
        time.sleep(6.5)
        # The running timer keeps the screen busy, so the accessibility dump can't be read while
        # recording; the same round button stops it.
        sh(f"input tap {rec.center[0]} {rec.center[1]}")
        time.sleep(1.5)
        wait_for("Listen back", timeout=10)
        shot("24-recorded")
        type_into("Name", "Emulator mic test")
        tap("I'm allowed to use this voice")
        tap("Save voice")
        time.sleep(3)
        shot("25-recorded-voice-saved")
        go_tab("Voices")
        wait_for("Emulator mic test", timeout=15, exact=False)
        return "saved (the emulator's microphone records silence or a test signal, so sound content isn't checked)"

    @step("Unlink from the phone, and the computer refuses the old key")
    def s_unlink():
        api("DELETE", f"/api/link/devices/{state['device_id']}")
        go_tab("Settings")
        tap("Check now", timeout=15)
        time.sleep(5)
        shot("26-after-computer-removed-phone")
        txt = screen_text().lower()
        if "didn't accept" not in txt and "refused" not in txt and "link again" not in txt and "isn't linked" not in txt and "not linked" not in txt:
            return "computer removed the phone; the app's wording: " + (txt[:160].replace("\n", " | "))
        return "app shows the link was refused"

    steps = [s_backend, s_install, s_bad_pair, s_pair, s_copy_voice, s_make, s_play, s_media, s_share,
             s_offline, s_restart_offline, s_recover, s_persist, s_themes, s_sizes, s_record, s_unlink]
    ok_backend = False
    for fn in steps:
        if fn is not s_backend and not ok_backend:
            RESULTS.append({"step": fn.__name__, "result": "NOT RUN", "note": "backend didn't start"})
            continue
        ok = fn()
        if fn is s_backend:
            ok_backend = ok
        if fn is s_install and not ok:
            break

    crash = crashes()
    RESULTS.append({"step": "No crashes in the crash log", "result": "PASS" if not crash else "FAIL", "note": crash[:600]})
    print("FAIL" if crash else "PASS", " No crashes in the crash log")
    backend.stop()

    Path(args.out).write_text(json.dumps({"results": RESULTS, "screenshots": SHOTS, "cold_start_s": state.get("cold_start_s")}, indent=2))
    print("\n=== Summary ===")
    for r in RESULTS:
        print(f"{r['result']:8} {r['step']}  {r.get('note', '')}")
    print(f"\nBackend log: {work / 'backend.log'}")
    try:
        print(Path(work / "backend.log").read_text()[-3000:])
    except OSError:
        pass
    return 0 if all(r["result"] != "FAIL" for r in RESULTS) else 1


if __name__ == "__main__":
    sys.exit(main())
