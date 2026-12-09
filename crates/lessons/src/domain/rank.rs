//! The whole learning policy: what makes two mistakes the same, when a lesson
//! is promoted or retired, and which lessons a turn loads. No I/O.

use super::models::{Lesson, LessonStatus, Outcome};
use std::collections::BTreeSet;

/// Confirmations (with none against) that promote a lesson to every turn.
pub const PROMOTE_AFTER: i32 = 3;
/// Contradictions (outnumbering confirmations) that retire a lesson.
pub const RETIRE_AFTER: i32 = 2;
/// The most lessons one turn loads.
pub const MAX_LOADED: usize = 8;
/// Longest stored field, in characters.
pub const MAX_FIELD_CHARS: usize = 600;

/// The lesson scope for guidance that applies to every task.
pub const GENERAL_SCOPE: &str = "general";

const STOP_WORDS: &[&str] = &[
    "the", "and", "for", "with", "that", "this", "from", "was", "are", "not", "you", "use", "your",
    "has", "have", "had", "but", "all", "can", "its", "into", "when", "then", "than", "tool",
    "code", "error", "failed", "call", "tried",
];

/// Trim to the stored length, on a character boundary.
pub fn clip(text: &str, max_chars: usize) -> String {
    let text = text.trim();
    if text.chars().count() <= max_chars {
        return text.to_owned();
    }

    let mut clipped: String = text.chars().take(max_chars.saturating_sub(1)).collect();
    clipped.push('…');
    clipped
}

/// Words of a text, lowercased, with CamelCase split and a trailing plural
/// `s` dropped, so `CreateDocument` and "create documents" meet.
pub fn tokens(text: &str) -> BTreeSet<String> {
    let mut found = BTreeSet::new();
    let mut word = String::new();
    let mut previous_lower = false;

    let finish = |word: &mut String, found: &mut BTreeSet<String>| {
        let mut token = word.to_lowercase();
        word.clear();
        if token.len() > 3 && token.ends_with('s') && !token.ends_with("ss") {
            token.pop();
        }
        if token.len() >= 3 && !STOP_WORDS.contains(&token.as_str()) {
            found.insert(token);
        }
    };

    for character in text.chars() {
        if !character.is_alphanumeric() {
            finish(&mut word, &mut found);
            previous_lower = false;
            continue;
        }
        if character.is_uppercase() && previous_lower {
            finish(&mut word, &mut found);
        }
        previous_lower = character.is_lowercase();
        word.push(character);
    }
    finish(&mut word, &mut found);

    found
}

/// A scope compared loosely: case, a `code:` prefix and a plural `s` do not
/// make two scopes different (`code:tasks`, `Tasks` and `task` are one).
pub fn normalize_scope(scope: &str) -> String {
    let scope = scope.trim().to_lowercase();
    let scope = scope.strip_prefix("code:").unwrap_or(&scope);
    let scope = if scope.len() > 4 && scope.ends_with('s') && !scope.ends_with("ss") {
        &scope[..scope.len() - 1]
    } else {
        scope
    };

    scope.to_owned()
}

/// A stable key for "the same mistake": the scope and the error with every
/// number, id and hash blanked out. FNV-1a, so it never changes between builds.
pub fn fingerprint(scope: &str, went_wrong: &str) -> String {
    let scope = normalize_scope(scope);
    let mut normalized = String::new();
    for word in went_wrong.to_lowercase().split(|c: char| !c.is_alphanumeric()) {
        if word.is_empty() {
            continue;
        }
        if !normalized.is_empty() {
            normalized.push(' ');
        }
        if word.chars().any(|c| c.is_ascii_digit()) {
            normalized.push('#');
        } else {
            normalized.push_str(word);
        }
        if normalized.len() > 240 {
            break;
        }
    }

    let mut hash: u64 = 0xcbf29ce484222325;
    for byte in scope.bytes().chain([0]).chain(normalized.bytes()) {
        hash ^= u64::from(byte);
        hash = hash.wrapping_mul(0x100000001b3);
    }

    format!("{hash:016x}")
}

/// Recompute status and promotion from the counts. The one place the
/// promote and retire thresholds are applied.
pub fn settle(lesson: &mut Lesson) {
    let contradicted =
        lesson.contradictions >= RETIRE_AFTER && lesson.contradictions > lesson.confirmations;

    lesson.status = if contradicted {
        LessonStatus::Retired
    } else {
        LessonStatus::Active
    };
    lesson.promoted = !contradicted
        && lesson.confirmations >= PROMOTE_AFTER
        && lesson.contradictions == 0
        && !lesson.do_instead.is_empty();
}

/// Count what happened when a lesson was applied.
pub fn apply_outcome(lesson: &mut Lesson, outcome: Outcome) {
    match outcome {
        Outcome::Helped => lesson.confirmations += 1,
        Outcome::Contradicted => lesson.contradictions += 1,
    }
    settle(lesson);
}

fn lesson_tokens(lesson: &Lesson) -> BTreeSet<String> {
    tokens(&format!(
        "{} {} {} {}",
        lesson.scope, lesson.tried, lesson.went_wrong, lesson.do_instead
    ))
}

/// The lessons a turn should read: active ones whose words overlap the
/// request, the general ones, and every promoted one; best first, at most
/// `limit`. A lesson with no fix yet needs a stronger overlap, since it only
/// warns.
pub fn select_for_turn(lessons: Vec<Lesson>, request: &str, limit: usize) -> Vec<Lesson> {
    let wanted = tokens(request);

    let mut scored: Vec<(i64, Lesson)> = lessons
        .into_iter()
        .filter(|lesson| lesson.status == LessonStatus::Active)
        .filter_map(|lesson| {
            let overlap = lesson_tokens(&lesson).intersection(&wanted).count() as i64;
            let needed = if lesson.do_instead.is_empty() { 2 } else { 1 };
            let relevant =
                lesson.promoted || lesson.scope == GENERAL_SCOPE || overlap >= needed;
            if !relevant {
                return None;
            }

            let score = i64::from(lesson.promoted) * 100
                + overlap * 10
                + i64::from(lesson.confirmations) * 3
                - i64::from(lesson.contradictions) * 5
                + i64::from(lesson.occurrences.min(5));
            Some((score, lesson))
        })
        .collect();

    scored.sort_by(|(a_score, a), (b_score, b)| {
        b_score
            .cmp(a_score)
            .then_with(|| b.updated_at.cmp(&a.updated_at))
    });
    scored.truncate(limit);

    scored.into_iter().map(|(_, lesson)| lesson).collect()
}

/// The standing rule every agent turn carries, with the loaded lessons under
/// it. Present even with no lessons, so an agent always knows to record one.
pub fn render_block(lessons: &[Lesson]) -> String {
    let mut block = String::from(
        "Lessons from this account's earlier mistakes. Read them before you act and follow them. \
         When a tool call fails and you recover, or the user corrects or undoes something you did, \
         call RecordLesson with what you tried, what went wrong and what to do instead. After you \
         apply a lesson below, call RateLesson with its id: helped, or contradicted if it did not \
         work.\n",
    );

    for lesson in lessons {
        let proven = if lesson.promoted {
            format!(", proven {} times", lesson.confirmations)
        } else {
            String::new()
        };
        let advice = if lesson.do_instead.is_empty() {
            "no fix recorded yet: find one and record it".to_owned()
        } else {
            clip(&lesson.do_instead, 300)
        };
        block.push_str(&format!(
            "- [{}] tried: {} | went wrong: {} | do instead: {} (id {}{})\n",
            lesson.scope,
            clip(&lesson.tried, 200),
            clip(&lesson.went_wrong, 240),
            advice,
            lesson.id,
            proven,
        ));
    }

    block
}
