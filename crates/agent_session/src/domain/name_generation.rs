//! Optional naming is independently admitted, never a prerequisite for runtime execution.

use std::{fmt::Formatter, sync::Arc};

use ai_billing::{AiAdmissionService, AiFeature};
use ai_usage::UsageContext;
use jev::domain::{JevError, YesNoClassifier, YesNoQuestion};
use mention_utils::parse::{
    ParsedAgentSessionMention, ParsedBookingLinkMention, ParsedContactMention, ParsedDateMention,
    ParsedDocumentMention, ParsedGroupMention, ParsedLink, ParsedPullRequestMention,
    ParsedUserMention, ParsedXmlText, PlainTextFormatter, XmlFormatter,
};

use super::{model::AgentSession, ports::AgentSessionNameGenerator, retitle::ConversationDigest};

#[cfg(test)]
mod test;

/// Probability of yes at or above which a session is retitled. High on
/// purpose: a name that changes under a reader is worse than one that is a
/// little vague, so only a name that has clearly stopped fitting is replaced.
const RETITLE_THRESHOLD: f32 = 0.8;
const TITLE_NO_LONGER_FITS: &str = "The input is an AI agent session's current title and its \
conversation so far. Would someone scanning a list of sessions fail to recognize this \
conversation from its title, because the title is generic (like \"Investigate Issue\" or \
\"Review Comment\") or names a different topic than the conversation is now about? Answer no \
when the title already names the conversation's specific subject.";

/// Admits Quewd-funded naming; on refusal the title comes free from the first message.
#[derive(Clone)]
pub struct AdmittedAgentSessionNameGenerator<N> {
    generator: N,
    admission: Arc<dyn AiAdmissionService>,
}

impl<N> AdmittedAgentSessionNameGenerator<N> {
    /// Wrap a name generator with the host's configured admission service.
    pub fn new(generator: N, admission: Arc<dyn AiAdmissionService>) -> Self {
        Self {
            generator,
            admission,
        }
    }

    /// Whether the session's owner may spend on naming. Naming must not
    /// invent a billing identity for a non-user owner, and a background
    /// session (such as a routine draft) is never listed, so its name
    /// is never read: it isn't named at all.
    async fn admitted(&self, session: &AgentSession) -> bool {
        if session.is_background() {
            return false;
        }
        let Ok(owner) = session.owner_user() else {
            return false;
        };
        self.admission
            .admit(owner, AiFeature::ChatRename)
            .await
            .inspect_err(|error| {
                tracing::debug!(code = error.code(), "skipping optional session naming");
            })
            .is_ok()
    }
}

impl<N: AgentSessionNameGenerator> AgentSessionNameGenerator
    for AdmittedAgentSessionNameGenerator<N>
{
    async fn generate_name(
        &self,
        session: &AgentSession,
        initial_prompt: &str,
    ) -> Result<Option<String>, rootcause::Report> {
        if session.is_background() {
            return Ok(None);
        }
        // Not admitted to spend on a model title: still a real title, free.
        if !self.admitted(session).await {
            return Ok(title_from_prompt(initial_prompt));
        }
        self.generator.generate_name(session, initial_prompt).await
    }

    async fn retitle(
        &self,
        session: &AgentSession,
        current: &str,
        conversation: &ConversationDigest,
    ) -> Result<Option<String>, rootcause::Report> {
        if !self.admitted(session).await {
            return Ok(None);
        }
        self.generator.retitle(session, current, conversation).await
    }
}

/// Retitles only when a fast yes/no classifier judges the current name no
/// longer fits, so the wrapped generator's model runs rarely. Without a
/// classifier every name is kept.
pub struct ClassifiedRetitle<N, C> {
    generator: N,
    classifier: Option<Arc<C>>,
}

impl<N, C> ClassifiedRetitle<N, C> {
    /// Gate `generator`'s retitling on `classifier`.
    pub fn new(generator: N, classifier: Option<C>) -> Self {
        Self {
            generator,
            classifier: classifier.map(Arc::new),
        }
    }
}

impl<N: Clone, C> Clone for ClassifiedRetitle<N, C> {
    fn clone(&self) -> Self {
        Self {
            generator: self.generator.clone(),
            classifier: self.classifier.clone(),
        }
    }
}

impl<N: AgentSessionNameGenerator, C: YesNoClassifier> AgentSessionNameGenerator
    for ClassifiedRetitle<N, C>
{
    async fn generate_name(
        &self,
        session: &AgentSession,
        initial_prompt: &str,
    ) -> Result<Option<String>, rootcause::Report> {
        self.generator.generate_name(session, initial_prompt).await
    }

    #[tracing::instrument(
        name = "agent.session.retitle.decide",
        skip_all,
        err,
        fields(
            agent.session.id = %session.id,
            agent.retitle.messages = conversation.messages.len(),
            agent.retitle.probability = tracing::field::Empty,
        )
    )]
    async fn retitle(
        &self,
        session: &AgentSession,
        current: &str,
        conversation: &ConversationDigest,
    ) -> Result<Option<String>, rootcause::Report> {
        let Some(classifier) = &self.classifier else {
            return Ok(None);
        };
        // Usage is billed to a person; anything else keeps its name.
        let Ok(owner) = session.owner_user() else {
            return Ok(None);
        };
        let input = serde_json::json!({
            "current_title": current,
            "conversation": conversation,
        });
        let question = YesNoQuestion::try_from(TITLE_NO_LONGER_FITS)
            .expect("the retitle question is nonblank and under the length limit");
        let usage = UsageContext::new(AiFeature::ChatRename, owner.clone())
            .with_entity(Some(session.id.as_uuid()))
            .with_agent_session(Some(session.id.as_uuid()));
        let probability = classifier
            .classify(usage, &input, &[question])
            .await
            .map_err(|error| rootcause::report!(error))?
            .first()
            .ok_or_else(|| rootcause::report!(JevError::InvalidResponse))?
            .get();
        tracing::Span::current().record("agent.retitle.probability", probability);
        if probability < RETITLE_THRESHOLD {
            return Ok(None);
        }
        self.generator.retitle(session, current, conversation).await
    }
}

/// Most words a title read off the first message keeps.
const FREE_TITLE_WORDS: usize = 6;

/// A title from the first line of a chat's first message, the way a chat
/// app names a conversation before it has a better one: tags and code marks
/// dropped, a leading "please" dropped, the first six words, first letter
/// capitalised, no trailing punctuation. Used when no model names the chat
/// (not admitted, or the model is out of reach). `None` when nothing is left
/// or it would just repeat the default name.
pub fn title_from_prompt(prompt: &str) -> Option<String> {
    // Mentions become their names first, so a message that opens with one
    // reads "@Claude ..." rather than the mention's JSON.
    let prompt = TitleTextFormatter::format_xml_text(ParsedXmlText::parse_lenient(prompt)).0;
    let mut plain = String::with_capacity(prompt.len());
    let mut in_tag = false;
    let mut chars = prompt.chars().peekable();
    while let Some(ch) = chars.next() {
        match ch {
            // A tag opens only as `<name`, `</` or `<!`; a bare `<` is text.
            '<' if !in_tag
                && chars.peek().is_some_and(|next| {
                    next.is_ascii_alphabetic() || matches!(next, '/' | '!')
                }) =>
            {
                in_tag = true;
            }
            '>' if in_tag => in_tag = false,
            '`' | '*' | '#' if !in_tag => {}
            _ if !in_tag => plain.push(ch),
            _ => {}
        }
    }
    let line = plain.lines().map(str::trim).find(|line| !line.is_empty())?;
    let mut words: Vec<&str> = line.split_whitespace().collect();
    if words
        .first()
        .is_some_and(|word| word.trim_end_matches(',').eq_ignore_ascii_case("please"))
    {
        words.remove(0);
    }
    words.truncate(FREE_TITLE_WORDS);
    let joined = words.join(" ");
    let trimmed = joined.trim_end_matches(|ch: char| !ch.is_alphanumeric());
    let mut rest = trimmed.chars();
    let first = rest.next()?;
    let title: String = first
        .to_uppercase()
        .chain(rest)
        .take(super::model::MAX_AGENT_SESSION_NAME_CHARS)
        .collect();
    let title = title.trim().to_owned();
    (!title.is_empty() && !title.eq_ignore_ascii_case(super::model::DEFAULT_AGENT_SESSION_NAME))
        .then_some(title)
}

/// Writes message markup as readable text for a title: a person or bot
/// mention as `@Name`, everything else as its plain text.
struct TitleTextFormatter;

impl XmlFormatter for TitleTextFormatter {
    fn format_plain_text(s: &str, f: &mut Formatter<'_>) -> std::fmt::Result {
        PlainTextFormatter::format_plain_text(s, f)
    }

    fn format_link(link: &ParsedLink<'_>, f: &mut Formatter<'_>) -> std::fmt::Result {
        PlainTextFormatter::format_link(link, f)
    }

    fn format_doc(doc: &ParsedDocumentMention<'_>, f: &mut Formatter<'_>) -> std::fmt::Result {
        PlainTextFormatter::format_doc(doc, f)
    }

    fn format_user(user: &ParsedUserMention<'_>, f: &mut Formatter<'_>) -> std::fmt::Result {
        let name = [user.display_name.as_deref(), user.email.as_deref()]
            .into_iter()
            .flatten()
            .map(str::trim)
            .find(|name| !name.is_empty())
            .map(|name| name.split('@').next().unwrap_or(name));
        match name {
            Some(name) => write!(f, "@{name}"),
            None => {
                write!(f, "@")?;
                PlainTextFormatter::format_user(user, f)
            }
        }
    }

    fn format_contact(
        contact: &ParsedContactMention<'_>,
        f: &mut Formatter<'_>,
    ) -> std::fmt::Result {
        PlainTextFormatter::format_contact(contact, f)
    }

    fn format_date(date: &ParsedDateMention<'_>, f: &mut Formatter<'_>) -> std::fmt::Result {
        PlainTextFormatter::format_date(date, f)
    }

    fn format_group(group: &ParsedGroupMention<'_>, f: &mut Formatter<'_>) -> std::fmt::Result {
        PlainTextFormatter::format_group(group, f)
    }

    fn format_agent_session(
        session: &ParsedAgentSessionMention<'_>,
        f: &mut Formatter<'_>,
    ) -> std::fmt::Result {
        PlainTextFormatter::format_agent_session(session, f)
    }

    fn format_pull_request(
        pr: &ParsedPullRequestMention<'_>,
        f: &mut Formatter<'_>,
    ) -> std::fmt::Result {
        PlainTextFormatter::format_pull_request(pr, f)
    }

    fn format_booking_link(
        link: &ParsedBookingLinkMention<'_>,
        f: &mut Formatter<'_>,
    ) -> std::fmt::Result {
        PlainTextFormatter::format_booking_link(link, f)
    }
}
