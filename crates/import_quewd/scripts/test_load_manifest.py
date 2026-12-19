#!/usr/bin/env python3
"""Tests load_manifest.py against a throwaway local Postgres (needs initdb, pg_ctl, psql on PATH).

Run: python3 test_load_manifest.py     Touches only its own temp cluster on a free local port.
"""
import gzip, json, os, shutil, socket, subprocess, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__))
OWNER, OTHER, ORG = "macro|owner@example.test", "macro|other@example.test", "org1"
TABLE = """CREATE TABLE foreign_entity (id uuid PRIMARY KEY NOT NULL, foreign_entity_id text NOT NULL,
 foreign_entity_source text NOT NULL, metadata jsonb NOT NULL DEFAULT '{}'::jsonb, stored_for_id text NOT NULL,
 stored_for_auth_entity text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());"""


def manifest(path, n_folders, n_files, org=ORG, pid="p1"):
    pre = "" if pid == "p1" else pid  # ids stay distinct across organizations
    rows = [{"kind": "meta", "taken_at": "t", "files": n_files}]
    rows.append({"kind": "project", "id": pid, "org": org, "name": "Proj", "brandId": "b1"})
    for i in range(n_folders):
        rows.append({"kind": "folder", "id": f"{pre}f{i}", "org": org, "projectId": pid, "parentId": None, "name": f"F{i}"})
    for i in range(n_files):
        rows.append({"kind": "file", "id": f"{pre}x{i}", "org": org, "projectId": pid, "folderId": f"{pre}f0", "parentId": None,
                     "name": f"x{i}.mp4", "mime": "video/mp4", "size": 1, "bucket": "b", "key": f"k{i}",
                     "createdAt": "2026-10-05T12:00:00.000Z"})
    with gzip.open(path, "wt") as fh:
        fh.write("\n".join(json.dumps(r) for r in rows) + "\n")


class LoadManifest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        for tool in ("initdb", "pg_ctl", "psql"):
            if not shutil.which(tool):
                raise unittest.SkipTest(f"{tool} not on PATH")
        cls.dir = tempfile.mkdtemp(prefix="lm-pg-")
        with socket.socket() as s:
            s.bind(("127.0.0.1", 0))
            cls.port = str(s.getsockname()[1])
        subprocess.run(["initdb", "-D", cls.dir + "/d", "-A", "trust", "-U", "t"], check=True, capture_output=True)
        subprocess.run(["pg_ctl", "-D", cls.dir + "/d", "-o", f"-p {cls.port} -k {cls.dir} -c listen_addresses=''", "-l", cls.dir + "/log", "-w", "start"], check=True, capture_output=True)
        cls.psql(["-c", "CREATE DATABASE lm"])
        cls.psql([ "-d", "lm", "-c", TABLE])

    @classmethod
    def tearDownClass(cls):
        subprocess.run(["pg_ctl", "-D", cls.dir + "/d", "-m", "immediate", "stop"], capture_output=True)
        shutil.rmtree(cls.dir, ignore_errors=True)

    @classmethod
    def psql(cls, args, stdin=None):
        return subprocess.run(["psql", "-h", cls.dir, "-p", cls.port, "-U", "t", "-d", "postgres", "-tA", "-v", "ON_ERROR_STOP=1", *args],
                              input=stdin, capture_output=True, text=True)

    def setUp(self):
        self.psql(["-d", "lm", "-c", "TRUNCATE foreign_entity; DROP TABLE IF EXISTS a_rows"])
        self.path = self.dir + "/m.jsonl.gz"

    def load(self, owner=OWNER, flag=False, org=ORG, replace=False):
        cmd = [sys.executable, os.path.join(HERE, "load_manifest.py"), self.path, owner, org] + (["--allow-mass-delete"] if flag else []) + (["--replace-organization"] if replace else [])
        sql = subprocess.run(cmd, capture_output=True, text=True, check=True).stdout
        return self.psql(["-d", "lm"], stdin=sql)

    def count(self, where="true"):
        return int(self.psql(["-d", "lm", "-c", f"SELECT count(*) FROM foreign_entity WHERE {where}"]).stdout.strip())

    def seed_other_rows(self):
        # A brand and a task of this owner, a folder of another owner, a folder from another source.
        self.psql(["-d", "lm", "-c", f"""INSERT INTO foreign_entity (id, foreign_entity_id, foreign_entity_source, stored_for_id, stored_for_auth_entity) VALUES
          (gen_random_uuid(), 'brand:b1', 'quewd', '{OWNER}', 'user'),
          (gen_random_uuid(), 'task:t1', 'quewd', '{OWNER}', 'user'),
          (gen_random_uuid(), 'folder:zzz', 'quewd', '{OTHER}', 'user'),
          (gen_random_uuid(), 'folder:zzz', 'github', '{OWNER}', 'user')"""])

    def test_removes_rows_gone_from_a_newer_manifest_and_nothing_else(self):
        manifest(self.path, 30, 30)
        self.assertEqual(self.load().returncode, 0)
        self.seed_other_rows()
        self.assertEqual(self.count(f"stored_for_id='{OWNER}' AND foreign_entity_source='quewd' AND foreign_entity_id !~ '^(brand|task):'"), 62)
        manifest(self.path, 28, 28)  # 2 folders and 2 files gone: well under 25 percent
        r = self.load()
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.count("foreign_entity_id ~ '^folder:f' AND stored_for_id='" + OWNER + "'"), 28)
        self.assertEqual(self.count("foreign_entity_id ~ '^file:' AND stored_for_id='" + OWNER + "'"), 28)
        self.assertEqual(self.count("foreign_entity_id ~ '^(brand|task):'"), 2)
        self.assertEqual(self.count(f"stored_for_id='{OTHER}'"), 1)
        self.assertEqual(self.count("foreign_entity_source='github'"), 1)

    def test_stops_when_more_than_a_quarter_would_go(self):
        manifest(self.path, 30, 30)
        self.load()
        before = self.count()
        manifest(self.path, 10, 10)  # most rows gone
        r = self.load()
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("refusing to remove", r.stderr)
        self.assertEqual(self.count(), before, "the failed run must change nothing")

    def test_flag_allows_a_big_removal(self):
        manifest(self.path, 30, 30)
        self.load()
        manifest(self.path, 10, 10)
        r = self.load(flag=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertEqual(self.count("foreign_entity_id ~ '^(folder|file|project):'"), 1 + 1 + 10 + 10)  # project + its folder row + 10 + 10

    def test_a_small_set_may_drop_a_few_rows(self):
        manifest(self.path, 3, 3)
        self.load()
        manifest(self.path, 1, 1)  # 4 gone of 8, but within the floor of 5
        self.assertEqual(self.load().returncode, 0)

    def test_files_carry_their_created_date_and_a_rerun_keeps_local_edits(self):
        manifest(self.path, 1, 1)
        self.load()
        got = self.psql(["-d", "lm", "-c", "SELECT metadata->>'createdAt' FROM foreign_entity WHERE foreign_entity_id = 'file:x0'"]).stdout.strip()
        self.assertEqual(got, "2026-10-05T12:00:00.000Z")
        self.psql(["-d", "lm", "-c", """UPDATE foreign_entity SET metadata = metadata || '{"local": {"starred": true, "name": "Mine"}}' WHERE foreign_entity_id = 'file:x0'"""])
        self.assertEqual(self.load().returncode, 0)
        kept = self.psql(["-d", "lm", "-c", "SELECT (metadata->'local'->>'name') || (metadata->>'createdAt') FROM foreign_entity WHERE foreign_entity_id = 'file:x0'"]).stdout.strip()
        self.assertEqual(kept, "Mine2026-10-05T12:00:00.000Z")

    def fill(self, dry=False):
        cmd = [sys.executable, os.path.join(HERE, "fill_created_at.py"), self.path, OWNER, ORG] + (["--dry-run"] if dry else [])
        sql = subprocess.run(cmd, capture_output=True, text=True, check=True).stdout
        return self.psql(["-d", "lm"], stdin=sql)

    def test_fill_adds_only_created_at_and_a_dry_run_writes_nothing(self):
        manifest(self.path, 1, 2)
        self.load()
        # Strip the dates, as the live rows are today, and add the person's own edit.
        self.psql(["-d", "lm", "-c", """UPDATE foreign_entity SET metadata = (metadata - 'createdAt') || '{"local": {"name": "Mine", "starred": true}}' WHERE foreign_entity_id LIKE 'file:%'"""])
        before = self.psql(["-d", "lm", "-c", "SELECT jsonb_agg(metadata - 'createdAt' ORDER BY foreign_entity_id) FROM foreign_entity WHERE foreign_entity_id LIKE 'file:%'"]).stdout
        n = self.count()
        dry = self.fill(dry=True)
        self.assertIn("2|0|2", dry.stdout)
        self.assertEqual(self.count("metadata ? 'createdAt' AND foreign_entity_id LIKE 'file:%'"), 0)
        self.assertEqual(self.fill().returncode, 0)
        self.assertEqual(self.count("metadata->>'createdAt' = '2026-10-05T12:00:00.000Z' AND foreign_entity_id LIKE 'file:%'"), 2)
        after = self.psql(["-d", "lm", "-c", "SELECT jsonb_agg(metadata - 'createdAt' ORDER BY foreign_entity_id) FROM foreign_entity WHERE foreign_entity_id LIKE 'file:%'"]).stdout
        self.assertEqual(before, after)  # nothing but createdAt changed, local edits intact
        self.assertEqual(self.count(), n)  # no row added or removed
        # A second run finds nothing left to fill.
        self.assertIn("2|2|0", self.fill(dry=True).stdout)

    def test_first_load_and_rerun_remove_nothing(self):
        manifest(self.path, 5, 5)
        self.load()
        n = self.count()
        self.assertEqual(self.load().returncode, 0)
        self.assertEqual(self.count(), n)

    def test_refuses_a_manifest_of_another_organization(self):
        manifest(self.path, 5, 5)
        self.load()
        before = self.count()
        manifest(self.path, 5, 5, org="org2", pid="p2")
        r = self.load(org="org2")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("another organization", r.stderr)
        self.assertEqual(self.count(), before, "the refused run must change nothing")
        r = self.load(org="org2", replace=True, flag=True)
        self.assertEqual(r.returncode, 0, r.stderr)

    def test_folder_rows_carry_their_parent_id(self):
        manifest(self.path, 3, 3)
        self.load()
        out = self.psql(["-d", "lm", "-c", "SELECT metadata->>'parentId' FROM foreign_entity WHERE foreign_entity_id = 'folder:f1'"]).stdout.strip()
        self.assertEqual(out, "p1")

    def test_a_second_organizations_load_never_removes_the_first_ones_rows(self):
        # The owner holds rows of two organizations (A: 20 rows, B: 200). Loading B
        # again would drop A's 20 rows, only 9 percent, under the mass-delete stop.
        manifest(self.path, 10, 8, org="orgA", pid="pa")
        self.load(org="orgA")
        self.psql(["-d", "lm", "-c", "CREATE TABLE a_rows AS SELECT * FROM foreign_entity"])
        manifest(self.path, 100, 98, org="orgB", pid="pb")
        r = self.load(org="orgB", replace=True, flag=True)
        self.assertEqual(r.returncode, 0, r.stderr)
        # Both organizations' rows now sit under the owner (as they could from older loads).
        self.psql(["-d", "lm", "-c", "INSERT INTO foreign_entity SELECT * FROM a_rows; DROP TABLE a_rows"])
        total = self.count("foreign_entity_id ~ '^(project|folder|file):'")
        self.assertEqual(total, 220)
        r = self.load(org="orgB")
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("another organization", r.stderr)
        self.assertEqual(self.count("foreign_entity_id ~ '^(project|folder|file):'"), 220)

    def test_rows_without_an_organization_need_the_flag_to_go(self):
        manifest(self.path, 30, 30)
        self.load()
        # Rows written before organizations were recorded.
        self.psql(["-d", "lm", "-c", "UPDATE foreign_entity SET metadata = metadata - 'org'"])
        manifest(self.path, 29, 30)  # one folder gone, well under 25 percent
        r = self.load()
        self.assertNotEqual(r.returncode, 0)
        self.assertIn("no organization recorded", r.stderr)
        self.assertEqual(self.load(replace=True).returncode, 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
