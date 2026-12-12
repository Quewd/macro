-- iCloud Mail: mailboxes connected over IMAP/SMTP with an app-specific password.
-- Alone in its migration: a new enum value cannot be used in the transaction that adds it.
ALTER TYPE email_user_provider_enum ADD VALUE IF NOT EXISTS 'ICLOUD';
