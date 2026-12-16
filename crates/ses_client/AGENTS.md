# ses_client

Outbound email for `authentication_service`: SMTP when `SMTP_HOST` is set (the
local mail catcher, or a relay on the deployment's private network), else SES.
`notification_service` sends through the same `SmtpRelay`. A new kind of email
builds its HTML and calls `Ses::send_email`; don't add a transport branch per
email kind.

- `#[cfg(test)] pub use MockSesClient as Ses`: callers inside this crate get the
  mock under `cargo test`; test the real one as `SesClient` over
  `testing::TestRelay`.
- SMTP is plaintext without a login (`builder_dangerous`): point it only at
  this machine or a private network, never across the internet.
- All mail leaves from `MAIL_FROM_ADDRESS`; callers don't choose a sender and
  nothing is sent without it. The services that show mail to programs read it
  too (`models_email::sign_in_email`), to hide sign-in codes.
