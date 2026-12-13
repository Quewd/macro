//! The summaries of merged past chats reach the agent with its next prompt, once.

use std::pin::Pin;

use agent_session::domain::session_merge::{MergedChatContext, MergedChatInstructions};

use super::*;

type Reply<'a, T> =
    Pin<Box<dyn Future<Output = agent_session::domain::error::Result<T>> + Send + 'a>>;

/// One merge waiting from the second prompt on, until it is delivered.
#[derive(Default)]
struct OneMerge {
    ready: Mutex<bool>,
    failing: Mutex<bool>,
    delivered: Mutex<Vec<Uuid>>,
}

const MERGE: Uuid = Uuid::from_u128(7);

impl MergedChatContext for OneMerge {
    fn waiting(&self, _session: AgentSessionId) -> Reply<'_, Option<MergedChatInstructions>> {
        Box::pin(async {
            if *self.failing.lock().unwrap() {
                return Err(rootcause::report!("the store is away").into());
            }
            let waiting = *self.ready.lock().unwrap() && self.delivered.lock().unwrap().is_empty();
            Ok(waiting.then(|| MergedChatInstructions {
                text: "The header was made blue.".to_owned(),
                merges: vec![MERGE],
            }))
        })
    }

    fn delivered(&self, merges: Vec<Uuid>) -> Reply<'_, ()> {
        Box::pin(async move {
            self.delivered.lock().unwrap().extend(merges);
            Ok(())
        })
    }
}

#[tokio::test]
async fn a_merged_chat_is_told_once_and_a_failed_read_never_holds_a_prompt() {
    let composer = PromptComposerMock::default();
    let merges = Arc::new(OneMerge::default());
    let ((service, _repo, containers, _announcer, _runtimes), mut turns) =
        harness_with_journal_and_policy(
            PromptContextMock::default(),
            composer.clone(),
            KindDefaultPolicies,
            HarnessDefaultCodingAgents,
            EgressProvisionerMock::new(),
            None,
            None,
            None,
            None,
            None,
            Some(merges.clone()),
        );
    let id = AgentSessionId::new();
    let container = live_session(&service, &containers, id).await;
    turns.settled(id).await;
    let before = composer.calls().len();

    *merges.failing.lock().unwrap() = true;
    for (prompt, requests) in [("first", 4), ("second", 5), ("third", 6)] {
        service
            .execute(id, HarnessCommand::Deliver(forward_message(prompt)))
            .await
            .expect("the prompt is delivered");
        container.agent().wait_for_requests(requests).await;
        container.agent().completes_prompt().await;
        turns.settled(id).await;
        *merges.failing.lock().unwrap() = false;
        *merges.ready.lock().unwrap() = true;
    }

    let told: Vec<_> = composer.calls()[before..]
        .iter()
        .map(|(_, instructions, _)| instructions.clone())
        .collect();
    assert_eq!(
        told,
        [None, Some("The header was made blue.".to_owned()), None]
    );
    assert_eq!(*merges.delivered.lock().unwrap(), [MERGE]);
}
