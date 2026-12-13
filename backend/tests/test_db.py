from voice_studio import db


def test_migrate_creates_schema_and_is_idempotent(tmp_path):
    conn = db.connect(tmp_path / "app.db")
    assert db.migrate(conn) == len(db.MIGRATIONS)
    assert db.migrate(conn) == len(db.MIGRATIONS)
    tables = {r[0] for r in conn.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    assert {"voices", "voice_recordings", "collections", "voice_collections", "generations", "settings"} <= tables


def test_foreign_keys_cascade_voice_delete(tmp_path):
    conn = db.connect(tmp_path / "app.db")
    db.migrate(conn)
    with conn:
        conn.execute(
            "INSERT INTO voices(id, name, consent_confirmed_at, created_at, updated_at) VALUES('v1','A','t','t','t')"
        )
        conn.execute("INSERT INTO collections(id, name, created_at) VALUES('c1','Personal','t')")
        conn.execute("INSERT INTO voice_collections VALUES('v1','c1')")
        conn.execute(
            "INSERT INTO voice_recordings VALUES('r1','v1','o.wav','r.wav',5.0,24000,'t')"
        )
        conn.execute("DELETE FROM voices WHERE id='v1'")
    assert conn.execute("SELECT COUNT(*) FROM voice_recordings").fetchone()[0] == 0
    assert conn.execute("SELECT COUNT(*) FROM voice_collections").fetchone()[0] == 0
    assert conn.execute("SELECT COUNT(*) FROM collections").fetchone()[0] == 1


def test_data_survives_reopen(tmp_path):
    path = tmp_path / "app.db"
    conn = db.connect(path)
    db.migrate(conn)
    with conn:
        conn.execute("INSERT INTO collections(id, name, created_at) VALUES('c1','Narration','t')")
    conn.close()
    conn = db.connect(path)
    db.migrate(conn)
    assert conn.execute("SELECT name FROM collections").fetchone()[0] == "Narration"
