"""승인 후 실행: 운영 DB 읽기 전용 백업과 게시판 메타데이터 검사. 서비스 설정은 바꾸지 않는다."""
import hashlib
import json
import os
from pathlib import Path
import sqlite3
import sys

SOURCE = Path("/home/ubuntu/campfire/server/data/campfire.sqlite")
EXPECTED = {"accounts", "account_activity", "administrators", "sessions", "cat_album", "album_imports",
            "album_encounters", "achievement_counts", "achievement_secrets", "rooms", "participants", "messages",
            "admin_events", "client_errors", "album_error_details", "server_events", "board_entries"}
BOARD_COLUMNS = {"id", "parent", "category", "title", "body", "author", "cat", "created"}


def run(destination):
    if not SOURCE.is_file():
        raise RuntimeError("Source missing")
    root = Path(destination)
    if root.parent != Path("/var/tmp") or not root.name.startswith("flowcat-board-preflight-"):
        raise RuntimeError("Invalid backup destination")
    os.umask(0o077)
    root.mkdir(mode=0o700)  # 기존 경로를 덮어쓰지 않는다.
    backup = root / "source.sqlite"
    source = sqlite3.connect(SOURCE.as_uri() + "?mode=ro", uri=True, timeout=5)
    target = sqlite3.connect(str(backup))
    try:
        source.execute("PRAGMA query_only=ON")
        source.backup(target)
    finally:
        target.close()
        source.close()
    db = sqlite3.connect(backup.as_uri() + "?mode=ro", uri=True)
    try:
        db.execute("PRAGMA query_only=ON")
        names = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'") if not row[0].startswith("sqlite_")}
        if names - {"board_reactions", "board_photos", "board_reply_targets", "daily_words", "daily_plays", "game_scores", "daily_names"} != EXPECTED:  # 나중에 추가한 테이블은 없어도 된다.
            raise RuntimeError("Source table set differs")
        columns = {row[1] for row in db.execute('PRAGMA table_info("board_entries")')}
        if columns != BOARD_COLUMNS:
            raise RuntimeError("Board columns differ")
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)] or db.execute("PRAGMA foreign_key_check").fetchall():
            raise RuntimeError("Integrity check failed")
        total, posts, comments, maximum = db.execute("SELECT count(*),sum(parent IS NULL),sum(parent IS NOT NULL),coalesce(max(id),0) FROM board_entries").fetchone()
        orphan = db.execute("SELECT count(*) FROM board_entries c LEFT JOIN board_entries p ON c.parent=p.id WHERE c.parent IS NOT NULL AND (p.id IS NULL OR p.parent IS NOT NULL)").fetchone()[0]
        if orphan:
            raise RuntimeError("Invalid board parent references")
        with backup.open("rb") as stream:
            digest = hashlib.file_digest(stream, "sha256").hexdigest()
        manifest = {"ok": True, "kind": "preflight-not-final-cutover", "source": str(SOURCE), "backup": str(backup),
                    "sha256": digest, "bytes": backup.stat().st_size, "tableCount": len(names),
                    "board": {"rows": total, "posts": posts or 0, "comments": comments or 0, "maxId": maximum, "invalidParents": orphan},
                    "integrityOK": True, "serviceRestarted": False, "dynamoWrites": False}
        (root / "manifest.json").write_text(json.dumps(manifest), encoding="utf-8")
        print(json.dumps(manifest))
    finally:
        db.close()


if __name__ == "__main__":
    try:
        run(sys.argv[1])
    except Exception as error:
        print(json.dumps({"ok": False, "errorType": type(error).__name__}))
        sys.exit(1)
