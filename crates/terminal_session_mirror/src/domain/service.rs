//! The mirrored session list service.

use quewd_user_id::user_id::MacroUserIdStr;

use crate::domain::models::{
    ComputerName, ComputerSession, MAX_COMPUTERS, MAX_CWD_LEN, MAX_SESSIONS, MAX_STARTED_IN_LEN,
    MAX_TITLE_LEN, MirrorError, MirroredSession, STALE_AFTER_DAYS,
};
use crate::domain::ports::{Limits, MirrorRepo, Replaced, SessionMirror};

const LIMITS: Limits = Limits {
    max_computers: MAX_COMPUTERS,
    stale_after_days: STALE_AFTER_DAYS,
};

/// Keeps each user's mirrored sessions in a [MirrorRepo].
pub struct MirrorService<R> {
    repo: R,
}

impl<R> MirrorService<R> {
    /// A service over this storage.
    pub fn new(repo: R) -> Self {
        Self { repo }
    }
}

fn cut(text: String, limit: usize) -> String {
    match text.char_indices().nth(limit) {
        Some((end, _)) => text[..end].to_owned(),
        None => text,
    }
}

/// Keys in what was typed are masked before anything is cut or stored.
fn clean(text: &str, limit: usize) -> String {
    cut(secret_masking::mask(text).text.into_owned(), limit)
}

fn tidy(session: MirroredSession) -> MirroredSession {
    MirroredSession {
        title: clean(&session.title, MAX_TITLE_LEN),
        project: clean(&session.project, MAX_TITLE_LEN),
        cwd: clean(&session.cwd, MAX_CWD_LEN),
        started_in: cut(session.started_in, MAX_STARTED_IN_LEN),
        ..session
    }
}

fn internal(error: impl std::error::Error + Send + Sync + 'static) -> MirrorError {
    MirrorError::Internal(rootcause::Report::new(error).into_dynamic())
}

impl<R: MirrorRepo> SessionMirror for MirrorService<R> {
    async fn replace(
        &self,
        user_id: &MacroUserIdStr<'_>,
        computer: ComputerName,
        sessions: Vec<MirroredSession>,
    ) -> Result<(), MirrorError> {
        if sessions.len() > MAX_SESSIONS {
            return Err(MirrorError::TooMany);
        }
        let mut sessions: Vec<MirroredSession> = sessions.into_iter().map(tidy).collect();
        // A list repeating a session keeps its newest entry.
        sessions.sort_by(|a, b| b.last_activity_at.cmp(&a.last_activity_at));
        let mut seen = std::collections::HashSet::new();
        sessions.retain(|s| seen.insert((s.source, s.id.clone())));
        match self
            .repo
            .replace(user_id, &computer, &sessions, LIMITS)
            .await
            .map_err(internal)?
        {
            Replaced::Done => Ok(()),
            Replaced::TooManyComputers => Err(MirrorError::TooManyComputers),
        }
    }

    async fn list(&self, user_id: &MacroUserIdStr<'_>) -> Result<Vec<ComputerSession>, MirrorError> {
        self.repo.list(user_id, MAX_SESSIONS).await.map_err(internal)
    }
}

#[cfg(test)]
mod test;
