"""SSM 승인 후 실행하는 읽기 전용 전환 사전 조사. 비밀·회원·대화 본문은 출력하지 않는다."""
import glob
import json
import os
import pathlib
import re
import shutil
import sqlite3
import subprocess
import urllib.request

ALLOWED_ENV = {"DB_DRIVER", "DB_PATH", "AWS_REGION", "DYNAMODB_TABLE_NAME", "PORT", "NODE_ENV"}
TABLES = {"accounts", "account_activity", "administrators", "sessions", "cat_album", "album_imports",
          "album_encounters", "achievement_counts", "achievement_secrets", "rooms", "participants", "messages",
          "admin_events", "client_errors", "album_error_details", "server_events"}


def command(args):
    completed = subprocess.run(args, capture_output=True, text=True, timeout=10)
    return completed.stdout.strip() if completed.returncode == 0 else None


def inspect(pid, arguments):
    proc = pathlib.Path("/proc") / str(pid)
    cwd = pathlib.Path(os.readlink(proc / "cwd"))
    executable = os.readlink(proc / "exe")
    entries = (proc / "environ").read_bytes().split(b"\0")
    environment = {}
    credential_variables = False
    for entry in entries:
        key, _, value = entry.partition(b"=")
        name = key.decode("ascii", errors="ignore")
        if name in ALLOWED_ENV:
            environment[name] = value.decode("utf-8", errors="replace")
        if name in {"AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN", "AWS_PROFILE"}:
            credential_variables = True
    # 값이 허용된 설정만 읽는다. 파일 전체나 다른 환경변수는 출력하지 않는다.
    script = next(pathlib.Path(arg) for arg in arguments if arg.endswith("server/index.mjs"))
    script = script if script.is_absolute() else cwd / script
    envfile = script.parent / ".env"
    if envfile.is_file():
        for line in envfile.read_text(encoding="utf-8").splitlines():
            match = re.fullmatch(r"\s*(?:export\s+)?([A-Z_]+)\s*=\s*(.*?)\s*", line)
            if match and match[1] in ALLOWED_ENV and match[1] not in environment:
                value = match[2]
                if len(value) > 1 and value[0] == value[-1] and value[0] in "\"'":
                    value = value[1:-1]
                environment[match[1]] = value
    database = pathlib.Path(environment.get("DB_PATH", str(script.parent / "data/campfire.sqlite")))
    database = database if database.is_absolute() else cwd / database
    details = {"pid": pid, "uid": proc.stat().st_uid, "cwd": str(cwd), "node": executable,
               "nodeVersion": command([executable, "--version"]), "settings": environment,
               "credentialEnvironmentPresent": credential_variables,
               "envFilePresent": envfile.is_file(), "gitHead": command(["git", "-c", "safe.directory=" + str(cwd), "-C", str(cwd), "rev-parse", "HEAD"]),
               "trackedChangesPresent": bool(command(["git", "-c", "safe.directory=" + str(cwd), "-C", str(cwd), "diff", "--name-only"])),
               "diskFreeBytes": shutil.disk_usage(cwd).free}
    cgroups = (proc / "cgroup").read_text()
    units = re.findall(r"/([A-Za-z0-9_.@:-]+\.service)(?:/|$)", cgroups, re.MULTILINE)
    details["systemdUnits"] = sorted(set(units))
    details["pm2Present"] = any(entry.startswith(b"pm_id=") for entry in entries)
    details["sqlite"] = {"path": str(database), "exists": database.is_file()}
    if database.is_file():
        details["sqlite"]["bytes"] = database.stat().st_size
        wal = pathlib.Path(str(database) + "-wal")
        details["sqlite"]["walBytes"] = wal.stat().st_size if wal.is_file() else 0
        connection = sqlite3.connect(database.resolve().as_uri() + "?mode=ro", uri=True, timeout=3)
        try:
            connection.execute("PRAGMA query_only=ON")
            names = {row[0] for row in connection.execute("SELECT name FROM sqlite_master WHERE type='table'") if not row[0].startswith("sqlite_")}
            details["sqlite"]["schemaSupported"] = names == TABLES
            details["sqlite"]["tables"] = {}
            for name in sorted(names & TABLES):
                details["sqlite"]["tables"][name] = {
                    "rows": connection.execute('SELECT count(*) FROM "' + name + '"').fetchone()[0],
                    "columns": [row[1] for row in connection.execute('PRAGMA table_info("' + name + '")')],
                }
            details["sqlite"]["unknownTableCount"] = len(names - TABLES)
            details["sqlite"]["integrityOK"] = connection.execute("PRAGMA quick_check").fetchall() == [("ok",)]
            details["sqlite"]["foreignKeyViolations"] = sum(1 for _ in connection.execute("PRAGMA foreign_key_check"))
        finally:
            connection.close()
    port = environment.get("PORT", "3000")
    if port.isdecimal() and 1 <= int(port) <= 65535:
        try:
            with urllib.request.urlopen("http://127.0.0.1:" + port + "/healthz", timeout=3) as response:
                details["healthHTTPStatus"] = response.status
        except Exception as error:
            details["healthErrorType"] = type(error).__name__
    return details


results = []
for path in glob.glob("/proc/[0-9]*/cmdline"):
    try:
        arguments = [value.decode("utf-8", errors="replace") for value in pathlib.Path(path).read_bytes().split(b"\0") if value]
        if arguments and any(arg.endswith("server/index.mjs") for arg in arguments[1:]):
            results.append(inspect(int(path.split("/")[2]), arguments))
    except (FileNotFoundError, ProcessLookupError):
        continue
    except Exception as error:
        results.append({"inspectionErrorType": type(error).__name__})
print(json.dumps({"readOnlyInspection": True, "applications": results}, ensure_ascii=False))
