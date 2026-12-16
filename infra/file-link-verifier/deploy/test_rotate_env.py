"""Run: python3 -m unittest discover infra/file-link-verifier/deploy"""
import os
import subprocess
import sys
import tempfile
import unittest

SCRIPT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "rotate-env.py")
SECRET = "a1" * 32
PEM = "-----BEGIN RSA PRIVATE " + "KEY-----\nline1\nline2\n-----END RSA PRIVATE " + "KEY-----\n"
# Shaped like the live file: values others set, a comment, an empty value, a quoted value holding '='.
ENV = """# generated
ENVIRONMENT=local
BASE_URL=https://api.example.com/auth
GOOGLE_CLIENT_SECRET="a=b c"
OUTLOOK_CONNECTIONS_ENABLED=false
EMPTY=
DOCUMENT_STORAGE_SERVICE_CLOUDFRONT_SIGNER_PRIVATE_KEY=test-private-key
DOCUMENT_STORAGE_SERVICE_CLOUDFRONT_SIGNER_PRIVATE_KEY_SECRET_NAME=test-private-key
EMAIL_SERVICE_CLOUDFRONT_SIGNER_PRIVATE_KEY="old"
"""


class RotateEnv(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.env = self.write("cloud.env", ENV)
        self.write("signing-secret", SECRET)
        self.write("cdn-private.pem", PEM)

    def write(self, name, text):
        path = os.path.join(self.dir.name, name)
        with open(path, "w") as f:
            f.write(text)
        os.chmod(path, 0o640)
        return path

    def run_script(self, *flags):
        return subprocess.run(
            [sys.executable, SCRIPT, self.env, self.dir.name, *flags], capture_output=True, text=True
        )

    def read(self):
        with open(self.env) as f:
            return f.read()

    def test_every_signer_gets_the_key_and_other_lines_stay(self):
        result = self.run_script()
        self.assertEqual(result.returncode, 0, result.stderr)
        values = dict(line.split("=", 1) for line in self.read().splitlines() if "=" in line)
        key = '"' + PEM.strip().replace("\n", "\\n") + '"'
        self.assertEqual(values["DOCUMENT_STORAGE_SERVICE_CLOUDFRONT_SIGNER_PRIVATE_KEY"], key)
        self.assertEqual(values["DOCUMENT_STORAGE_SERVICE_CLOUDFRONT_SIGNER_PRIVATE_KEY_SECRET_NAME"], key)
        self.assertEqual(values["EMAIL_SERVICE_CLOUDFRONT_SIGNER_PRIVATE_KEY"], key)
        self.assertEqual(values["LOCAL_AWS_SIGNING_SECRET_ACCESS_KEY"], SECRET)
        self.assertEqual(self.read().splitlines()[:6], ENV.splitlines()[:6])
        self.assertEqual(os.stat(self.env).st_mode & 0o777, 0o640)

    def test_it_never_prints_a_value(self):
        printed = self.run_script()
        for hidden in (SECRET, "line1", "a=b c"):
            self.assertNotIn(hidden, printed.stdout + printed.stderr)

    def test_check_reports_without_writing(self):
        self.assertEqual(self.run_script("--check").returncode, 1)
        self.assertEqual(self.read(), ENV)
        self.run_script()
        self.assertEqual(self.run_script("--check").stdout.strip(), "ENV OK")

    def test_running_twice_changes_nothing(self):
        self.run_script()
        once = self.read()
        self.assertIn("changed: nothing", self.run_script().stdout)
        self.assertEqual(self.read(), once)

    def test_a_stack_that_reads_a_secret_store_is_refused(self):
        self.write("cloud.env", ENV.replace("ENVIRONMENT=local", "ENVIRONMENT=prod"))
        self.assertNotEqual(self.run_script().returncode, 0)
        self.assertIn("test-private-key", self.read())


if __name__ == "__main__":
    unittest.main()
