use super::*;
use crate::domain::service::warm::WarmModelPolicy;
use agent_session::domain::model::{SessionSource, SessionVisibility};
use agent_session::domain::warm::{WarmClaim, WarmMissReason};

struct WarmLifecycleStub {
    claim: WarmClaim,
}
impl agent_session::domain::warm::WarmSessionLifecycle for WarmLifecycleStub {
    fn claim<'a>(
        &'a self,
        _id: AgentSessionId,
        _owner: &'a model_owner::Owner,
        _bot: BotId,
        _model: &'a str,
        _instructions: Option<&'a str>,
        _origin: &'a trigger_context::TriggerOrigin,
    ) -> std::pin::Pin<
        Box<
            dyn std::future::Future<Output = agent_session::domain::error::Result<WarmClaim>>
                + Send
                + 'a,
        >,
    > {
        Box::pin(async { Ok(self.claim) })
    }
    fn expire(
        &self,
    ) -> std::pin::Pin<
        Box<
            dyn std::future::Future<
                    Output = agent_session::domain::error::Result<Vec<AgentSessionId>>,
                > + Send
                + '_,
        >,
    > {
        Box::pin(async { Ok(Vec::new()) })
    }
}

#[tokio::test]
async fn warming_rejects_bot_owners() {
    let (service, _, containers, _, _) = harness();
    let service = service.with_warm_sessions(
        Arc::new(WarmLifecycleStub {
            claim: WarmClaim::Missed(WarmMissReason::NotFound),
        }),
        Arc::new(agent_session::domain::ports::NoOpToolCatalog),
    );
    assert!(matches!(
        service
            .warm_session(
                model_owner::Owner::Bot(BotId::TEST_A),
                AgentSessionId::new()
            )
            .await,
        Err(AgentSessionError::OwnerNotUser(_))
    ));
    assert_eq!(containers.spawned(), 0);
}

struct GatedWarmTools(tokio::sync::Semaphore);

impl agent_session::domain::ports::SessionToolCatalog for GatedWarmTools {
    fn tool_definitions(
        &self,
        _servers: Vec<agent_client_protocol::schema::v1::McpServer>,
    ) -> std::pin::Pin<
        Box<
            dyn Future<Output = Vec<agent_session::domain::ports::SessionToolDefinition>>
                + Send
                + '_,
        >,
    > {
        Box::pin(async {
            self.0.acquire().await.expect("test gate is open").forget();
            Vec::new()
        })
    }
}

#[tokio::test]
async fn warming_initializes_without_a_prompt_or_visible_created_event() {
    let ((service, repo, containers, _, _), signals) =
        harness_with_signals(PromptContextMock::default(), PromptComposerMock::default());
    let tools = Arc::new(GatedWarmTools(tokio::sync::Semaphore::new(0)));
    let service = service.with_warm_sessions(
        Arc::new(WarmLifecycleStub {
            claim: WarmClaim::Claimed,
        }),
        tools.clone(),
    );
    let id = AgentSessionId::new();
    let mut warm = Box::pin(service.warm_session(model_owner::Owner::User(sender()), id));
    let drive = async {
        loop {
            if containers.spawned() == 1 {
                break;
            }
            tokio::task::yield_now().await;
        }
        let container = containers.container(id).expect("warm runtime");
        complete_session_handshake(&container).await;
        assert!(prompts(&container.agent()).is_empty());
    };
    tokio::select! {
        result = &mut warm => panic!("warm returned before MCP readiness: {result:?}"),
        () = drive => {},
    }
    assert!(
        tokio::time::timeout(std::time::Duration::from_millis(20), &mut warm)
            .await
            .is_err()
    );
    tools.0.add_permits(1);
    assert_eq!(warm.await.unwrap().unwrap().id, id);
    assert!(repo.get(id).await.is_ok());
    assert!(signals.lifecycle.published().is_empty());
    let claimed = service
        .open_managed_session(OpenManagedSession {
            billing: Default::default(),
            origin: trigger_context::TriggerOrigin::Unknown,
            id: Some(id),
            owner: model_owner::Owner::User(sender()),
            prompt: None,
            repo_url: None,
            repo_branch: None,
            instructions: None,
            model: None,
            profile: Some(agent_session::domain::ports::SelectedManagedPersona {
                bot_id: bot_id::MACRO_NEW_BOT_ID,
                profile: None,
            }),
            source: SessionSource::User,
            visibility: SessionVisibility::Listed,
        })
        .await
        .expect("claim prepared session");
    assert_eq!(claimed.id, id);
    assert!(service.warm_reservations.lock().await.is_empty());
    assert_eq!(
        containers.spawned(),
        1,
        "claim must reuse the prepared runtime"
    );
    assert_eq!(
        signals.lifecycle.published().len(),
        1,
        "claim reveals the conversation"
    );
}

/// A claimed warm session delivers the create's first prompt under the id the
/// caller already shows it under, and records the tab it was typed in on the
/// first turn, like a cold open.
#[tokio::test]
async fn a_warm_claim_delivers_its_first_prompt_under_the_callers_id() {
    let (service, repo, containers, _, _) = harness();
    let service = service.with_warm_sessions(
        Arc::new(WarmLifecycleStub {
            claim: WarmClaim::Claimed,
        }),
        Arc::new(agent_session::domain::ports::NoOpToolCatalog),
    );
    let id = AgentSessionId::new();
    let warm = service.warm_session(model_owner::Owner::User(sender()), id);
    let drive = async {
        let container = containers
            .container(containers.first_spawned().await)
            .expect("warm runtime");
        complete_session_handshake(&container).await;
    };
    let (warmed, ()) = tokio::join!(warm, drive);
    assert_eq!(warmed.unwrap().unwrap().id, id);

    let action_id = AgentActionId::mint();
    let tab = agent_session::domain::model::UiClientId::from_uuid(Uuid::from_u128(0xc1));
    service
        .open_managed_session(OpenManagedSession {
            billing: Default::default(),
            origin: trigger_context::TriggerOrigin::Unknown,
            id: Some(id),
            owner: model_owner::Owner::User(sender()),
            prompt: Some(FirstPrompt {
                action_id: Some(action_id),
                prompt: "inspect".to_owned(),
                attachments: Vec::new(),
                client: Some(tab),
                prompter: agent_session::domain::model::PrompterKind::User,
            }),
            repo_url: None,
            repo_branch: None,
            instructions: None,
            model: None,
            profile: Some(agent_session::domain::ports::SelectedManagedPersona {
                bot_id: bot_id::MACRO_NEW_BOT_ID,
                profile: None,
            }),
            source: SessionSource::User,
            visibility: SessionVisibility::Listed,
        })
        .await
        .expect("claim prepared session");
    assert_eq!(
        containers.spawned(),
        1,
        "claim must reuse the prepared runtime"
    );

    let prompt_ids: Vec<_> = repo
        .list_by_session(id)
        .await
        .expect("session logs should be readable")
        .into_iter()
        .filter_map(|log| match log.entry.content {
            Message::ToRuntime(ToRuntimeMessage::Acp(AcpMessage(RawJsonRpcMessage::Request(
                request,
            )))) if request.method.as_ref() == "session/prompt" => Some(request.id),
            _ => None,
        })
        .collect();
    assert_eq!(prompt_ids, vec![action_id.to_request_id()]);
    let prompter = repo
        .turn_prompter(id)
        .await
        .expect("the prompter is readable")
        .expect("the first turn recorded its prompter");
    assert_eq!(prompter.client, Some(tab));
}

fn attributes(
    exporter: &opentelemetry_sdk::trace::InMemorySpanExporter,
    provider: &opentelemetry_sdk::trace::SdkTracerProvider,
    name: &str,
) -> std::collections::HashMap<String, opentelemetry::Value> {
    provider.force_flush().expect("flush");
    let spans = exporter.get_finished_spans().expect("finished spans");
    let span = spans
        .iter()
        .find(|span| span.name == name)
        .unwrap_or_else(|| {
            panic!(
                "no {name} span in {:?}",
                spans.iter().map(|span| &span.name).collect::<Vec<_>>()
            )
        });
    span.attributes
        .iter()
        .map(|kv| (kv.key.to_string(), kv.value.clone()))
        .collect()
}

#[tokio::test]
async fn a_missed_warm_claim_records_why_on_the_open_span() {
    let (exporter, provider, _guard) = span_exporter();
    let (service, _, _, _, _) = harness();
    let service = service.with_warm_sessions(
        Arc::new(WarmLifecycleStub {
            claim: WarmClaim::Missed(WarmMissReason::ModelMismatch),
        }),
        Arc::new(agent_session::domain::ports::NoOpToolCatalog),
    );
    let session = service
        .open_managed_session(OpenManagedSession {
            billing: Default::default(),
            origin: trigger_context::TriggerOrigin::Unknown,
            id: Some(AgentSessionId::new()),
            owner: model_owner::Owner::User(sender()),
            prompt: None,
            repo_url: None,
            repo_branch: None,
            instructions: None,
            model: Some("composer-model".to_owned()),
            profile: Some(agent_session::domain::ports::SelectedManagedPersona {
                bot_id: bot_id::MACRO_NEW_BOT_ID,
                profile: None,
            }),
            source: SessionSource::User,
            visibility: SessionVisibility::Listed,
        })
        .await
        .expect("cold open after a missed claim");
    // The session's actor holds the open span until the session ends.
    service
        .execute(session.id, HarnessCommand::Delete)
        .await
        .expect("delete");

    let attributes = attributes(&exporter, &provider, "open_managed_session_inner");
    assert_eq!(
        attributes.get("agent.session.warm_miss_reason"),
        Some(&opentelemetry::Value::from("model_mismatch"))
    );
    assert_eq!(
        attributes.get("agent.session.warm_id_sent"),
        Some(&opentelemetry::Value::Bool(true))
    );
    assert_eq!(
        attributes.get("agent.session.warm_hit"),
        Some(&opentelemetry::Value::Bool(false))
    );
    assert_eq!(
        attributes.get("agent.session.model"),
        Some(&opentelemetry::Value::from("composer-model"))
    );
}

#[tokio::test]
async fn an_open_without_a_client_id_records_that_no_warm_id_was_sent() {
    let (exporter, provider, _guard) = span_exporter();
    let (service, _, _, _, _) = harness();
    let service = service.with_warm_sessions(
        Arc::new(WarmLifecycleStub {
            claim: WarmClaim::Missed(WarmMissReason::NotFound),
        }),
        Arc::new(agent_session::domain::ports::NoOpToolCatalog),
    );
    let session = service
        .open_managed_session(OpenManagedSession {
            billing: Default::default(),
            origin: trigger_context::TriggerOrigin::Unknown,
            id: None,
            owner: model_owner::Owner::User(sender()),
            prompt: None,
            repo_url: None,
            repo_branch: None,
            instructions: None,
            model: None,
            profile: Some(agent_session::domain::ports::SelectedManagedPersona {
                bot_id: bot_id::MACRO_NEW_BOT_ID,
                profile: None,
            }),
            source: SessionSource::User,
            visibility: SessionVisibility::Listed,
        })
        .await
        .expect("cold open");
    // The session's actor holds the open span until the session ends.
    service
        .execute(session.id, HarnessCommand::Delete)
        .await
        .expect("delete");

    let attributes = attributes(&exporter, &provider, "open_managed_session_inner");
    assert_eq!(
        attributes.get("agent.session.warm_miss_reason"),
        Some(&opentelemetry::Value::from("no_warm_id"))
    );
    assert_eq!(
        attributes.get("agent.session.warm_id_sent"),
        Some(&opentelemetry::Value::Bool(false))
    );
}

#[tokio::test]
async fn warming_past_the_global_cap_records_the_refusal() {
    let (exporter, provider, _guard) = span_exporter();
    let (service, _, containers, _, _) = harness();
    let service = service.with_warm_sessions(
        Arc::new(WarmLifecycleStub {
            claim: WarmClaim::Claimed,
        }),
        Arc::new(agent_session::domain::ports::NoOpToolCatalog),
    );
    {
        let mut reservations = service.warm_reservations.lock().await;
        for n in 0..64 {
            reservations.insert(
                AgentSessionId::new(),
                (
                    model_owner::Owner::User(
                        MacroUserIdStr::try_from_email(&format!("other{n}@example.com"))
                            .expect("a valid user id"),
                    ),
                    std::time::Instant::now(),
                ),
            );
        }
    }
    assert!(
        service
            .warm_session(model_owner::Owner::User(sender()), AgentSessionId::new())
            .await
            .unwrap()
            .is_none()
    );
    assert_eq!(containers.spawned(), 0);

    let attributes = attributes(&exporter, &provider, "agent.session.prepare_warm");
    assert_eq!(
        attributes.get("agent.warm.outcome"),
        Some(&opentelemetry::Value::from("refused_global_cap"))
    );
    assert!(attributes.contains_key("agent.session.model"));
}

/// Every page load reserves a session, and one left without claiming it used
/// to hold its place for ten minutes: two reloads left the owner with no warm
/// session at all. Past the owner's cap, the oldest reservation gives way.
#[tokio::test]
async fn warming_past_the_owner_cap_replaces_the_oldest_reservation() {
    let (service, _, containers, _, _) = harness();
    let service = service.with_warm_sessions(
        Arc::new(WarmLifecycleStub {
            claim: WarmClaim::Missed(WarmMissReason::NotFound),
        }),
        Arc::new(agent_session::domain::ports::NoOpToolCatalog),
    );
    let owner = model_owner::Owner::User(sender());
    let oldest = AgentSessionId::new();
    let newer = AgentSessionId::new();
    {
        let now = std::time::Instant::now();
        let mut reservations = service.warm_reservations.lock().await;
        reservations.insert(
            oldest,
            (owner.clone(), now - std::time::Duration::from_secs(60)),
        );
        reservations.insert(newer, (owner.clone(), now));
    }
    let id = AgentSessionId::new();
    let warm = service.warm_session(owner, id);
    let drive = async {
        loop {
            if containers.spawned() == 1 {
                break;
            }
            tokio::task::yield_now().await;
        }
        complete_session_handshake(&containers.container(id).expect("warm runtime")).await;
    };
    let (warmed, ()) = tokio::time::timeout(std::time::Duration::from_secs(5), async {
        tokio::join!(warm, drive)
    })
    .await
    .expect("the owner's cap refused the new reservation");
    assert_eq!(warmed.unwrap().expect("prepared").id, id);
    let reservations = service.warm_reservations.lock().await;
    assert!(!reservations.contains_key(&oldest), "oldest gives way");
    assert!(reservations.contains_key(&newer));
    assert!(reservations.contains_key(&id));
    drop(reservations);
    service
        .execute(id, HarnessCommand::Delete)
        .await
        .expect("delete");
}

/// A replaced reservation is released, not left running for ten minutes, but
/// one a claim already revealed is someone's conversation and stays.
#[tokio::test]
async fn a_replaced_reservation_is_released_unless_a_claim_revealed_it() {
    let (service, repo, containers, _, _) = harness();
    let service = service.with_warm_sessions(
        Arc::new(WarmLifecycleStub {
            claim: WarmClaim::Missed(WarmMissReason::NotFound),
        }),
        Arc::new(agent_session::domain::ports::NoOpToolCatalog),
    );
    let owner = model_owner::Owner::User(sender());
    let open = |id| OpenManagedSession {
        billing: Default::default(),
        origin: trigger_context::TriggerOrigin::Unknown,
        id: Some(id),
        owner: owner.clone(),
        prompt: None,
        repo_url: None,
        repo_branch: None,
        instructions: None,
        model: None,
        profile: Some(agent_session::domain::ports::SelectedManagedPersona {
            bot_id: bot_id::MACRO_NEW_BOT_ID,
            profile: None,
        }),
        source: SessionSource::User,
        visibility: SessionVisibility::Listed,
    };
    let warm = |id, spawned: usize| {
        let service = &service;
        let containers = &containers;
        let owner = owner.clone();
        async move {
            let drive = async {
                while containers.spawned() < spawned {
                    tokio::task::yield_now().await;
                }
                complete_session_handshake(&containers.container(id).expect("runtime")).await;
            };
            let (warmed, ()) = tokio::time::timeout(std::time::Duration::from_secs(5), async {
                tokio::join!(service.warm_session(owner, id), drive)
            })
            .await
            .expect("warmed");
            assert_eq!(warmed.unwrap().expect("prepared").id, id);
        }
    };
    // A page left behind: prepared, hidden, never claimed.
    let left = AgentSessionId::new();
    warm(left, 1).await;
    // A conversation already revealed, still listed as a reservation.
    let revealed = AgentSessionId::new();
    let drive = async {
        while containers.spawned() < 2 {
            tokio::task::yield_now().await;
        }
        complete_session_handshake(&containers.container(revealed).expect("runtime")).await;
    };
    let (opened, ()) = tokio::join!(service.open_managed_session(open(revealed)), drive);
    opened.expect("revealed session");
    service.warm_reservations.lock().await.insert(
        revealed,
        (
            owner.clone(),
            std::time::Instant::now() - std::time::Duration::from_secs(1),
        ),
    );
    // Two more page loads push both out.
    warm(AgentSessionId::new(), 3).await;
    warm(AgentSessionId::new(), 4).await;

    tokio::time::timeout(std::time::Duration::from_secs(5), async {
        while repo.get(left).await.is_ok() {
            tokio::task::yield_now().await;
        }
    })
    .await
    .expect("the replaced reservation was released");
    for _ in 0..50 {
        tokio::task::yield_now().await;
    }
    assert!(repo.get(revealed).await.is_ok(), "a revealed session stays");
    assert_eq!(service.warm_reservations.lock().await.len(), 2);
}

struct FreePlan;
impl WarmModelPolicy for FreePlan {
    fn model_for<'a>(
        &'a self,
        _owner: &'a model_owner::Owner,
        _configured: &'a str,
    ) -> std::pin::Pin<Box<dyn std::future::Future<Output = String> + Send + 'a>> {
        Box::pin(async { "google/gemini-4-hydrogen".to_owned() })
    }
}

/// A free plan's first prompt asks for the free model, so a session warmed on
/// the persona's paid default was never claimed and every reply started cold.
#[tokio::test]
async fn a_warm_session_starts_on_the_model_its_owners_plan_runs() {
    let (service, repo, containers, _, _) = harness();
    let service = service
        .with_warm_sessions(
            Arc::new(WarmLifecycleStub {
                claim: WarmClaim::Missed(WarmMissReason::NotFound),
            }),
            Arc::new(agent_session::domain::ports::NoOpToolCatalog),
        )
        .with_warm_model(Arc::new(FreePlan));
    let id = AgentSessionId::new();
    let drive = async {
        while containers.spawned() < 1 {
            tokio::task::yield_now().await;
        }
        complete_session_handshake(&containers.container(id).expect("runtime")).await;
    };
    let (warmed, ()) = tokio::time::timeout(std::time::Duration::from_secs(5), async {
        tokio::join!(
            service.warm_session(model_owner::Owner::User(sender()), id),
            drive
        )
    })
    .await
    .expect("warmed");
    assert_eq!(
        warmed.unwrap().expect("prepared").model,
        "google/gemini-4-hydrogen"
    );
    assert_eq!(
        repo.get(id).await.unwrap().model,
        "google/gemini-4-hydrogen"
    );
    service
        .execute(id, HarnessCommand::Delete)
        .await
        .expect("delete");
}

/// A warm row was created for a person, so claiming one would leave a routine
/// run looking like a session its owner opened.
#[tokio::test]
async fn a_routine_run_opens_its_own_session_instead_of_claiming_a_warm_one() {
    let (service, repo, containers, _, _) = harness();
    let service = service.with_warm_sessions(
        Arc::new(WarmLifecycleStub {
            claim: WarmClaim::Claimed,
        }),
        Arc::new(agent_session::domain::ports::NoOpToolCatalog),
    );
    let session = service
        .open_managed_session(OpenManagedSession {
            billing: Default::default(),
            origin: trigger_context::TriggerOrigin::Unknown,
            id: Some(AgentSessionId::new()),
            owner: model_owner::Owner::User(sender()),
            prompt: None,
            repo_url: None,
            repo_branch: None,
            instructions: None,
            model: None,
            profile: Some(agent_session::domain::ports::SelectedManagedPersona {
                bot_id: bot_id::MACRO_NEW_BOT_ID,
                profile: None,
            }),
            source: SessionSource::Routine,
            visibility: SessionVisibility::Unlisted,
        })
        .await
        .expect("open the routine run");

    assert_eq!(session.source, SessionSource::Routine);
    let persisted = repo.get(session.id).await.expect("persisted");
    assert_eq!(persisted.source, SessionSource::Routine);
    assert_eq!(persisted.visibility, SessionVisibility::Unlisted);
    assert_eq!(containers.spawned(), 1, "a fresh runtime, not a warm one");
    service
        .execute(session.id, HarnessCommand::Delete)
        .await
        .expect("delete");
}

/// A routine draft's session is the person's own, asked for out of sight: it
/// is hidden, and nothing about it notifies them, while the same session
/// opened in plain view does.
#[tokio::test]
async fn a_session_asked_for_out_of_sight_is_hidden_and_notifies_nobody() {
    let ((service, repo, _containers, _, _), turns) =
        harness_with_signals(PromptContextMock::default(), PromptComposerMock::default());
    let open = |visibility| OpenManagedSession {
        billing: Default::default(),
        origin: trigger_context::TriggerOrigin::Requested { by: sender() },
        id: Some(AgentSessionId::new()),
        owner: model_owner::Owner::User(sender()),
        prompt: None,
        repo_url: None,
        repo_branch: None,
        instructions: None,
        model: None,
        profile: Some(agent_session::domain::ports::SelectedManagedPersona {
            bot_id: bot_id::MACRO_NEW_BOT_ID,
            profile: None,
        }),
        source: SessionSource::User,
        visibility,
    };
    let background = service
        .open_managed_session(open(SessionVisibility::Hidden))
        .await
        .expect("open the draft's session");
    let listed = service
        .open_managed_session(open(SessionVisibility::Listed))
        .await
        .expect("open a session in plain view");

    let persisted = repo.get(background.id).await.expect("persisted");
    assert_eq!(persisted.source, SessionSource::User);
    assert_eq!(persisted.visibility, SessionVisibility::Hidden);
    assert!(persisted.is_background());
    let persisted = repo.get(listed.id).await.expect("persisted");
    assert_eq!(persisted.visibility, SessionVisibility::Listed);
    assert!(!persisted.is_background());

    for id in [background.id, listed.id] {
        service
            .inner
            .publish_lifecycle(id, |identity| {
                AgentSessionLifecycleEvent::Settled(
                    agent_session::domain::events::SessionSettledMetadata {
                        identity,
                        last_turn: Some(agent_session::domain::events::TurnSummary {
                            turn: agent_session::domain::model::TurnId(0),
                            action_id: AgentActionId::mint(),
                            actor: Some(sender()),
                            announcement_message_id: None,
                            stop_reason: "end_turn".into(),
                            excerpt: Some("Done.".into()),
                        }),
                    },
                )
            })
            .await;
    }
    let notified = turns.notifier.notified();
    assert!(
        matches!(
            notified.as_slice(),
            [crate::domain::notifications::PlannedNotification::Settled(notify)]
                if notify.metadata.session.session_id == listed.id.as_uuid()
        ),
        "only the session in plain view notifies: {notified:#?}"
    );
    for id in [background.id, listed.id] {
        service
            .execute(id, HarnessCommand::Delete)
            .await
            .expect("delete");
    }
}
