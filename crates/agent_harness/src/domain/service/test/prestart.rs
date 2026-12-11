//! Opening an idle in-memory session starts its runtime before its first
//! prompt, so that prompt does not wait for the start.

use super::*;

/// Play the agent's half of a resume, with no prompt after it.
async fn resume_without_a_prompt(container: &ContainerMock) {
    let agent = container.agent();
    container.sends_ready();
    agent.wait_for_requests(1).await;
    agent.completes_initialize(
        InitializeResponse::new(PROTOCOL_VERSION).agent_capabilities(
            AgentCapabilities::new().session_capabilities(
                SessionCapabilities::new().resume(SessionResumeCapabilities::new()),
            ),
        ),
    );
    agent.wait_for_requests(2).await;
    agent.resumes_session(ResumeSessionResponse::new());
}

fn owner() -> MacroUserIdStr<'static> {
    mention_origin(&open_command()).sender.clone()
}

#[tokio::test]
async fn prestarting_resumes_an_idle_session_once_and_sends_no_prompt() {
    let (service, repo, containers, _announcer, _runtimes) = harness();
    let id = disconnected_in_memory_session(&repo, &containers).await;
    let (started, resumed) = tokio::join!(
        service.execute(id, HarnessCommand::Prestart { actor: owner() }),
        async {
            let resumed = containers.wait_for_resumes(id, 1).await;
            resume_without_a_prompt(&resumed).await;
            resumed
        },
    );
    started.expect("the session starts");
    assert!(service.inner.sessions.attached_mcp_servers(id).is_some());
    assert!(prompts(&resumed.agent()).is_empty());

    service
        .execute(id, HarnessCommand::Prestart { actor: owner() })
        .await
        .expect("a running session is left as it is");
    assert_eq!(containers.resumed(), 1);
}

#[tokio::test]
async fn only_the_owner_may_prestart_a_session() {
    let (service, repo, containers, _announcer, _runtimes) = harness();
    let id = disconnected_in_memory_session(&repo, &containers).await;
    let stranger = MacroUserIdStr::try_from_email("stranger@example.com").expect("a valid user id");
    assert!(matches!(
        service
            .execute(id, HarnessCommand::Prestart { actor: stranger })
            .await,
        Err(HarnessError::Session(AgentSessionError::Forbidden))
    ));
    assert_eq!(containers.resumed(), 0);
}

#[tokio::test]
async fn warming_an_existing_session_starts_it_in_the_background() {
    let (service, repo, containers, _announcer, _runtimes) = harness();
    let id = disconnected_in_memory_session(&repo, &containers).await;
    let warmed = service
        .warm_session(model_owner::Owner::User(owner()), id)
        .await
        .expect("warming answers");
    assert!(warmed.is_none(), "nothing new is prepared");
    resume_without_a_prompt(&containers.wait_for_resumes(id, 1).await).await;
    assert_eq!(containers.resumed(), 1);
}
