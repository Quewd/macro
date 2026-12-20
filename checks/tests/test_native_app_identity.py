"""native_app_identity fails on the mistakes it guards against, in a throwaway tree."""

import contextlib
import io
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "checks" / "python"))

import native_app_identity  # noqa: E402

DESKTOP_LINKS = {"deep-link": {"desktop": {"schemes": ["quewd", "macro"]}}}
MOBILE_LINKS = {"deep-link": {"mobile": [{"scheme": ["quewd"], "appLink": False}]}}
AUTH = native_app_identity.ANDROID_AUTH_MANIFEST.as_posix()
AUTH_FILTER = (
    '<data android:scheme="quewd" android:host="android-auth" />\n'
    '<data android:scheme="macro" android:host="android-auth" />\n'
)


E2E = "apps/web/tests/native/tauri.e2e.conf.json"
E2E_CONFIG = {"identifier": "com.quewd.desktop.e2e", "plugins": {"deep-link": {"desktop": {"schemes": ["quewd-e2e"]}}}}


class NativeAppIdentity(unittest.TestCase):
    def setUp(self) -> None:
        self.root = Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree, self.root)
        configs = {
            "src-tauri/tauri.conf.json": {"identifier": "com.quewd.desktop", "plugins": DESKTOP_LINKS},
            "src-tauri/tauri.macos.conf.json": {},
            "src-tauri/tauri.windows.conf.json": {"mainBinaryName": "Quewd"},
            "src-tauri/tauri.ios.conf.json": {"identifier": "com.quewd.mobile", "plugins": MOBILE_LINKS},
            "src-tauri/tauri.android.conf.json": {"identifier": "com.quewd.mobile", "plugins": MOBILE_LINKS},
            "desktop-cef/tauri.conf.json": {"identifier": "com.quewd.desktop", "plugins": DESKTOP_LINKS},
        }
        for path, config in configs.items():
            self.config(path, config)
        self.write(E2E, json.dumps(E2E_CONFIG))
        self.write(AUTH, AUTH_FILTER)
        self.write("apps/web/src/lib/core/auth/native-auth.ts", "export const URL = 'quewd:///login';\n")
        # Tests may name the old scheme: parsers accept it as an alias.
        self.write("apps/web/src/features/x/address.test.ts", "'macro://app/settings'\n")

    def write(self, path: str, text: str) -> None:
        (self.root / path).parent.mkdir(parents=True, exist_ok=True)
        (self.root / path).write_text(text)

    def config(self, path: str, config: dict) -> None:
        self.write(f"apps/web/tauri/{path}", json.dumps(config))

    def run_check(self) -> tuple[int, str]:
        out = io.StringIO()
        with contextlib.chdir(self.root), contextlib.redirect_stdout(out):
            code = native_app_identity.main()
        return code, out.getvalue()

    def test_quewd_identity_passes(self) -> None:
        self.assertEqual(self.run_check(), (0, ""))

    def test_macro_identifier_fails(self) -> None:
        self.config("src-tauri/tauri.conf.json", {"identifier": "com.macro.app.prod", "plugins": DESKTOP_LINKS})
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("identifier com.macro.app.prod is not com.quewd.*", out)

    def test_e2e_config_keeps_its_own_scheme_but_needs_a_quewd_identifier(self) -> None:
        self.write(E2E, json.dumps({**E2E_CONFIG, "identifier": "com.macro.app.e2e"}))
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("identifier com.macro.app.e2e is not com.quewd.*", out)

    def test_macro_binary_fails(self) -> None:
        self.config("src-tauri/tauri.windows.conf.json", {"mainBinaryName": "Macro"})
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("mainBinaryName Macro names Macro", out)

    def test_desktop_dropping_the_old_scheme_fails(self) -> None:
        links = {"deep-link": {"desktop": {"schemes": ["quewd"]}}}
        self.config("desktop-cef/tauri.conf.json", {"identifier": "com.quewd.desktop", "plugins": links})
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("desktop deep links do not register macro://", out)

    def test_desktop_without_quewd_fails(self) -> None:
        links = {"deep-link": {"desktop": {"schemes": ["macro"]}}}
        self.config("src-tauri/tauri.conf.json", {"identifier": "com.quewd.desktop", "plugins": links})
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("desktop deep links do not register quewd://", out)

    def test_phone_without_quewd_fails(self) -> None:
        links = {"deep-link": {"mobile": [{"scheme": ["macro"]}]}}
        self.config("src-tauri/tauri.ios.conf.json", {"identifier": "com.quewd.mobile", "plugins": links})
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("mobile deep links do not register quewd://", out)

    def test_android_sign_in_without_quewd_fails(self) -> None:
        self.write(AUTH, '<data android:scheme="macro" android:host="android-auth" />\n')
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("not registered for quewd://android-auth", out)

    def test_web_building_a_macro_url_fails(self) -> None:
        self.write("apps/web/src/lib/core/auth/native-auth.ts", "export const URL = 'macro:///login';\n")
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("native-auth.ts:1: builds a macro:// URL", out)

    def test_web_asking_ios_for_the_macro_scheme_fails(self) -> None:
        self.write("apps/web/src/lib/core/auth/native-auth.ts", "f({ callbackScheme: 'macro' })\n")
        code, out = self.run_check()
        self.assertEqual(code, 1)
        self.assertIn("native-auth.ts:1: builds a macro:// URL", out)


if __name__ == "__main__":
    unittest.main()
