use std::sync::Mutex;

use chrono::{TimeZone, Utc};
use quewd_user_id::user_id::MacroUserIdStr;

use super::*;
use crate::domain::models::{SessionId, SessionSource};

/// Holds every list it is given, per user and computer.
#[derive(Default)]
struct Memory {
    rows: Mutex<Vec<(String, ComputerSession)>>,
}

#[derive(Debug, thiserror::Error)]
#[error("never")]
struct Never;

impl MirrorRepo for Memory {
    type Err = Never;

    async fn replace(
        &self,
        user_id: &MacroUserIdStr<'_>,
        computer: &ComputerName,
        sessions: &[MirroredSession],
    ) -> Result<(), Never> {
        let mut rows = self.rows.lock().map_err(|_| Never)?;
        let user = user_id.to_string();
        rows.retain(|(u, row)| !(u == &user && &row.computer == computer));
        rows.extend(sessions.iter().map(|session| {
            (
                user.clone(),
                ComputerSession {
                    computer: computer.clone(),
                    session: session.clone(),
                },
            )
        }));
        Ok(())
    }

    async fn list(
        &self,
        user_id: &MacroUserIdStr<'_>,
        limit: usize,
    ) -> Result<Vec<ComputerSession>, Never> {
        let user = user_id.to_string();
        let rows = self.rows.lock().map_err(|_| Never)?;
        let mut mine: Vec<ComputerSession> = rows
            .iter()
            .filter(|(u, _)| u == &user)
            .map(|(_, row)| row.clone())
            .collect();
        mine.sort_by(|a, b| b.session.last_activity_at.cmp(&a.session.last_activity_at));
        mine.truncate(limit);
        Ok(mine)
    }
}

fn user(id: &str) -> MacroUserIdStr<'static> {
    use quewd_user_id::cowlike::CowLike;
    MacroUserIdStr::parse_from_str(id)
        .map(CowLike::into_owned)
        .expect("user id")
}

fn computer(name: &str) -> ComputerName {
    ComputerName::try_from(name.to_owned()).expect("computer")
}

fn session(id: &str, title: &str, minute: u32) -> MirroredSession {
    MirroredSession {
        source: SessionSource::ClaudeCode,
        id: SessionId::try_from(id.to_owned()).expect("id"),
        title: title.to_owned(),
        project: "app".to_owned(),
        cwd: "/w/app".to_owned(),
        started_in: "terminal".to_owned(),
        last_activity_at: Utc.with_ymd_and_hms(2026, 12, 11, 10, minute, 0).unwrap(),
    }
}

#[tokio::test]
async fn each_computer_replaces_only_its_own_list_and_others_never_see_it() {
    let service = MirrorService::new(Memory::default());
    let eric = user("macro|eric@quewd.local");
    let someone = user("macro|someone@example.com");
    service
        .replace(&eric, computer("Mac Studio"), vec![session("a", "Old", 1)])
        .await
        .unwrap();
    service
        .replace(&eric, computer("MacBook"), vec![session("b", "Laptop", 2)])
        .await
        .unwrap();
    service
        .replace(&eric, computer("Mac Studio"), vec![session("c", "New", 3)])
        .await
        .unwrap();

    let listed: Vec<String> = service
        .list(&eric)
        .await
        .unwrap()
        .into_iter()
        .map(|row| format!("{}:{}", row.computer.as_str(), row.session.id.as_str()))
        .collect();
    assert_eq!(listed, ["Mac Studio:c", "MacBook:b"]);
    assert!(service.list(&someone).await.unwrap().is_empty());
}

#[tokio::test]
async fn long_text_is_cut_repeats_keep_the_newest_and_floods_are_refused() {
    let service = MirrorService::new(Memory::default());
    let eric = user("macro|eric@quewd.local");
    let long = "é".repeat(MAX_TITLE_LEN + 10);
    service
        .replace(
            &eric,
            computer("Mac Studio"),
            vec![session("a", "older", 1), session("a", &long, 5)],
        )
        .await
        .unwrap();
    let listed = service.list(&eric).await.unwrap();
    assert_eq!(listed.len(), 1);
    assert_eq!(listed[0].session.title.chars().count(), MAX_TITLE_LEN);

    let flood = (0..=MAX_SESSIONS).map(|i| session(&i.to_string(), "x", 1)).collect();
    assert!(matches!(
        service.replace(&eric, computer("Mac Studio"), flood).await,
        Err(MirrorError::TooMany)
    ));
}

#[test]
fn names_that_could_be_paths_or_markup_are_refused() {
    for bad in ["", " lead", "../etc", "a/b", "<script>", &"x".repeat(129)] {
        assert!(SessionId::try_from(bad.to_owned()).is_err(), "{bad}");
        assert!(ComputerName::try_from(bad.to_owned()).is_err(), "{bad}");
    }
    assert!(SessionId::try_from("76370934-d6e9-4df1-b579-be673f68449f".to_owned()).is_ok());
}
