"""No file carries a FusionAuth API key that has been retired.

The FusionAuth admin key the repo shipped as its local default was also the key
on Quewd's live server until it was rotated on 2026-12-20. That key is dead
(FusionAuth answers 401), but any copy left in the tree invites someone to put
it back: a kickstart run against an empty database registers whatever key the
kickstart file names. Retired keys are listed here only as SHA-256 hashes, so
this check never republishes them.
"""

import hashlib
import re
import subprocess
import sys

# SHA-256 of each retired key. Add a hash, never a key.
RETIRED_KEY_HASHES = {
    # Local/live FusionAuth admin key, rotated 2026-12-20.
    "6d5e1c7fef285f5d76e7bcc5e2ee306de661a9b2f74651cb7c4d85f602e34638",
}

# FusionAuth API keys are UUIDs or opaque tokens; hash every candidate token.
TOKEN = re.compile(r"[A-Za-z0-9_-]{20,128}")
SKIP_SUFFIXES = (".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".pdf", ".woff", ".woff2", ".ttf", ".mp4", ".zip", ".wasm")
SKIP_FILES = {"bun.lock", "Cargo.lock"}


def tracked_files() -> list[str]:
    out = subprocess.run(["git", "ls-files", "-z"], capture_output=True, check=True).stdout
    return [p for p in out.decode().split("\0") if p]


def is_retired(token: str) -> bool:
    # `${VAR:-key}` glues a dash on; try the token with its edges trimmed too.
    return any(
        hashlib.sha256(candidate.encode()).hexdigest() in RETIRED_KEY_HASHES
        for candidate in {token, token.strip("-_")}
    )


def main() -> int:
    failed = False
    for path in tracked_files():
        if path.endswith(SKIP_SUFFIXES) or path.rsplit("/", 1)[-1] in SKIP_FILES:
            continue
        try:
            with open(path, encoding="utf-8", errors="ignore") as handle:
                lines = handle.readlines()
        except (FileNotFoundError, IsADirectoryError):
            continue
        for number, line in enumerate(lines, 1):
            if any(is_retired(token) for token in TOKEN.findall(line)):
                print(f"{path}:{number}: carries a retired FusionAuth API key; remove it")
                failed = True
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
