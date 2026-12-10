use crate::domain::{Lesson, LessonStatus, LessonsRepo, Result};
use chrono::Utc;
use std::sync::Mutex;
use uuid::Uuid;

/// Lessons held in memory: the repo for tests and for tools that run with no
/// database.
#[derive(Default)]
pub struct MemoryLessonsRepo {
    rows: Mutex<Vec<(String, Lesson)>>,
}

#[async_trait::async_trait]
impl LessonsRepo for MemoryLessonsRepo {
    async fn list(&self, user: &str, include_retired: bool) -> Result<Vec<Lesson>> {
        let rows = self.rows.lock().expect("lessons poisoned");

        Ok(rows
            .iter()
            .filter(|(owner, lesson)| {
                owner == user && (include_retired || lesson.status == LessonStatus::Active)
            })
            .map(|(_, lesson)| lesson.clone())
            .collect())
    }

    async fn get(&self, user: &str, id: Uuid) -> Result<Option<Lesson>> {
        let rows = self.rows.lock().expect("lessons poisoned");

        Ok(rows
            .iter()
            .find(|(owner, lesson)| owner == user && lesson.id == id)
            .map(|(_, lesson)| lesson.clone()))
    }

    async fn find_by_fingerprint(&self, user: &str, fingerprint: &str) -> Result<Option<Lesson>> {
        let rows = self.rows.lock().expect("lessons poisoned");

        Ok(rows
            .iter()
            .find(|(owner, lesson)| owner == user && lesson.fingerprint == fingerprint)
            .map(|(_, lesson)| lesson.clone()))
    }

    async fn save(&self, user: &str, lesson: &Lesson) -> Result<()> {
        let mut rows = self.rows.lock().expect("lessons poisoned");
        match rows
            .iter_mut()
            .find(|(owner, saved)| owner == user && saved.id == lesson.id)
        {
            Some((_, saved)) => *saved = lesson.clone(),
            None => rows.push((user.to_owned(), lesson.clone())),
        }

        Ok(())
    }

    async fn delete(&self, user: &str, id: Uuid) -> Result<bool> {
        let mut rows = self.rows.lock().expect("lessons poisoned");
        let before = rows.len();
        rows.retain(|(owner, lesson)| !(owner == user && lesson.id == id));

        Ok(rows.len() != before)
    }

    async fn mark_loaded(&self, user: &str, ids: &[Uuid]) -> Result<()> {
        let mut rows = self.rows.lock().expect("lessons poisoned");
        let now = Utc::now();
        for (owner, lesson) in rows.iter_mut() {
            if owner == user && ids.contains(&lesson.id) {
                lesson.times_loaded += 1;
                lesson.last_loaded_at = Some(now);
            }
        }

        Ok(())
    }
}
