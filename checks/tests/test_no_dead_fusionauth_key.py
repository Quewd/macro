"""no_dead_fusionauth_key fails on a retired key, in a throwaway git tree."""

import contextlib
import hashlib
import io
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "checks" / "python"))

import no_dead_fusionauth_key  # noqa: E402

FAKE_RETIRED = "00000000-fake-4000-8000-retiredkey00"


class NoDeadFusionauthKey(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        subprocess.run(["git", "init", "-q", str(self.root)], check=True)
        hashes = mock.patch.object(
            no_dead_fusionauth_key,
            "RETIRED_KEY_HASHES",
            {hashlib.sha256(FAKE_RETIRED.encode()).hexdigest()},
        )
        hashes.start()
        self.addCleanup(hashes.stop)
        self.write("infra/kickstart.json", '{"apiKeys": [{"key": "local-fusionauth-api-key"}]}')

    def write(self, path: str, text: str) -> None:
        (self.root / path).parent.mkdir(parents=True, exist_ok=True)
        (self.root / path).write_text(text)
        subprocess.run(["git", "-C", str(self.root), "add", path], check=True)

    def run_check(self) -> tuple[int, str]:
        out = io.StringIO()
        with contextlib.chdir(self.root), contextlib.redirect_stdout(out):
            code = no_dead_fusionauth_key.main()
        return code, out.getvalue()

    def test_a_tree_without_retired_keys_passes(self) -> None:
        self.assertEqual(self.run_check(), (0, ""))

    def test_a_retired_key_in_a_kickstart_fails(self) -> None:
        self.write("infra/kickstart.json", f'{{"apiKeys": [{{"key": "{FAKE_RETIRED}"}}]}}')
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("infra/kickstart.json:1: carries a retired FusionAuth API key", out)
        self.assertNotIn(FAKE_RETIRED, out)

    def test_a_retired_key_in_a_justfile_default_fails(self) -> None:
        self.write("tooling/justfile", f'KEY="${{KEY:-{FAKE_RETIRED}}}"\n')
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("tooling/justfile:1:", out)


if __name__ == "__main__":
    unittest.main()
