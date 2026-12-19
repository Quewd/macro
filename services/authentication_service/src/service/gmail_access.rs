//! Who may connect a Google account, from `GMAIL_CONNECTIONS_ALLOWED`.

#[cfg(test)]
mod test;

use std::{collections::HashSet, fmt};

use quewd_user_id::{email::Email, user_id::MacroUserIdStr};

/// The setting's value that opens Google connections to every account.
const EVERYONE: &str = "everyone";

/// Who may start a Google connection, new or a reconnect: Google's screen
/// lets a reconnect pick another account, so both need the same permission.
#[derive(Clone, Eq, PartialEq)]
pub enum GmailAccess {
    /// Nobody. What a missing or blank setting means.
    Closed,
    /// Only the accounts with these lowercased email addresses.
    Only(HashSet<String>),
    /// Every account.
    Everyone,
}

/// The setting could not be read. Never quotes it: it holds addresses.
#[derive(Clone, Debug, Eq, PartialEq, thiserror::Error)]
pub enum GmailAccessConfigError {
    /// Neither `everyone` nor a JSON array of strings.
    #[error("must be `everyone` or a JSON array of email addresses")]
    Malformed,
    /// An entry is not an email address.
    #[error("entry at index {index} must be an email address")]
    InvalidEmail {
        /// The zero-based index of the entry.
        index: usize,
    },
}

impl GmailAccess {
    /// Reads the setting's value.
    pub fn parse(setting: Option<&str>) -> Result<Self, GmailAccessConfigError> {
        let setting = setting.map(str::trim).unwrap_or_default();
        if setting.is_empty() {
            return Ok(Self::Closed);
        }
        if setting == EVERYONE {
            return Ok(Self::Everyone);
        }
        let entries: Vec<String> =
            serde_json::from_str(setting).map_err(|_| GmailAccessConfigError::Malformed)?;
        entries
            .iter()
            .enumerate()
            .map(|(index, entry)| {
                let email = entry.trim().to_lowercase();
                match Email::parse_from_str(&email) {
                    Ok(_) => Ok(email),
                    Err(_) => Err(GmailAccessConfigError::InvalidEmail { index }),
                }
            })
            .collect::<Result<_, _>>()
            .map(Self::Only)
    }

    /// Whether this account may start a Google connection.
    pub fn allows(&self, user: &MacroUserIdStr<'_>) -> bool {
        match self {
            Self::Closed => false,
            Self::Only(emails) => emails.contains(&user.email_str().to_lowercase()),
            Self::Everyone => true,
        }
    }
}

impl fmt::Debug for GmailAccess {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Closed => formatter.write_str("Closed"),
            Self::Only(emails) => write!(formatter, "Only({} addresses)", emails.len()),
            Self::Everyone => formatter.write_str("Everyone"),
        }
    }
}
