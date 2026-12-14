import io
import json
import zipfile

import pytest

from voice_studio import voice_package


def export(client, voice_id):
    r = client.get(f"/api/voices/{voice_id}/package")
    assert r.status_code == 200, r.text
    assert ".vsvoice" in r.headers["content-disposition"]
    return r.content


def do_import(client, data, consent="true"):
    return client.post("/api/voices/import", data={"consent": consent},
                       files={"file": ("voice.vsvoice", data, "application/zip")})


def test_export_then_import_round_trip(client, voice):
    data = export(client, voice["id"])
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        manifest = json.loads(z.read("manifest.json"))
        assert manifest["format"] == "voice-studio-voice" and manifest["name"] == "Tester"
        assert manifest["ref_text"] == "Hello there."
        assert any(n.startswith("sample.") for n in z.namelist())
    r = do_import(client, data)
    assert r.status_code == 201, r.text
    new = r.json()
    assert new["id"] != voice["id"] and new["name"] == "Tester" and new["ref_text"] == "Hello there."
    assert client.get(f"/api/voices/{new['id']}/audio").content[:4] == b"RIFF"


def test_import_needs_consent(client, voice):
    data = export(client, voice["id"])
    assert do_import(client, data, consent="false").status_code == 422


def make_package(manifest_changes=None, sample_name="sample.wav", sample=b"RIFF0000WAVE", drop_manifest=False):
    manifest = {"format": "voice-studio-voice", "version": 1, "name": "X", "language": "en",
                "ref_text": "", "sample": sample_name}
    manifest.update(manifest_changes or {})
    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w") as z:
        if not drop_manifest:
            z.writestr("manifest.json", json.dumps(manifest))
        if sample_name:
            z.writestr(sample_name, sample)
    return buf.getvalue()


@pytest.mark.parametrize("data, words", [
    (b"not a zip", "isn't a Voice Studio"),
    (make_package(drop_manifest=True), "isn't a Voice Studio"),
    (make_package({"format": "other"}), "isn't a Voice Studio"),
    (make_package({"version": 99}), "newer"),
    (make_package({"sample": "../evil.wav"}, sample_name="../evil.wav"), "sample"),
    (make_package(sample_name=None), "sample"),
])
def test_bad_packages_are_refused_with_a_reason(data, words):
    with pytest.raises(voice_package.PackageError) as e:
        voice_package.read(data)
    assert words.lower() in str(e.value).lower()


def test_bad_package_over_http_is_a_clear_400(client):
    r = do_import(client, b"not a zip")
    assert r.status_code == 422 and "detail" in r.json()
