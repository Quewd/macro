"""The app and its site link Quewd's own store listings, never Macro's.

Quewd began as a fork of Macro. Macro's App Store and Google Play listings and
its demo booking page stayed in the phone app's update prompt, onboarding and
the site's download page, sending Quewd users to another company's app.
Quewd's listings are https://apps.apple.com/app/id6849313898 and
https://play.google.com/store/apps/details?id=com.quewd.mobile.
"""

import os
import re
import sys
from pathlib import Path

SCANNED = ["apps/web/src", "apps/web/tauri", "apps/web/index.html", "apps/marketing/src", "README.md"]
SKIP_DIRS = {"node_modules", "dist", "target", "wasm", ".cache"}
TEXT = re.compile(r"\.(tsx?|jsx?|mjs|json|html|md|mdx|plist|xml|kts|kt|swift|rs|toml)$")
QUEWD_STORE = [
    (re.compile(r"id6743133649"), "Macro's App Store listing; use Quewd's"),
    (re.compile(r"com\.macro\.workspace"), "Macro's Google Play listing; use Quewd's"),
    (re.compile(r"apps\.apple\.com/[^\s'\"`)]*macro-app"), "Macro's App Store listing; use Quewd's"),
    (re.compile(r"/macro-demo(?![-\w])"), "Macro's demo booking page, which Quewd does not have; remove the link"),
]

# Files that still name one, with the reason. Fail on a stale entry too, so
# the list only shrinks.
ALLOWED: dict[str, str] = {
    # The site is not served; its booking dialog and every "Book a demo" button
    # are built on this one address and go together.
    "apps/marketing/src/features/marketing/core/navigation.ts": "demo booking dialog",
}


def files(root: Path) -> list[Path]:
    if root.is_file():
        return [root]
    found = []
    for directory, dirs, names in os.walk(root):
        dirs[:] = [d for d in dirs if d not in SKIP_DIRS]
        found += [Path(directory) / name for name in names if TEXT.search(name)]
    return found


def main() -> int:
    failed = False
    offenders = set()
    for scanned in SCANNED:
        root = Path(scanned)
        if not root.exists():
            continue
        for path in sorted(files(root)):
            text = path.read_text(encoding="utf-8", errors="ignore")
            for pattern, what in QUEWD_STORE:
                if pattern.search(text):
                    offenders.add(path.as_posix())
                    if path.as_posix() not in ALLOWED:
                        print(f"{path.as_posix()}: links {what}")
                        failed = True
    for stale in sorted(set(ALLOWED) - offenders):
        print(f"checks/checks/python/no_quewd_store_links.py: {stale} no longer links Macro; remove it from ALLOWED")
        failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
