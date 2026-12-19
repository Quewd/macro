//! How well the chat merge check decides, with the real predefined fast model
//! over labelled synthetic chats (`cases.json`).
//!
//! Every case goes through both passes the way a reply does: the past chat is
//! shown among four past chats of other cases, and a likely one is confirmed.
//! Any yes to a chat that is not the same work is a wrong yes.
//!
//! The prompts are tuned on the `tuning` cases only; `held_out` ones are for
//! the score. Needs the model provider's key in the environment:
//! `just eval-merge-suggestions`.

#![cfg(feature = "outbound")]

use std::sync::{
    Arc,
    atomic::{AtomicU64, Ordering},
};

use agent_session::domain::{
    retitle::{ConversationDigest, DigestMessage, DigestRole},
    session_merge::{TopicChat, TopicJudge},
};
use agent_session::outbound::topic_judge::FastTopicJudge;
use ai_usage::{AiFeature, UsageAmount, UsageContext, UsageEvent, UsageRecorder};
use quewd_user_id::user_id::QuewdUserIdStr;
use serde::Deserialize;

/// Past chats of other cases shown next to the labelled one.
const OTHERS: usize = 4;
/// Likely chats confirmed, as in the service.
const CONFIRMATIONS: usize = 2;
/// Spending stops here.
const MAX_COST_USD: f64 = 2.0;
/// List prices of the fast model, per token.
const INPUT_USD: f64 = 1.0 / 1_000_000.0;
const OUTPUT_USD: f64 = 5.0 / 1_000_000.0;

#[derive(Deserialize)]
struct Case {
    split: String,
    kind: String,
    same_work: bool,
    current: Chat,
    past: Chat,
}

#[derive(Deserialize)]
struct Chat {
    name: String,
    /// Prompt, reply, prompt, reply.
    messages: Vec<String>,
}

impl Chat {
    fn topic(&self) -> TopicChat {
        let messages = self
            .messages
            .iter()
            .enumerate()
            .map(|(index, text)| DigestMessage {
                role: if index % 2 == 0 {
                    DigestRole::User
                } else {
                    DigestRole::Agent
                },
                text: text.clone(),
            })
            .collect();
        TopicChat {
            name: self.name.clone(),
            conversation: ConversationDigest { messages },
            merged_in: Vec::new(),
        }
    }
}

fn cases() -> Vec<Case> {
    serde_json::from_str(include_str!("cases.json")).expect("the cases are readable")
}

#[derive(Default)]
struct Meter {
    input: AtomicU64,
    output: AtomicU64,
}

impl Meter {
    fn cost(&self) -> f64 {
        self.input.load(Ordering::Relaxed) as f64 * INPUT_USD
            + self.output.load(Ordering::Relaxed) as f64 * OUTPUT_USD
    }
}

impl UsageRecorder for Meter {
    fn record(&self, event: UsageEvent) {
        if let UsageAmount::Tokens {
            input,
            output,
            cache_read,
            cache_write,
        } = event.amount
        {
            self.input
                .fetch_add(input + cache_read + cache_write, Ordering::Relaxed);
            self.output.fetch_add(output, Ordering::Relaxed);
        }
    }
}

/// What the check said about one case: the past chat it would suggest, if any.
struct Answer<'a> {
    case: &'a Case,
    suggested: Option<String>,
    right_chat: bool,
}

async fn answer<'a>(
    judge: &FastTopicJudge,
    meter: &Meter,
    cases: &'a [Case],
    index: usize,
) -> Answer<'a> {
    assert!(meter.cost() < MAX_COST_USD, "spent the whole budget");
    let case = &cases[index];
    let usage = || {
        UsageContext::new(
            AiFeature::AgentActivitySummary,
            QuewdUserIdStr::try_from("macro|merge-eval@example.com".to_owned())
                .expect("a valid user id"),
        )
    };
    // The labelled chat sits among others, at a place that differs per case.
    let mut past: Vec<&Chat> = (1..=OTHERS)
        .map(|step| &cases[(index + step * 5) % cases.len()].past)
        .collect();
    let place = index % (OTHERS + 1);
    past.insert(place, &case.past);
    let current = case.current.topic();
    let topics: Vec<_> = past.iter().map(|chat| chat.topic()).collect();
    let likely = judge
        .propose(usage(), &current, &topics)
        .await
        .expect("the model answers");
    for position in likely
        .into_iter()
        .filter(|position| *position < topics.len())
        .take(CONFIRMATIONS)
    {
        let summary = judge
            .confirm(usage(), &current, &topics[position])
            .await
            .expect("the model answers");
        if summary.is_some() {
            return Answer {
                case,
                suggested: Some(topics[position].name.clone()),
                right_chat: position == place,
            };
        }
    }
    Answer {
        case,
        suggested: None,
        right_chat: false,
    }
}

#[tokio::test]
#[ignore = "asks the real model; run with `just eval-merge-suggestions`"]
#[expect(
    clippy::disallowed_methods,
    reason = "a choice of the person running it, not a secret"
)]
async fn judges_labelled_chats() {
    let split = std::env::var("MERGE_EVAL_SET").unwrap_or_else(|_| "held_out".to_owned());
    let cases: Vec<Case> = cases()
        .into_iter()
        .filter(|case| split == "all" || case.split == split)
        .collect();
    let meter = Arc::new(Meter::default());
    let judge = FastTopicJudge::new(meter.clone());
    let mut answers: Vec<Answer<'_>> = Vec::new();
    for index in 0..cases.len() {
        answers.push(answer(&judge, &meter, &cases, index).await);
    }

    let is_wrong_yes = |answer: &&Answer<'_>| {
        answer.suggested.is_some() && !(answer.case.same_work && answer.right_chat)
    };
    let is_miss = |answer: &&Answer<'_>| answer.case.same_work && answer.suggested.is_none();
    println!("set: {split}, {} pairs", answers.len());
    for (label, pairs) in [
        (
            "WRONG YES",
            answers.iter().filter(is_wrong_yes).collect::<Vec<_>>(),
        ),
        ("MISS", answers.iter().filter(is_miss).collect()),
    ] {
        println!("{label}: {}", pairs.len());
        for answer in pairs {
            println!(
                "  [{}] \"{}\" with \"{}\"; suggested {:?}",
                answer.case.kind, answer.case.current.name, answer.case.past.name, answer.suggested
            );
        }
    }
    let same = answers.iter().filter(|answer| answer.case.same_work);
    let found = same
        .clone()
        .filter(|answer| answer.suggested.is_some() && answer.right_chat)
        .count();
    println!("found {found} of {} that are the same work", same.count());
    println!("cost: ${:.4}", meter.cost());
    assert_eq!(
        answers.iter().filter(is_wrong_yes).count(),
        0,
        "wrong yeses"
    );
}

#[test]
fn every_kind_is_in_both_sets() {
    let cases = cases();
    assert!(cases.len() >= 40);
    for kind in [
        "continued",
        "same_area",
        "unrelated",
        "same_words",
        "renamed",
        "very_short",
    ] {
        for split in ["tuning", "held_out"] {
            assert!(
                cases
                    .iter()
                    .any(|case| case.kind == kind && case.split == split),
                "{kind} in {split}"
            );
        }
    }
}
