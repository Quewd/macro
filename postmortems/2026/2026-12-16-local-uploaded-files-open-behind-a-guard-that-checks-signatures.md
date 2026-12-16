---
pr: 0
title: "fix(files): sign document links when files live in LocalStack"
date: 2026-12-16
area: "files"
crates:
  - "document_storage_service"
  - "documents"
  - "email_service"
  - "quewd_aws_config"
  - "xtask_local"
  - "file-link-verifier"
  - "web"
paths:
  - "services/document_storage_service/src/service/cloudfront.rs"
  - "crates/documents/src/domain/service.rs"
  - "crates/documents/src/inbound/toolset/read_content.rs"
  - "crates/documents/src/outbound/s3_upload_url.rs"
  - "services/email_service/src/outbound/attachment_access.rs"
  - "crates/quewd_aws_config/src/lib.rs"
  - "tooling/xtask/crates/xtask_local/src/local/identity.rs"
  - "infra/file-link-verifier/deploy/rotate-env.py"
  - "apps/web/src/features/block-video/primitives/create-renewing-source.ts"
severity: user-facing
source: written
---

# fix(files): sign document links when files live in LocalStack

Not opened as a pull request; merged on the self-hosted release branch.

## Symptom

Every uploaded file answered 403 when opened or downloaded, and videos stayed
at 0:00. Uploads worked. A link with a made-up signature did open a file.
Duplicating a file reported success, and the duplicate answered 404.

## Root cause

Two halves written apart. With `LOCAL_AWS_URL` set, the document service handed
out the plain storage address, on the assumption that LocalStack is a
developer's machine. The self-hosted stack also keeps its files in LocalStack,
behind an edge that refuses unsigned links. The edge in turn only looked for a
signature parameter and never checked it. The same assumption made
duplicating a file skip the copy in storage.

## Fix

Document links are always signed, and a key that cannot sign is an error
instead of an open address. The edge asks `infra/file-link-verifier` whether a
signature is genuine, unexpired and made for that file and method. Server-side
fetches drop the signature, which LocalStack refuses. Links now end, so the
video player asks for a new one when its link dies on an open page. Copies run
for real; only a source that was never stored is let through. Snapshot uploads,
skipped for the same reason, run too. Deletes are still skipped with LocalStack
on purpose: removing stored files for good is a decision of its own.

## How it was found

Uploading, opening and playing files on the deployed stack. Unit tests covered
the cloud path only, and a local stack has no edge guard in front.

## Prevention

- `a_document_link_is_signed_and_expires_when_files_live_in_local_storage` and
  its `cloudfront` twin: local storage must not change whether a link is signed.
- `s3_upload_url`'s tests run themselves with `LOCAL_AWS_URL` set, so a storage
  call skipped for LocalStack fails them.
- `every_file_link_signer_gets_the_same_private_key`, and `rotate-env.py`
  setting all signers at once: a service left on a placeholder key cannot ship.
- The player's browser tests let a link die in both ways a browser reports it:
  an error, or only running out of video.

## Prior art

- `2026-10-27-pr8887`: presigning local files for the machine's own name; same
  local branch of the link code.
- `2026-07-15-pr4871`: recordings moved to CDN links with a local fallback.
- `2026-01-17-pr1058`: uploaded files must not run script in the app's origin;
  the edge now sandboxes stored files as well.
