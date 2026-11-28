"""Provision and revoke one QA card for a testing project on the active D1 volume."""
import datetime
import hashlib
import json
import re
import sqlite3
import sys
import uuid
from contextlib import closing
from pathlib import Path


def find_database(root, project_id, app_id):
    paths = []
    for path in root.rglob("*.sqlite"):
        with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True)) as conn:
            tables = set(row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type='table'"))
            if {"projects", "apps", "licenses", "winseal_device_keys"} <= tables:
                if conn.execute("""SELECT 1 FROM projects p JOIN apps a ON a.project_id=p.id
                    WHERE p.id=? AND a.id=? AND p.environment='testing' AND p.status='active' AND a.status='active'""",
                                (project_id, app_id)).fetchone():
                    paths.append(path)
    if len(paths) != 1:
        raise ValueError("Expected one active test project database")
    return paths[0]


def execute(operation, root, request):
    project, app, license_id, card = (request[name] for name in ("project_id", "app_id", "license_id", "card"))
    if (operation not in {"prepare", "revoke"} or not re.fullmatch(r"prj_[0-9a-f]{32}", project)
            or not re.fullmatch(r"app_[0-9a-f]{32}", app)
            or not re.fullmatch(r"lic_qa_[0-9a-f]{32}", license_id)
            or not re.fullmatch(r"FTQA-[A-Z0-9]{24}", card)):
        raise ValueError("Invalid test request")
    code_hash = hashlib.sha256(f"{project}:{card}".encode()).hexdigest()
    batch = "batch_qa_" + license_id.removeprefix("lic_qa_")
    path = find_database(root, project, app)
    now = datetime.datetime.now(datetime.timezone.utc)
    timestamp = now.isoformat(timespec="milliseconds").replace("+00:00", "Z")

    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=rw", uri=True, timeout=15)) as conn, conn:
        conn.execute("BEGIN IMMEDIATE")
        if operation == "prepare":
            plans = conn.execute("""SELECT id,entitlements FROM plans WHERE project_id=? AND status='active'
                AND kind='duration' AND duration_days>0 ORDER BY duration_days,id""", (project,)).fetchall()
            plan = next(plan_id for plan_id, entitlements in plans if "CORE" in json.loads(entitlements))
            expiry = (now + datetime.timedelta(minutes=30)).isoformat(timespec="milliseconds").replace("+00:00", "Z")
            conn.execute("""INSERT INTO license_batches(id,project_id,plan_id,prefix,quantity,created_by,created_at)
                VALUES(?,?,?,'FTQA',1,'deployment-qa',?)""", (batch, project, plan, timestamp))
            conn.execute("""INSERT INTO licenses(id,project_id,plan_id,batch_id,code_hash,code_masked,status,expires_at,max_devices,created_at,updated_at)
                VALUES(?,?,?,?,?,'FTQA-••••','unused',?,1,?,?)""", (license_id, project, plan, batch, code_hash, expiry, timestamp, timestamp))
        else:
            row = conn.execute("SELECT activated_at FROM licenses WHERE id=? AND project_id=? AND code_hash=? AND batch_id=?",
                               (license_id, project, code_hash, batch)).fetchone()
            if row is None:
                raise ValueError("Expected a provisioned QA license")
            grants = conn.execute("""SELECT COUNT(*) FROM devices d JOIN winseal_device_keys w ON w.device_id=d.id
                WHERE d.project_id=? AND d.license_id=?""", (project, license_id)).fetchone()[0]
            conn.execute("UPDATE licenses SET status='revoked', updated_at=? WHERE id=? AND project_id=?", (timestamp, license_id, project))
            conn.execute("UPDATE sessions SET status='revoked' WHERE license_id=? AND project_id=?", (license_id, project))
        conn.execute("""INSERT INTO audit_logs(id,user_id,project_id,action,resource_type,resource_id,detail,created_at)
            VALUES(?,'deployment-qa',?,?,'license',?,'{}',?)""",
                     ("audit_"+uuid.uuid4().hex, project, "license.qa_"+operation, license_id, timestamp))
    print("Short-lived launch QA card prepared." if operation == "prepare" else
          f"Launch QA card revoked. Prior activation verified: {bool(row[0])}. Bound device received a grant: {grants == 1}.")


if __name__ == "__main__":
    try:
        execute(sys.argv[1], Path(sys.argv[2]), json.loads(Path(sys.argv[3]).read_text()))
    except (OSError, ValueError, TypeError, KeyError, StopIteration, sqlite3.Error):
        sys.exit("Cannot complete the scoped QA card operation.")
