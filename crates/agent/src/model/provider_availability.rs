//! Which providers this deployment can actually call.
//!
//! The model picker should offer only models that will run. A key that is
//! missing, or too short to be a real one (a placeholder), serves nothing, and
//! a gateway key (OpenRouter) serves Claude, GPT and Grok on its own.

/// A real provider key is longer than this; shorter values are placeholders.
const MIN_KEY_LEN: usize = 20;

/// Whether `value` could be a working API key.
#[must_use]
pub fn looks_like_a_key(value: Option<&str>) -> bool {
    value.is_some_and(|key| {
        let key = key.trim();
        key.len() >= MIN_KEY_LEN && !key.contains(char::is_whitespace)
    })
}

/// The trimmed key when it could work, else nothing: the one test the router
/// and the picker both use, so a placeholder is neither registered nor offered.
#[must_use]
pub fn usable_key(value: Option<&str>) -> Option<&str> {
    looks_like_a_key(value)
        .then(|| value.map(str::trim))
        .flatten()
}

use super::router::{OPENROUTER_API_KEY, XAI_API_KEY};

/// Which model providers the deployment can serve.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ProviderAvailability {
    anthropic: bool,
    openai: bool,
    xai: bool,
}

impl ProviderAvailability {
    /// Availability from the raw values of `ANTHROPIC_API_KEY`,
    /// `OPENAI_API_KEY`, `XAI_API_KEY` and `OPENROUTER_API_KEY`.
    #[must_use]
    pub fn from_keys(
        anthropic: Option<&str>,
        openai: Option<&str>,
        xai: Option<&str>,
        openrouter: Option<&str>,
    ) -> Self {
        let gateway = looks_like_a_key(openrouter);
        Self {
            anthropic: gateway || looks_like_a_key(anthropic),
            openai: gateway || looks_like_a_key(openai),
            xai: gateway || looks_like_a_key(xai),
        }
    }

    /// Availability from the environment, as the router reads it.
    #[must_use]
    pub fn from_env() -> Self {
        let read = |name: &'static str| quewd_env_var::optional_read_env_var(name).ok().flatten();
        Self::from_keys(
            read("ANTHROPIC_API_KEY").as_deref(),
            read("OPENAI_API_KEY").as_deref(),
            read(XAI_API_KEY).as_deref(),
            read(OPENROUTER_API_KEY).as_deref(),
        )
    }

    /// Whether the `provider/model` id can run. Providers this type does not
    /// track (Google, Fireworks, Cerebras) are always offered: their keys are
    /// required to start the router at all.
    #[must_use]
    pub fn serves(&self, model: &str) -> bool {
        match model.split_once('/').map(|(provider, _)| provider) {
            Some("anthropic") => self.anthropic,
            Some("openai") => self.openai,
            Some("xai") => self.xai,
            _ => true,
        }
    }
}

#[cfg(test)]
mod test {
    use super::*;

    const REAL: &str = "placeholder-key-aaaaaaaaaaaa";

    #[test]
    fn a_missing_or_placeholder_key_serves_nothing() {
        let none = ProviderAvailability::from_keys(None, Some("sk-short-16-char"), None, None);
        assert!(!none.serves("anthropic/claude-sonnet-5-5"));
        assert!(
            !none.serves("openai/gpt-6-astra"),
            "16 characters is a placeholder"
        );
        assert!(!none.serves("xai/grok-4.7"));
        assert!(none.serves("google/gemini-4-hydrogen"));
        assert!(none.serves("fireworks/kimi-k3"));
        assert!(none.serves("auto"));
    }

    #[test]
    fn each_real_key_serves_its_own_provider_only() {
        let anthropic = ProviderAvailability::from_keys(Some(REAL), None, None, None);
        assert!(anthropic.serves("anthropic/claude-opus-5-5"));
        assert!(!anthropic.serves("openai/gpt-6-luna"));
        let xai = ProviderAvailability::from_keys(None, None, Some(REAL), None);
        assert!(xai.serves("xai/grok-4.7"));
        assert!(!xai.serves("anthropic/claude-opus-5-5"));
    }

    #[test]
    fn a_placeholder_is_not_a_usable_key_for_the_router_either() {
        assert_eq!(usable_key(Some("  short  ")), None);
        assert_eq!(usable_key(None), None);
        assert_eq!(
            usable_key(Some(" another-key-aaaaaaaaaaaaaa ")),
            Some("another-key-aaaaaaaaaaaaaa")
        );
    }

    #[test]
    fn a_gateway_key_serves_claude_gpt_and_grok() {
        let gateway = ProviderAvailability::from_keys(None, None, None, Some(REAL));
        for model in [
            "anthropic/claude-haiku-5-5",
            "openai/gpt-6.2-sol",
            "xai/grok-4.7",
        ] {
            assert!(gateway.serves(model), "{model}");
        }
        let blank = ProviderAvailability::from_keys(None, None, None, Some("   "));
        assert!(!blank.serves("xai/grok-4.7"));
    }
}
