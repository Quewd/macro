"""The native apps are Quewd's, and sign-in still returns to every installed one.

Quewd began as a fork of Macro, whose apps were `com.macro.app.prod`, opened
`macro://` links and installed `Macro.exe`. The apps are now `com.quewd.*` and
open `quewd://`. The browser hands a session back to the app through that
scheme, so a shell that does not register the scheme the web emits cannot sign
in. This check holds the three sides together:

- every Tauri config names a `com.quewd.` identifier and no `Macro` binary;
- every config that registers deep-link schemes registers `quewd`, and the
  desktop ones also keep `macro`, which installed apps and old links use;
- the Android sign-in callback is registered for both schemes;
- web source builds no `macro://` URL and passes no `macro` callback scheme.
"""

import json
import os
import re
import sys
from pathlib import Path

TAURI = Path("apps/web/tauri")
CONFIGS = [
    TAURI / "src-tauri/tauri.conf.json",
    TAURI / "src-tauri/tauri.macos.conf.json",
    TAURI / "src-tauri/tauri.windows.conf.json",
    TAURI / "src-tauri/tauri.ios.conf.json",
    TAURI / "src-tauri/tauri.android.conf.json",
    TAURI / "desktop-cef/tauri.conf.json",
]
# Test-only app configs: a Quewd identity, but their own private link scheme.
IDENTITY_ONLY_CONFIGS = [Path("apps/web/tests/native/tauri.e2e.conf.json")]
ANDROID_AUTH_MANIFEST = TAURI / "android_auth_plugin/android/src/main/AndroidManifest.xml"
WEB_SOURCE = Path("apps/web/src")
SKIP_DIRS = {"node_modules", "dist", "target", "generated"}
WEB_FILE = re.compile(r"\.(tsx?|jsx?|mjs)$")
TEST_FILE = re.compile(r"(\.test\.|\.spec\.|/tests?/)")
# A URL the web builds for the app, or the scheme it asks iOS to wait for.
MACRO_URL = re.compile(r"""[`'"]macro://|callbackScheme:\s*['"]macro['"]""")


def schemes(config: dict) -> tuple[list[str] | None, list[str] | None]:
    """The desktop and mobile deep-link schemes a config registers (None when it sets none)."""
    deep_link = config.get("plugins", {}).get("deep-link")
    if not deep_link:
        return None, None
    desktop = deep_link.get("desktop", {}).get("schemes") if "desktop" in deep_link else None
    mobile = None
    if "mobile" in deep_link:
        mobile = [s for entry in deep_link["mobile"] for s in entry.get("scheme", [])]
    return desktop, mobile


def check_configs() -> list[str]:
    problems = []
    for path in CONFIGS + IDENTITY_ONLY_CONFIGS:
        if not path.exists():
            problems.append(f"{path}: missing")
            continue
        config = json.loads(path.read_text(encoding="utf-8"))
        identifier = config.get("identifier")
        if identifier is not None and not identifier.startswith("com.quewd."):
            problems.append(f"{path}: identifier {identifier} is not com.quewd.*")
        binary = config.get("mainBinaryName")
        if binary is not None and "macro" in binary.lower():
            problems.append(f"{path}: mainBinaryName {binary} names Macro")
        if "macro" in str(config.get("productName", "")).lower():
            problems.append(f"{path}: productName names Macro")
        if path in IDENTITY_ONLY_CONFIGS:
            continue
        desktop, mobile = schemes(config)
        if desktop is not None:
            for needed in ("quewd", "macro"):
                if needed not in desktop:
                    problems.append(f"{path}: desktop deep links do not register {needed}://")
        if mobile is not None and "quewd" not in mobile:
            problems.append(f"{path}: mobile deep links do not register quewd://")
    return problems


def check_android_auth() -> list[str]:
    if not ANDROID_AUTH_MANIFEST.exists():
        return [f"{ANDROID_AUTH_MANIFEST}: missing"]
    text = ANDROID_AUTH_MANIFEST.read_text(encoding="utf-8")
    return [
        f"{ANDROID_AUTH_MANIFEST}: the sign-in callback is not registered for {scheme}://android-auth"
        for scheme in ("quewd", "macro")
        if not re.search(rf'android:scheme="{scheme}"\s+android:host="android-auth"', text)
    ]


def check_web() -> list[str]:
    problems = []
    for directory, dirs, names in os.walk(WEB_SOURCE):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        for name in names:
            path = Path(directory) / name
            if not WEB_FILE.search(name) or TEST_FILE.search(path.as_posix()):
                continue
            for number, line in enumerate(path.read_text(encoding="utf-8", errors="ignore").splitlines(), 1):
                if MACRO_URL.search(line):
                    problems.append(f"{path.as_posix()}:{number}: builds a macro:// URL; use quewd://")
    return problems


def main() -> int:
    problems = check_configs() + check_android_auth() + check_web()
    for problem in problems:
        print(problem)
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
