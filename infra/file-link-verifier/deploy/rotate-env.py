#!/usr/bin/env python3
"""Puts the file-link signing values in the stack's env file. Never prints a value.

Usage (as root): rotate-env.py <cloud.env> <secrets-dir> [--check]
  signing-secret   -> LOCAL_AWS_SIGNING_SECRET_ACCESS_KEY (with LOCAL_AWS_SIGNING_ACCESS_KEY_ID=test)
  cdn-private.pem  -> the private key of every service that signs CDN links: one line, double-quoted,
                      newlines written as backslash-n, the form the file already uses.

Only those lines change; the file is read when the script runs, so values others set there stay. It prints
the names it changed and refuses to write if any other line would differ. --check writes nothing and exits 1
unless the file already holds these values.

ENVIRONMENT must be `local`, as it is on the self-hosted stack: there the document service reads the value
of ..._PRIVATE_KEY_SECRET_NAME as the key itself. Anywhere else that name points at a secret store.
"""
import os
import re
import sys

NAME = re.compile(r"^([A-Za-z_][A-Za-z0-9_]*)=")
CDN_KEY_NAMES = (
    "DOCUMENT_STORAGE_SERVICE_CLOUDFRONT_SIGNER_PRIVATE_KEY",
    "DOCUMENT_STORAGE_SERVICE_CLOUDFRONT_SIGNER_PRIVATE_KEY_SECRET_NAME",
    "EMAIL_SERVICE_CLOUDFRONT_SIGNER_PRIVATE_KEY",
)


def name_of(line):
    match = NAME.match(line)
    return match.group(1) if match else None


def wanted_values(secrets):
    with open(f"{secrets}/signing-secret") as f:
        secret = f.read().strip()
    if not re.fullmatch(r"[0-9A-Za-z]{32,}", secret):
        sys.exit("signing-secret must be at least 32 letters and digits")
    with open(f"{secrets}/cdn-private.pem") as f:
        pem = f.read().strip()
    if not pem.startswith("-----BEGIN RSA PRIVATE " + "KEY-----"):
        sys.exit("cdn-private.pem must be PKCS#1 (openssl genrsa -traditional)")
    quoted = '"' + pem.replace("\n", "\\n") + '"'
    return {
        "LOCAL_AWS_SIGNING_ACCESS_KEY_ID": "test",
        "LOCAL_AWS_SIGNING_SECRET_ACCESS_KEY": secret,
        **{name: quoted for name in CDN_KEY_NAMES},
    }


def rewrite(lines, wanted):
    out, done = [], set()
    for line in lines:
        name = name_of(line)
        if name not in wanted:
            out.append(line)
        elif name not in done:
            out.append(f"{name}={wanted[name]}")
            done.add(name)
    out.extend(f"{name}={value}" for name, value in wanted.items() if name not in done)
    return out


def main():
    check = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    if len(args) != 2:
        sys.exit(__doc__)
    env_path, secrets = args
    with open(env_path) as f:
        before = f.read().splitlines()
    environments = {line.split("=", 1)[1].strip("\"' ") for line in before if name_of(line) == "ENVIRONMENT"}
    if environments != {"local"}:
        sys.exit("refused: ENVIRONMENT in this file is not exactly `local`")

    wanted = wanted_values(secrets)
    after = rewrite(before, wanted)

    def named(lines, name):
        return [line for line in lines if name_of(line) == name]

    def others(lines):
        return [line for line in lines if name_of(line) not in wanted]

    if others(before) != others(after):
        sys.exit("refused: another line would change")
    changed = [name for name in wanted if named(before, name) != named(after, name)]
    if check:
        print("not set: " + ", ".join(changed) if changed else "ENV OK")
        sys.exit(1 if changed else 0)

    stat = os.stat(env_path)
    tmp = env_path + ".new"
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w") as f:
        f.write("\n".join(after) + "\n")
    os.chown(tmp, stat.st_uid, stat.st_gid)
    os.chmod(tmp, stat.st_mode & 0o777)
    os.rename(tmp, env_path)
    print("changed: " + (", ".join(changed) or "nothing"))
    print(f"other lines, all unchanged: {len(others(after))}")


if __name__ == "__main__":
    main()
