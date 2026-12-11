-- iCloud Mail app-specific passwords, one version per (account, address) and
-- reconnect. Only the authentication service reads or writes this table; the
-- password is AES-256-GCM encrypted under a KMS data key and never stored plain.
-- A link binds one exact version through email_links.grant_id/grant_generation.
-- attempt_id is the connect attempt that stored the version; the email service
-- consumes that attempt when it creates the link, which leaves the column NULL.
-- A version with no attempt and no link bound to it is garbage, removed the
-- next time its owner connects the same address.
CREATE TABLE icloud_app_password_grants (
    grant_id uuid PRIMARY KEY,
    fusionauth_user_id text NOT NULL,
    email_address text NOT NULL,
    generation bigint NOT NULL,
    attempt_id uuid UNIQUE REFERENCES in_progress_user_link(id) ON DELETE SET NULL,
    password_ciphertext bytea NOT NULL,
    encrypted_data_key bytea NOT NULL,
    nonce bytea NOT NULL,
    encryption_version integer NOT NULL,
    kms_key_id text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    revoked_at timestamptz,
    CONSTRAINT icloud_app_password_grants_lowercase_email CHECK (email_address = lower(email_address)),
    CONSTRAINT icloud_app_password_grants_email_not_empty CHECK (email_address <> ''),
    CONSTRAINT icloud_app_password_grants_user_not_empty CHECK (fusionauth_user_id <> ''),
    CONSTRAINT icloud_app_password_grants_ciphertext_not_empty CHECK (octet_length(password_ciphertext) > 0),
    CONSTRAINT icloud_app_password_grants_data_key_not_empty CHECK (octet_length(encrypted_data_key) > 0)
);

CREATE UNIQUE INDEX icloud_app_password_grants_owner_generation
    ON icloud_app_password_grants (fusionauth_user_id, email_address, generation);
