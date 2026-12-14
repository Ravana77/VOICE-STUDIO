"""Browser QA with Microsoft Edge (already installed on Windows) through Playwright.

Walks the app as a person would: dashboard, recording a voice with the microphone (Edge's
fake microphone plays a WAV file), uploading a voice, generating speech in the Studio, History,
Settings, the narrow-window layout and keyboard focus. Screenshots go into the job log as
base64 (and into --out). Fails on page errors, console errors or failed requests.
"""

from __future__ import annotations

import argparse
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from common import app_url, print_image, write_report  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--mic-wav", required=True, help="16-bit WAV that Edge's fake microphone plays")
    ap.add_argument("--mic-text", required=True)
    ap.add_argument("--upload", required=True, help="an audio file to upload as a second voice")
    ap.add_argument("--upload-text", required=True)
    ap.add_argument("--out", default="qa-out")
    ap.add_argument("--channel", default="msedge")
    ap.add_argument("--generate-timeout", type=float, default=1200)
    args = ap.parse_args()
    out = Path(args.out)
    shots = out / "screens"
    shots.mkdir(parents=True, exist_ok=True)
    url = app_url()
    report: dict = {"steps": {}, "console_errors": [], "page_errors": [], "failed_requests": [], "checks": {}}
    steps = report["steps"]

    from playwright.sync_api import expect, sync_playwright

    def shot(page, name: str) -> None:
        data = page.screenshot(type="jpeg", quality=55, full_page=True)
        (shots / f"{name}.jpg").write_bytes(data)
        print_image(name, data)

    def step(name: str, fn) -> None:
        t = time.time()
        try:
            fn()
            steps[name] = {"ok": True, "s": round(time.time() - t, 1)}
        except Exception as exc:  # noqa: BLE001
            steps[name] = {"ok": False, "error": f"{exc.__class__.__name__}: {str(exc)[:400]}"}
            try:
                shot(page, f"FAILED-{name}")
            except Exception:  # noqa: BLE001
                pass
        print(f"step {name}: {steps[name]}")

    with sync_playwright() as p:
        browser = p.chromium.launch(channel=args.channel, args=[
            "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream",
            f"--use-file-for-fake-audio-capture={Path(args.mic_wav).resolve()}",
        ])
        ctx = browser.new_context(viewport={"width": 1366, "height": 768}, permissions=["microphone"],
                                  accept_downloads=True)
        page = ctx.new_page()
        page.on("console", lambda m: m.type == "error" and report["console_errors"].append(m.text[:300]))
        page.on("pageerror", lambda e: report["page_errors"].append(str(e)[:300]))
        page.on("requestfailed", lambda r: report["failed_requests"].append(f"{r.method} {r.url} {r.failure}"))
        page.on("response", lambda r: r.status >= 500 and report["failed_requests"].append(f"{r.status} {r.url}"))

        def dashboard():
            page.goto(url)
            expect(page.get_by_role("heading").first).to_be_visible()
            page.wait_for_load_state("networkidle")
            shot(page, "01-dashboard")

        def record_voice():
            page.goto(f"{url}/record")
            page.get_by_role("tab", name="Record").click()
            page.get_by_role("button", name="Start recording").click()
            page.wait_for_timeout(9000)
            page.get_by_role("button", name="Stop recording").click()
            page.wait_for_timeout(1000)
            page.get_by_label("Name").fill("Recorded in Edge")
            page.get_by_label("Words spoken in the sample").fill(args.mic_text)
            page.get_by_role("checkbox").check()
            shot(page, "02-record-filled")
            page.get_by_role("button", name="Save voice").click()
            page.wait_for_url("**/library", timeout=60000)
            expect(page.get_by_text("Recorded in Edge").first).to_be_visible()

        def upload_voice():
            page.goto(f"{url}/record")
            page.get_by_role("tab", name="Upload a file").click()
            page.locator("input[type=file]").set_input_files(args.upload)
            page.get_by_label("Name").fill("Uploaded in Edge")
            page.get_by_label("Words spoken in the sample").fill(args.upload_text)
            page.get_by_role("checkbox").check()
            page.get_by_role("button", name="Save voice").click()
            page.wait_for_url("**/library", timeout=60000)
            page.wait_for_load_state("networkidle")
            shot(page, "03-library")

        def studio_generate():
            page.goto(f"{url}/studio")
            page.get_by_label("Voice", exact=True).select_option(label="Recorded in Edge")
            page.get_by_label("Text to speak").fill("Hello from the Edge browser test. This clip was made in the Studio.")
            shot(page, "04-studio")
            page.get_by_role("button", name="Generate").click()
            region = page.get_by_role("region", name="Latest clip")
            expect(region).to_be_visible(timeout=30000)
            page.wait_for_timeout(5000)
            shot(page, "05-studio-progress")
            expect(region.get_by_role("button", name="Make another take")).to_be_visible(timeout=args.generate_timeout * 1000)
            shot(page, "06-studio-done")
            with page.expect_download() as dl:
                region.get_by_role("link", name="MP3").or_(region.get_by_role("button", name="MP3")).first.click()
            path = dl.value.path()
            report["mp3_download_bytes"] = Path(path).stat().st_size if path else 0

        def history():
            page.goto(f"{url}/history")
            page.wait_for_load_state("networkidle")
            shot(page, "07-history")

        def settings():
            page.goto(f"{url}/settings")
            page.wait_for_load_state("networkidle")
            shot(page, "08-settings")

        def narrow():
            page.set_viewport_size({"width": 800, "height": 900})
            page.goto(f"{url}/studio")
            page.wait_for_load_state("networkidle")
            shot(page, "09-narrow-studio")
            page.set_viewport_size({"width": 1366, "height": 768})

        def keyboard():
            page.goto(f"{url}/")
            page.wait_for_load_state("networkidle")
            for _ in range(3):
                page.keyboard.press("Tab")
            focused = page.evaluate("() => { const e = document.activeElement; const s = getComputedStyle(e); "
                                    "return {tag: e.tagName, text: (e.textContent||'').trim().slice(0,40), outline: s.outlineStyle + ' ' + s.outlineWidth, shadow: s.boxShadow}; }")
            report["keyboard_focus"] = focused
            shot(page, "10-keyboard-focus")

        for name, fn in (("dashboard", dashboard), ("record_voice", record_voice), ("upload_voice", upload_voice),
                         ("studio_generate", studio_generate), ("history", history), ("settings", settings),
                         ("narrow_window", narrow), ("keyboard", keyboard)):
            step(name, fn)
        report["edge_version"] = browser.version
        browser.close()

    checks = report["checks"]
    checks["all_steps"] = all(s["ok"] for s in steps.values())
    checks["no_page_errors"] = not report["page_errors"]
    checks["no_console_errors"] = not report["console_errors"]
    checks["no_failed_requests"] = not [r for r in report["failed_requests"] if "net::ERR_ABORTED" not in r]
    checks["mp3_downloaded"] = report.get("mp3_download_bytes", 0) > 10_000
    report["ok"] = all(checks.values())
    write_report(out, "qa-ui", report)
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
