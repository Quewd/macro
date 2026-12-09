use super::models::{Lesson, LessonSource, LessonStatus, NewLesson, Outcome};
use super::ports::{LessonsError, LessonsRepo, Result};
use super::rank::{self, GENERAL_SCOPE, MAX_FIELD_CHARS, MAX_LOADED};
use chrono::Utc;
use serde_json::Value;
use std::sync::Arc;
use uuid::Uuid;

/// The most lessons kept per user; the least proven go first.
const MAX_PER_USER: usize = 500;

/// How long a failure waits for the fix an agent records after recovering.
const UNANSWERED_FAILURE_WINDOW: chrono::Duration = chrono::Duration::minutes(30);

/// The tools that read and write lessons. A failure of one is never a lesson.
const LESSON_TOOLS: &[&str] = &["RecordLesson", "GetLessons", "RateLesson"];

pub struct LessonsService<R> {
    repo: Arc<R>,
}

impl<R> Clone for LessonsService<R> {
    fn clone(&self) -> Self {
        Self {
            repo: self.repo.clone(),
        }
    }
}

impl<R: LessonsRepo> LessonsService<R> {
    pub fn new(repo: R) -> Self {
        Self {
            repo: Arc::new(repo),
        }
    }

    /// Record a lesson. The same mistake in the same scope merges into the
    /// row it already has instead of adding another.
    pub async fn record(&self, user: &str, new: NewLesson) -> Result<Lesson> {
        let went_wrong = rank::clip(&new.went_wrong, MAX_FIELD_CHARS);
        if went_wrong.is_empty() {
            return Err(LessonsError::Invalid(
                "Say what went wrong in a sentence.".into(),
            ));
        }

        let scope = match new.scope.trim() {
            "" => GENERAL_SCOPE.to_owned(),
            scope => rank::clip(scope, 80),
        };
        let fix = new
            .do_instead
            .as_deref()
            .map(|text| rank::clip(text, MAX_FIELD_CHARS))
            .filter(|text| !text.is_empty());
        let fingerprint = rank::fingerprint(&scope, &went_wrong);
        let now = Utc::now();

        let mut existing = self.repo.find_by_fingerprint(user, &fingerprint).await?;
        // An agent that recovers from a failure words it differently from the
        // raw error the host recorded. A fix with no match is the answer to
        // the latest failure of its scope that has none yet.
        if existing.is_none() && fix.is_some() {
            existing = self.unanswered_failure(user, &scope).await?;
        }

        let Some(mut lesson) = existing else {
            let mut lesson = Lesson {
                id: Uuid::now_v7(),
                scope,
                tried: rank::clip(&new.tried, MAX_FIELD_CHARS),
                went_wrong,
                do_instead: fix.unwrap_or_default(),
                source: new.source,
                agent: rank::clip(&new.agent, 60),
                status: LessonStatus::Active,
                promoted: false,
                confirmations: 0,
                contradictions: 0,
                occurrences: 1,
                times_loaded: 0,
                fingerprint,
                created_at: now,
                updated_at: now,
                last_loaded_at: None,
            };
            rank::settle(&mut lesson);
            self.repo.save(user, &lesson).await?;
            self.trim(user).await?;

            return Ok(lesson);
        };

        lesson.occurrences += 1;
        lesson.updated_at = now;
        // What the user said outranks what a tool said.
        if matches!(
            new.source,
            LessonSource::UserCorrection | LessonSource::UserRejection
        ) {
            lesson.source = new.source;
        }
        if lesson.tried.is_empty() {
            lesson.tried = rank::clip(&new.tried, MAX_FIELD_CHARS);
        }

        match fix {
            None => {}
            Some(fix) if lesson.do_instead.is_empty() => lesson.do_instead = fix,
            // The same fix said again is a confirmation.
            Some(fix) if fix.eq_ignore_ascii_case(&lesson.do_instead) => lesson.confirmations += 1,
            // A different fix replaces the old one, and the proof the old one
            // earned does not carry over.
            Some(fix) => {
                lesson.do_instead = fix;
                lesson.confirmations = 0;
                lesson.contradictions = 0;
            }
        }
        rank::settle(&mut lesson);
        self.repo.save(user, &lesson).await?;

        Ok(lesson)
    }

    /// The newest failure of this scope, recorded a moment ago, that no fix has
    /// answered. Any agent's: the user is the same.
    async fn unanswered_failure(&self, user: &str, scope: &str) -> Result<Option<Lesson>> {
        let scope = rank::normalize_scope(scope);
        let recent = Utc::now() - UNANSWERED_FAILURE_WINDOW;

        Ok(self
            .repo
            .list(user, false)
            .await?
            .into_iter()
            .filter(|lesson| {
                lesson.source == LessonSource::ToolFailure
                    && lesson.do_instead.is_empty()
                    && lesson.updated_at >= recent
                    && rank::normalize_scope(&lesson.scope) == scope
            })
            .max_by_key(|lesson| lesson.updated_at))
    }

    /// Say what happened when a lesson was applied.
    pub async fn rate(&self, user: &str, id: Uuid, outcome: Outcome) -> Result<Lesson> {
        let mut lesson = self
            .repo
            .get(user, id)
            .await?
            .ok_or(LessonsError::NotFound)?;
        rank::apply_outcome(&mut lesson, outcome);
        lesson.updated_at = Utc::now();
        self.repo.save(user, &lesson).await?;

        Ok(lesson)
    }

    /// The lessons a turn about `request` should read. Marks them loaded.
    pub async fn for_turn(&self, user: &str, request: &str) -> Result<Vec<Lesson>> {
        let all = self.repo.list(user, false).await?;
        let chosen = rank::select_for_turn(all, request, MAX_LOADED);
        let ids: Vec<Uuid> = chosen.iter().map(|lesson| lesson.id).collect();
        if !ids.is_empty() {
            self.repo.mark_loaded(user, &ids).await?;
        }

        Ok(chosen)
    }

    /// Every lesson, for Settings.
    pub async fn list(&self, user: &str, include_retired: bool) -> Result<Vec<Lesson>> {
        self.repo.list(user, include_retired).await
    }

    pub async fn delete(&self, user: &str, id: Uuid) -> Result<()> {
        if self.repo.delete(user, id).await? {
            Ok(())
        } else {
            Err(LessonsError::NotFound)
        }
    }

    /// A tool call failed: remember what was tried and what came back.
    /// Returns `None` for failures that teach nothing.
    pub async fn record_tool_failure(
        &self,
        user: &str,
        agent: &str,
        tool: &str,
        arguments: &Value,
        error: &str,
    ) -> Result<Option<Lesson>> {
        if LESSON_TOOLS.contains(&tool) || error.trim().is_empty() {
            return Ok(None);
        }

        let lesson = self
            .record(
                user,
                NewLesson {
                    scope: scope_for_tool(tool, arguments),
                    tried: describe_call(tool, arguments),
                    went_wrong: error.to_owned(),
                    do_instead: None,
                    source: LessonSource::ToolFailure,
                    agent: agent.to_owned(),
                },
            )
            .await?;

        Ok(Some(lesson))
    }

    /// The user rejected a reviewed call or refused an approval.
    pub async fn record_rejection(
        &self,
        user: &str,
        agent: &str,
        tool: &str,
        arguments: &Value,
    ) -> Result<Option<Lesson>> {
        if LESSON_TOOLS.contains(&tool) {
            return Ok(None);
        }

        let lesson = self
            .record(
                user,
                NewLesson {
                    scope: scope_for_tool(tool, arguments),
                    tried: describe_call(tool, arguments),
                    went_wrong: format!("The user rejected the result of {tool}."),
                    do_instead: None,
                    source: LessonSource::UserRejection,
                    agent: agent.to_owned(),
                },
            )
            .await?;

        Ok(Some(lesson))
    }

    /// Drop the least proven lessons past the per-user cap.
    async fn trim(&self, user: &str) -> Result<()> {
        let mut all = self.repo.list(user, true).await?;
        let excess = all.len().saturating_sub(MAX_PER_USER);
        if excess == 0 {
            return Ok(());
        }

        all.retain(|lesson| !lesson.promoted);
        all.sort_by_key(|lesson| (lesson.confirmations, lesson.updated_at));
        for lesson in all.into_iter().take(excess) {
            self.repo.delete(user, lesson.id).await?;
        }

        Ok(())
    }
}

/// The kind of task a tool call belongs to: the tool, or for `ExecuteCode`
/// the first SDK area its program touches (`tasks`).
pub fn scope_for_tool(tool: &str, arguments: &Value) -> String {
    if tool != "ExecuteCode" {
        return format!("tool:{tool}");
    }

    let source = arguments
        .get("source")
        .and_then(Value::as_str)
        .unwrap_or_default();
    let Some(start) = source.find("macro.") else {
        return "code".to_owned();
    };
    let area: String = source[start + "macro.".len()..]
        .chars()
        .take_while(|c| c.is_ascii_alphanumeric())
        .collect();

    if area.is_empty() { "code".to_owned() } else { area }
}

/// A short, private-safe account of a call: the tool, the argument names, and
/// each string value cut short. Message bodies never make it in whole.
pub fn describe_call(tool: &str, arguments: &Value) -> String {
    let Some(object) = arguments.as_object() else {
        return tool.to_owned();
    };

    let parts: Vec<String> = object
        .iter()
        .map(|(key, value)| match value {
            Value::String(text) => {
                let flat = text.split_whitespace().collect::<Vec<_>>().join(" ");
                format!("{key}={:?}", rank::clip(&flat, 60))
            }
            Value::Null => format!("{key}=null"),
            Value::Bool(flag) => format!("{key}={flag}"),
            Value::Number(number) => format!("{key}={number}"),
            Value::Array(items) => format!("{key}=[{} items]", items.len()),
            Value::Object(_) => format!("{key}={{…}}"),
        })
        .collect();

    rank::clip(&format!("{tool}({})", parts.join(", ")), MAX_FIELD_CHARS)
}
