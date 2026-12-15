#!/usr/bin/env python3
"""Sets the new signing values in the stack's env file. Never prints a value.

Usage (as root): rotate-env.py <cloud.env> <secrets-dir>
  - LOCAL_AWS_SIGNING_ACCESS_KEY_ID / LOCAL_AWS_SIGNING_SECRET_ACCESS_KEY from <secrets-dir>/signing-secret
  - EMAIL_SERVICE_CLOUDFRONT_SIGNER_PRIVATE_KEY replaced by <secrets-dir>/cdn-private.pem, in the file's
    existing form: one line, double-quoted, newlines written as backslash-n.
Writes a temp file next to the target and renames it over, keeping owner and mode.
"""
import os, re, sys

env_path, secrets = sys.argv[1], sys.argv[2]
secret = open(f"{secrets}/signing-secret").read().strip()
if len(secret) < 32:
    sys.exit("signing-secret too short")
pem = open(f"{secrets}/cdn-private.pem").read().strip()
if not pem.startswith("-----BEGIN RSA PRIVATE KEY-----"):
    sys.exit("cdn-private.pem must be PKCS#1 (openssl genrsa -traditional)")
quoted = '"' + pem.replace("\n", "\\n") + '"'

wanted = {
    "LOCAL_AWS_SIGNING_ACCESS_KEY_ID": "test",
    "LOCAL_AWS_SIGNING_SECRET_ACCESS_KEY": secret,
    "EMAIL_SERVICE_CLOUDFRONT_SIGNER_PRIVATE_KEY": quoted,
}
lines = open(env_path).read().split("\n")
done = set()
out = []
for line in lines:
    m = re.match(r"^([A-Z][A-Z0-9_]*)=", line)
    if m and m.group(1) in wanted:
        if m.group(1) in done:
            continue
        out.append(f"{m.group(1)}={wanted[m.group(1)]}")
        done.add(m.group(1))
    else:
        out.append(line)
while out and out[-1] == "":
    out.pop()
for k, v in wanted.items():
    if k not in done:
        out.append(f"{k}={v}")
        done.add(k)
st = os.stat(env_path)
tmp = env_path + ".new"
fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
with os.fdopen(fd, "w") as f:
    f.write("\n".join(out) + "\n")
os.chmod(tmp, st.st_mode & 0o777)
os.chown(tmp, st.st_uid, st.st_gid)
os.rename(tmp, env_path)
print("set:", ", ".join(sorted(wanted)))
