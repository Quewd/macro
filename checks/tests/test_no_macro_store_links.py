"""no_macro_store_links fails on the mistakes it guards against, in a throwaway tree."""

import contextlib
import io
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "checks" / "python"))

import no_macro_store_links  # noqa: E402

LINK = "apps/web/src/lib/core/mobile/native-update-link.ts"


class NoMacroStoreLinks(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        self.write(LINK, "'https://apps.apple.com/app/id6849313898'")
        self.write("apps/marketing/src/legacy.ts", "'https://quewd.com/app/book/x/macro-demo'")
        allowed = mock.patch.object(
            no_macro_store_links, "ALLOWED", {"apps/marketing/src/legacy.ts": "reason"}
        )
        allowed.start()
        self.addCleanup(allowed.stop)

    def write(self, path: str, text: str) -> None:
        (self.root / path).parent.mkdir(parents=True, exist_ok=True)
        (self.root / path).write_text(text)

    def run_check(self) -> tuple[int, str]:
        out = io.StringIO()
        with contextlib.chdir(self.root), contextlib.redirect_stdout(out):
            code = no_macro_store_links.main()
        return code, out.getvalue()

    def test_quewd_listings_and_allowlisted_files_pass(self) -> None:
        self.assertEqual(self.run_check(), (0, ""))

    def test_macro_app_store_listing_fails(self) -> None:
        self.write(LINK, "'https://apps.apple.com/us/app/macro-app/id6743133649'")
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn(f"{LINK}: links Macro's App Store listing", out)

    def test_macro_play_listing_fails(self) -> None:
        self.write("README.md", "details?id=com.macro.workspace.mobile")
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("README.md: links Macro's Google Play listing", out)

    def test_macro_demo_booking_fails(self) -> None:
        self.write("apps/web/src/a.tsx", "href='/app/book/x/macro-demo'")
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("apps/web/src/a.tsx: links Macro's demo booking page", out)

    def test_demo_event_names_pass(self) -> None:
        self.write("apps/web/src/a.ts", "'macro-demo-interaction'")
        self.assertEqual(self.run_check(), (0, ""))

    def test_an_allowlist_entry_that_no_longer_links_fails(self) -> None:
        self.write("apps/marketing/src/legacy.ts", "")
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("legacy.ts no longer links Macro", out)


if __name__ == "__main__":
    unittest.main()
