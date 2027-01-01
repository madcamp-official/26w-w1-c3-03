"""검토한 코드 묶음으로 기존 스냅샷을 드라이런한다. 서비스·AWS 저장소는 변경하지 않는다."""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import zlib

SNAPSHOT = Path("/var/tmp/flowcat-board-preflight-2837447e3c364fac86fca38b915f08f3/source.sqlite")
EXPECTED_SHA = "f31ca383ba3431a091627bd7d8cff3e97d98d4056f5dabba6c70adde055f6367"
FILES = {"server/db/dynamodb/migrate.mjs", "server/db/dynamodb/model.mjs", "server/db/dynamodb/board-model.mjs",
         "server/community.mjs", "server/db/board.mjs", "server/catalog.json", "server/achievements.mjs", "server/titles.json"}


def checksum(path):
    value = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(1048576), b""):
            value.update(chunk)
    return value.hexdigest()


def run(encoded, snapshot=SNAPSHOT, expected_sha=EXPECTED_SHA, node_path="/usr/bin/node"):
    raw = zlib.decompress(base64.b64decode(encoded, validate=True))
    if len(raw) > 131072:
        raise RuntimeError("Code bundle too large")
    payload = json.loads(raw)
    if not re.fullmatch(r"[a-f0-9]{40}", payload["commit"]) or not re.fullmatch(r"[a-f0-9]{32}", payload["jobId"]):
        raise RuntimeError("Invalid source identity")
    if type(payload["referenceTime"]) is not int or not 0 < payload["referenceTime"] < 9007199254740991:
        raise RuntimeError("Invalid reference time")
    if payload["snapshotSha256"] != expected_sha or snapshot.is_symlink() or checksum(snapshot) != expected_sha:
        raise RuntimeError("Snapshot checksum differs")
    entries = payload["files"]
    if len(entries) != len(FILES) or {entry["path"] for entry in entries} != FILES:
        raise RuntimeError("Code file set differs")
    os.umask(0o077)
    target = snapshot.parent / ("dry-run-" + payload["jobId"])
    target.mkdir(mode=0o700)  # 이전 실행 결과나 운영 코드를 덮어쓰지 않는다.
    for entry in entries:
        body = entry["utf8"].encode("utf-8")
        if hashlib.sha256(body).hexdigest() != entry["sha256"]:
            raise RuntimeError("Code checksum differs")
        path = target / entry["path"]
        path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        with path.open("xb") as stream:
            stream.write(body)
    # AWS 자격 증명·프로필을 전달하지 않으며 --apply/--verify도 사용하지 않는다.
    completed = subprocess.run([node_path, str(target / "server/db/dynamodb/migrate.mjs"),
                                "--source", str(snapshot), "--reference-time", str(payload["referenceTime"])],
                               cwd=target, env={"PATH": "/usr/bin:/bin", "NODE_NO_WARNINGS": "1"},
                               capture_output=True, text=True, timeout=90)
    unchanged = checksum(snapshot) == expected_sha
    if completed.returncode != 0 or not unchanged:
        raise RuntimeError("Dry run failed or snapshot differs")
    plan = json.loads(completed.stdout)
    if plan.get("dryRun") is not True or plan.get("sourceSha256") != expected_sha:
        raise RuntimeError("Unexpected dry run result")
    report = {"ok": True, "toolCommit": payload["commit"], "bundleSha256": hashlib.sha256(raw).hexdigest(),
              "snapshotUnchanged": unchanged, "dynamoWrites": False, "serviceRestarted": False, "plan": plan}
    (target / "result.json").write_text(json.dumps(report), encoding="utf-8")
    print(json.dumps(report))


def entrypoint(encoded):
    try:
        run(encoded)
    except Exception as error:
        print(json.dumps({"ok": False, "errorType": type(error).__name__}))
        raise SystemExit(1)
