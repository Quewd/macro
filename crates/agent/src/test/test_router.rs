use crate::model::anthropic_prompt_layout::AnthropicPromptLayout;
use crate::model::router::*;
use crate::model::types::Model;
use crate::model::{PredefinedModel, ReasoningEffort};
use rig_core::providers::{anthropic, gemini, openai};

fn test_router() -> ModelRouter {
    let anthropic = anthropic::Client::builder()
        .api_key("test-anthropic-key")
        .http_client(AnthropicPromptLayout::default())
        .build()
        .unwrap();
    let openai = openai::Client::builder()
        .api_key("test-openai-key")
        .build()
        .unwrap();
    let compatible = openai::CompletionsClient::builder()
        .api_key("test-compatible-key")
        .base_url("http://localhost:11434/v1")
        .build()
        .unwrap();

    ModelRouter::new(anthropic, openai).with_openai_client("local", compatible)
}

#[test]
fn openai_provider_routes_to_responses() {
    let router = test_router();

    assert!(matches!(
        router.route("openai/gpt-5.5").unwrap(),
        RoutedModel::OpenAiResponses(_)
    ));
}

#[test]
fn unroutable_ids_fall_back_to_the_smart_model() {
    let router = test_router();

    // Ids stored before dynamic model routing (bare api names, semantic tier
    // names) and ids naming an unregistered provider are all unroutable. Each
    // must fail to route, then fall back to the known Smart model — and the
    // fallback must put the *bare* api id on the wire: a provider-qualified
    // `anthropic/...` string 404s on the Anthropic API.
    let unroutable = [
        "claude-opus-4-6", // bare api id of a retired model
        "claude-opus-4-8", // bare api id of a current model
        "smart",           // semantic tier name
        "",                // empty
        "unregistered-provider/some-model",
    ];

    let smart = Model::from(PredefinedModel::Smart);
    for id in unroutable {
        assert!(router.route(id).is_err(), "`{id}` should not route");

        let Ok(RoutedModel::Anthropic(fallback)) = router.route_or_default(id) else {
            panic!("`{id}` fallback should be native Anthropic");
        };
        let wire_id = fallback.completion().model;
        assert_eq!(
            wire_id,
            smart.name(),
            "`{id}` must fall back to the Smart model's bare api id, got `{wire_id}`"
        );
    }
}

#[test]
fn registered_openai_compatible_provider_routes_to_chat_completions() {
    let router = test_router();

    assert!(matches!(
        router.route("local/llama-3.3-70b").unwrap(),
        RoutedModel::OpenAiChatCompletions(_)
    ));
}

#[test]
fn fireworks_provider_routes_to_chat_completions() {
    let router = test_router().with_openai_client(
        "fireworks",
        openai::CompletionsClient::builder()
            .api_key("test-fireworks-key")
            .base_url("https://api.fireworks.ai/inference/v1")
            .build()
            .unwrap(),
    );

    let routed = router.route("fireworks/kimi-k3").unwrap();
    assert!(matches!(routed, RoutedModel::OpenAiChatCompletions(_)));
    assert_eq!(routed.provider(), "fireworks");
    assert_eq!(routed.model_name(), "kimi-k3");
}

#[test]
fn google_provider_routes_to_native_gemini() {
    let router = test_router().with_gemini_client(
        gemini::Client::builder()
            .api_key("test-google-key")
            .build()
            .unwrap(),
    );

    let routed = router.route("google/gemini-3.8-flash").unwrap();
    assert!(matches!(routed, RoutedModel::Gemini(_)));
    assert_eq!(routed.provider(), "google");
    assert_eq!(routed.model_name(), "gemini-3.8-flash");
}

#[test]
fn google_provider_without_a_client_is_unroutable() {
    assert!(test_router().route("google/gemini-3.8-flash").is_err());
}

#[test]
fn gemini_4_frontier_never_falls_back_to_the_shared_clients() {
    let shared = gemini::Client::builder()
        .api_key("fixture-shared")
        .build()
        .unwrap();
    let router = test_router().with_gemini_client(shared);
    for id in [crate::GEMINI_4_NEON, crate::GEMINI_4_CARBON] {
        assert!(matches!(
            router.route_or_default(id),
            Err(crate::AgentError::UnknownModel(_))
        ));
    }
    assert!(router.route("google/ignored/../gemini-4-neon").is_err());
    assert!(router.route("google/gemini-4-%6eeon").is_err());
    let frontier = gemini::Client::builder()
        .api_key("fixture-frontier")
        .build()
        .unwrap();
    let neon_only = router
        .clone()
        .with_gemini_4_client(frontier.clone(), &[crate::GEMINI_4_NEON]);
    assert!(neon_only.route_or_default(crate::GEMINI_4_NEON).is_ok());
    assert!(neon_only.route_or_default(crate::GEMINI_4_CARBON).is_err());
    let router =
        router.with_gemini_4_client(frontier, &[crate::GEMINI_4_NEON, crate::GEMINI_4_CARBON]);
    for (id, slug) in [
        (crate::GEMINI_4_NEON, "gemini-4-neon"),
        (crate::GEMINI_4_CARBON, "gemini-4-carbon"),
        ("google/gemini-4-hydrogen", "gemini-4-hydrogen"),
        ("google/gemini-3.8-flash", "gemini-3.8-flash"),
    ] {
        let routed = router.route_or_default(id).unwrap();
        assert!(matches!(routed, RoutedModel::Gemini(_)));
        assert_eq!(routed.model_name(), slug);
    }
}

#[test]
fn selected_effort_is_mapped_to_each_provider_request_shape() {
    let router = test_router();

    let RoutedModel::Anthropic(anthropic) = router.route("anthropic/claude-sonnet-5-5").unwrap()
    else {
        panic!("sonnet should use the native Anthropic client");
    };
    let params = anthropic
        .thinking_params(Some(ReasoningEffort::Low))
        .expect("sonnet supports thinking and effort");
    assert_eq!(params["thinking"]["type"], "adaptive");
    assert_eq!(params["output_config"]["effort"], "low");

    let RoutedModel::OpenAiResponses(openai) = router.route("openai/gpt-5.5").unwrap() else {
        panic!("GPT-5.5 should use OpenAI Responses");
    };
    let params = openai
        .thinking_params(Some(ReasoningEffort::Medium))
        .expect("GPT-5.5 supports reasoning effort");
    assert_eq!(params["reasoning"]["effort"], "medium");
}

#[test]
fn unsupported_anthropic_models_do_not_receive_effort() {
    let router = test_router();
    let RoutedModel::Anthropic(haiku) = router.route("anthropic/claude-haiku-4-5").unwrap() else {
        panic!("haiku should use the native Anthropic client");
    };

    let params = haiku
        .thinking_params(Some(ReasoningEffort::Low))
        .expect("haiku retains its thinking configuration");
    assert!(params.get("output_config").is_none());
}

#[test]
fn native_effort_profiles_preserve_defaults_and_provider_boundaries() {
    let router = test_router();
    let RoutedModel::OpenAiResponses(mini) = router.route("openai/gpt-5-mini").unwrap() else {
        panic!("Responses");
    };
    assert_eq!(
        mini.thinking_params(Some(ReasoningEffort::Default))
            .unwrap()["reasoning"]["effort"],
        "low"
    );
    assert_eq!(
        mini.thinking_params(Some(ReasoningEffort::Minimal))
            .unwrap()["reasoning"]["effort"],
        "minimal"
    );
    assert!(ReasoningEffort::supported("compatible/gpt-5-mini").is_empty());
    assert!(ReasoningEffort::supported("anthropic/claude-haiku-4-5").is_empty());
    // Retired Anthropic ids are no longer offered, so they advertise no effort.
    assert!(ReasoningEffort::supported("anthropic/claude-sonnet-5").is_empty());
    assert!(ReasoningEffort::supported("anthropic/claude-opus-5").is_empty());
    assert!(ReasoningEffort::supported("openai/unknown").is_empty());
    for model in [
        "anthropic/claude-sonnet-5-5",
        "anthropic/claude-opus-5-5",
        "openai/gpt-5.5",
        "openai/gpt-5-mini",
        "openai/gpt-6.2-sol",
        "openai/gpt-6-luna",
        "anthropic/claude-haiku-5-5",
        "openai/gpt-6-astra",
    ] {
        assert!(!ReasoningEffort::supported(model).is_empty(), "{model}");
        for effort in ReasoningEffort::supported(model) {
            let params = match router.route(model).unwrap() {
                RoutedModel::Anthropic(model) => model.thinking_params(Some(*effort)).unwrap(),
                RoutedModel::OpenAiResponses(model) => {
                    model.thinking_params(Some(*effort)).unwrap()
                }
                _ => panic!("native model"),
            };
            if *effort != ReasoningEffort::Default {
                let actual = if model.starts_with("anthropic/") {
                    &params["output_config"]["effort"]
                } else {
                    &params["reasoning"]["effort"]
                };
                assert_eq!(actual, effort.as_str(), "{model}");
            } else if model.starts_with("anthropic/") {
                assert!(params.get("output_config").is_none());
            }
        }
    }
}

#[test]
fn brief_structured_answers_lower_only_gemini_thinking() {
    use crate::structured_output::CompletionThinking;
    let gemini = gemini::Client::builder()
        .api_key("test-gemini-key")
        .build()
        .unwrap();
    let router = test_router().with_gemini_client(gemini);
    let params = |model: &str, thinking: CompletionThinking| {
        thinking.params_for(&router.route_or_default(model).unwrap())
    };
    assert_eq!(
        params("google/gemini-3.8-flash", CompletionThinking::Low),
        Some(serde_json::json!({
            "generationConfig": { "thinkingConfig": { "thinkingLevel": "low" } }
        }))
    );
    assert_eq!(
        params("google/gemini-3.8-flash", CompletionThinking::Default),
        None
    );
    assert_eq!(
        params("anthropic/claude-sonnet-5-5", CompletionThinking::Low),
        None
    );
}

#[test]
fn haiku_5_5_thinks_adaptively_and_takes_effort() {
    let router = test_router();
    let RoutedModel::Anthropic(haiku) = router.route("anthropic/claude-haiku-5-5").unwrap() else {
        panic!("haiku should use the native Anthropic client");
    };
    let params = haiku
        .thinking_params(Some(ReasoningEffort::Low))
        .expect("Haiku 5.5 supports thinking and effort");
    assert_eq!(params["thinking"]["type"], "adaptive");
    assert!(params["thinking"].get("budget_tokens").is_none());
    assert_eq!(params["output_config"]["effort"], "low");
}

#[test]
fn luna_defaults_to_low_effort_like_the_mini_it_replaces() {
    let router = test_router();
    let RoutedModel::OpenAiResponses(luna) = router.route("openai/gpt-6-luna").unwrap() else {
        panic!("GPT-6 Luna should use OpenAI Responses");
    };
    assert_eq!(
        luna.thinking_params(Some(ReasoningEffort::Default))
            .unwrap()["reasoning"]["effort"],
        "low"
    );
    assert_eq!(
        luna.thinking_params(Some(ReasoningEffort::None)).unwrap()["reasoning"]["effort"],
        "none"
    );
    let RoutedModel::OpenAiResponses(sol) = router.route("openai/gpt-6.2-sol").unwrap() else {
        panic!("GPT-6.2 Sol should use OpenAI Responses");
    };
    // GPT-6.2 Sol rejects `none`, so it is never sent.
    assert_eq!(
        sol.thinking_params(Some(ReasoningEffort::None)).unwrap()["reasoning"]["effort"],
        "high"
    );
}

fn openrouter_router() -> ModelRouter {
    test_router()
        .with_openai_client(
            "openrouter",
            openai::CompletionsClient::builder()
                .api_key("test-openrouter-key")
                .base_url("https://openrouter.ai/api/v1")
                .build()
                .unwrap(),
        )
        .with_gemini_client(
            gemini::Client::builder()
                .api_key("test-google-key")
                .build()
                .unwrap(),
        )
        .with_native_models_via("openrouter")
}

#[test]
fn claude_routes_through_openrouter_with_its_dotted_name() {
    let routed = openrouter_router()
        .route("anthropic/claude-sonnet-5-5")
        .unwrap();
    assert!(matches!(routed, RoutedModel::OpenAiChatCompletions(_)));
    assert_eq!(routed.provider(), "openrouter");
    assert_eq!(routed.model_name(), "anthropic/claude-sonnet-5.5");
}

#[test]
fn gpt_routes_through_openrouter_with_the_same_name() {
    let routed = openrouter_router().route("openai/gpt-6.2-sol").unwrap();
    assert!(matches!(routed, RoutedModel::OpenAiChatCompletions(_)));
    assert_eq!(routed.provider(), "openrouter");
    assert_eq!(routed.model_name(), "openai/gpt-6.2-sol");
}

// The opening line runs gpt-5.4-mini with no reasoning and a 64-token cap.
// Through OpenRouter its id read `openrouter/openai/gpt-5.4-mini`, the
// explicit `none` was not recognized, and `low` reasoning spent the cap: about
// half the opening lines came back empty.
#[test]
fn gpt_through_openrouter_keeps_an_explicit_effort() {
    let RoutedModel::OpenAiChatCompletions(mini) =
        openrouter_router().route("openai/gpt-5.4-mini").unwrap()
    else {
        panic!("GPT should go through OpenRouter");
    };
    assert_eq!(
        mini.thinking_params(Some(ReasoningEffort::None)).unwrap()["reasoning"]["effort"],
        "none"
    );
}

#[test]
fn gemini_stays_native_when_openrouter_serves_claude_and_gpt() {
    let routed = openrouter_router()
        .route("google/gemini-3.8-flash")
        .unwrap();
    assert!(matches!(routed, RoutedModel::Gemini(_)));
    assert_eq!(routed.provider(), "google");
}

#[test]
fn native_clients_serve_claude_and_gpt_without_openrouter() {
    // Naming a provider that was never registered changes nothing.
    let router = test_router().with_native_models_via("openrouter");
    assert!(matches!(
        router.route("anthropic/claude-sonnet-5-5").unwrap(),
        RoutedModel::Anthropic(_)
    ));
    assert!(matches!(
        router.route("openai/gpt-6.2-sol").unwrap(),
        RoutedModel::OpenAiResponses(_)
    ));
}

#[test]
fn grok_routes_through_openrouter_as_x_ai_when_there_is_no_xai_key() {
    let routed = openrouter_router().route("xai/grok-4.7").unwrap();
    assert!(matches!(routed, RoutedModel::OpenAiChatCompletions(_)));
    assert_eq!(routed.provider(), "openrouter");
    assert_eq!(routed.model_name(), "x-ai/grok-4.7");
}

#[test]
fn grok_with_its_own_key_goes_straight_to_xai() {
    let router = openrouter_router().with_openai_client(
        "xai",
        openai::CompletionsClient::builder()
            .api_key("test-xai-key")
            .base_url("https://api.x.ai/v1")
            .build()
            .unwrap(),
    );
    let routed = router.route("xai/grok-4.7").unwrap();
    assert_eq!(routed.provider(), "xai");
    assert_eq!(routed.model_name(), "grok-4.7");
}

#[test]
fn a_placeholder_xai_key_is_not_registered_so_grok_stays_on_the_gateway() {
    let keys = OptionalProviderKeys::new(Some("changeme"), Some("gateway-key-aaaaaaaaaaaaaaa"));
    assert_eq!(keys.xai, None);
    assert_eq!(keys.gateway, Some("gateway-key-aaaaaaaaaaaaaaa"));
    // With no xai provider registered, Grok routes through the gateway.
    let routed = openrouter_router().route("xai/grok-4.7").unwrap();
    assert_eq!(routed.provider(), "openrouter");
    assert_eq!(routed.model_name(), "x-ai/grok-4.7");
}

#[test]
fn a_real_xai_key_is_registered() {
    let keys = OptionalProviderKeys::new(
        Some(" provider-key-aaaaaaaaaaaaa "),
        Some("gateway-key-aaaaaaaaaaaaaaa"),
    );
    assert_eq!(keys.xai, Some("provider-key-aaaaaaaaaaaaa"));
}

#[test]
fn grok_without_xai_or_openrouter_is_unknown() {
    assert!(test_router().route("xai/grok-4.7").is_err());
}

#[test]
fn openrouter_names_match_its_catalog() {
    let cases = [
        (
            "anthropic",
            "claude-sonnet-5-5",
            "anthropic/claude-sonnet-5.5",
        ),
        ("anthropic", "claude-opus-5-5", "anthropic/claude-opus-5.5"),
        (
            "anthropic",
            "claude-haiku-5-5",
            "anthropic/claude-haiku-5.5",
        ),
        (
            "anthropic",
            "claude-fable-5-2",
            "anthropic/claude-fable-5.2",
        ),
        (
            "anthropic",
            "claude-haiku-4-5-20251001",
            "anthropic/claude-haiku-4-5-20251001",
        ),
        ("openai", "gpt-6-astra", "openai/gpt-6-astra"),
        ("openai", "gpt-6.2-sol", "openai/gpt-6.2-sol"),
        ("openai", "gpt-6-luna", "openai/gpt-6-luna"),
        ("xai", "grok-4.7", "x-ai/grok-4.7"),
    ];
    for (provider, name, wire) in cases {
        assert_eq!(
            openrouter_model_name(provider, name),
            wire,
            "{provider}/{name}"
        );
    }
}

#[test]
fn openrouter_gpt_effort_is_a_reasoning_object() {
    let RoutedModel::OpenAiChatCompletions(model) =
        openrouter_router().route("openai/gpt-6.2-sol").unwrap()
    else {
        panic!("expected Chat Completions");
    };
    let params = model.thinking_params(None).expect("GPT-6 reasons");
    assert_eq!(
        params,
        serde_json::json!({ "reasoning": { "effort": "high" } })
    );
}

#[test]
fn claude_through_openrouter_turns_on_prompt_caching() {
    let RoutedModel::OpenAiChatCompletions(model) = openrouter_router()
        .route("anthropic/claude-sonnet-5-5")
        .unwrap()
    else {
        panic!("expected Chat Completions");
    };
    let mut params = serde_json::json!({});
    model.apply_prompt_caching(&mut params);
    assert_eq!(
        params,
        serde_json::json!({ "cache_control": { "type": "ephemeral" } })
    );
}

#[test]
fn gpt_through_openrouter_gets_no_anthropic_cache_marker() {
    let RoutedModel::OpenAiChatCompletions(model) =
        openrouter_router().route("openai/gpt-6.2-sol").unwrap()
    else {
        panic!("expected Chat Completions");
    };
    let mut params = serde_json::json!({ "reasoning": { "effort": "high" } });
    model.apply_prompt_caching(&mut params);
    assert!(params.get("cache_control").is_none());
}
