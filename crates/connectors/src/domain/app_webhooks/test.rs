use hmac::{Hmac, Mac};
use serde_json::json;
use sha2::Sha256;

use super::*;

const SECRET: &str = "whsec_test_secret";
const BODY: &[u8] = br#"{"id":"evt_1","type":"charge.succeeded","created":1765450000,"data":{"object":{"id":"ch_1","description":"Order 42"}}}"#;

fn sign(secret: &str, timestamp: i64, body: &[u8]) -> String {
    let mut mac = Hmac::<Sha256>::new_from_slice(secret.as_bytes()).unwrap();
    mac.update(format!("{timestamp}.").as_bytes());
    mac.update(body);
    hex::encode(mac.finalize().into_bytes())
}

#[test]
fn only_a_fresh_delivery_signed_with_the_endpoint_secret_is_trusted() {
    let now = 1_765_450_000;
    let good = format!("t={now},v1={}", sign(SECRET, now, BODY));
    assert!(stripe_signature_valid(&good, BODY, SECRET, now));
    // One of several v1 signatures may match, as while a secret rolls.
    let rolling = format!(
        "t={now},v1={},v1={}",
        sign("whsec_old", now, BODY),
        sign(SECRET, now, BODY)
    );
    assert!(stripe_signature_valid(&rolling, BODY, SECRET, now));

    // Another secret, a changed body, an old delivery, or no signature.
    let other = format!("t={now},v1={}", sign("whsec_other", now, BODY));
    assert!(!stripe_signature_valid(&other, BODY, SECRET, now));
    assert!(!stripe_signature_valid(
        &good,
        b"{\"id\":\"evt_2\"}",
        SECRET,
        now
    ));
    assert!(!stripe_signature_valid(
        &good,
        BODY,
        SECRET,
        now + STRIPE_TOLERANCE_SECONDS + 1
    ));
    assert!(!stripe_signature_valid(
        &format!("t={now}"),
        BODY,
        SECRET,
        now
    ));
    assert!(!stripe_signature_valid("", BODY, SECRET, now));
}

#[test]
fn a_stripe_event_reads_as_its_type_about_its_object() {
    let event = stripe_event(BODY).unwrap();
    assert_eq!(event.delivery_id, "evt_1");
    assert_eq!(event.kind, "charge.succeeded");
    assert_eq!(event.item_id, "ch_1");
    assert_eq!(event.title.as_deref(), Some("Order 42"));
    assert!(stripe_event(b"not json").is_none());
    assert!(stripe_event(br#"{"id":"evt_1","type":"x"}"#).is_none());
}

#[test]
fn registration_follows_the_write_tools_schema_and_reads_back_the_secret() {
    let operation_style = json!({ "properties": {
        "stripe_api_operation_id": {}, "parameters": {}, "confirm": {},
    } });
    let arguments = stripe_register_arguments(&operation_style, "https://api.example.com/hook");
    assert_eq!(arguments["stripe_api_operation_id"], "PostWebhookEndpoints");
    assert_eq!(arguments["confirm"], true);
    assert_eq!(
        arguments["parameters"]["url"],
        "https://api.example.com/hook"
    );
    let plain = stripe_register_arguments(&json!({ "properties": { "parameters": {} } }), "u");
    assert!(!plain.contains_key("stripe_api_operation_id"));

    let output =
        json!({ "result": { "object": "webhook_endpoint", "id": "we_1", "secret": "whsec_abc" } });
    assert_eq!(
        registered_endpoint(&output),
        Some(("we_1".to_owned(), "whsec_abc".to_owned()))
    );
    assert_eq!(registered_endpoint(&json!({ "id": "we_1" })), None);
}

#[test]
fn listing_prefers_the_apps_own_tool_and_only_fillable_ones() {
    let any = json!({ "type": "object" });
    let needs_team = json!({ "type": "object", "required": ["teamId"] });
    let needs_query = json!({ "type": "object", "required": ["query"] });
    let tools = vec![
        ("Linear", "get_issue", any.clone()),
        ("Linear", "list_teams", any.clone()),
        ("Linear", "list_issues", any.clone()),
    ];
    let (server, tool, arguments) = listing_tool("linear", &tools).unwrap();
    assert_eq!((server, tool), ("Linear", "list_issues"));
    assert!(arguments.is_empty());

    // An unknown app falls back to any tool that lists and needs nothing.
    let tools = vec![
        ("Acme", "list_projects", needs_team.clone()),
        ("Acme", "list_tickets", any.clone()),
    ];
    assert_eq!(listing_tool("acme", &tools).unwrap().1, "list_tickets");

    // A required query is filled with an empty one; anything else is not.
    let tools = vec![("Notion", "notion-search", needs_query)];
    let (_, _, arguments) = listing_tool("notion", &tools).unwrap();
    assert_eq!(arguments["query"], "");
    assert!(listing_tool("acme", &[("Acme", "list_x", needs_team)]).is_none());
}

#[test]
fn a_tools_output_is_its_structured_content_or_json_text() {
    use rmcp::model::{CallToolResult, ContentBlock as Content};
    let structured = CallToolResult::structured(json!({ "issues": [] }));
    assert_eq!(output_value(structured), Some(json!({ "issues": [] })));
    let text = CallToolResult::success(vec![Content::text(r#"[{"id":"a"}]"#)]);
    assert_eq!(output_value(text), Some(json!([{ "id": "a" }])));
    assert_eq!(
        output_value(CallToolResult::success(vec![Content::text("hello")])),
        None
    );
    assert_eq!(
        output_value(CallToolResult::error(vec![Content::text("[]")])),
        None
    );
}

#[test]
fn a_crafted_timestamp_never_overflows_the_tolerance_check() {
    let header = format!("t={},v1=00", i64::MIN);
    assert!(!stripe_signature_valid(&header, BODY, SECRET, i64::MAX));
}

#[test]
fn the_webhook_asks_only_for_the_events_routines_can_watch() {
    let arguments = stripe_register_arguments(&json!({}), "u");
    let events: Vec<&str> = arguments["parameters"]["enabled_events"]
        .as_array()
        .unwrap()
        .iter()
        .map(|event| event.as_str().unwrap())
        .collect();
    assert_eq!(events, STRIPE_EVENTS);
    assert!(!events.contains(&"*"));
}

mod service {
    use std::collections::HashMap;
    use std::sync::Mutex;

    use quewd_user_id::cowlike::CowLike;
    use rmcp::model::{CallToolResult, ContentBlock as Content};

    use super::*;

    fn owner() -> MacroUserIdStr<'static> {
        MacroUserIdStr::parse_from_str("macro|stripe@example.com")
            .unwrap()
            .into_owned()
    }

    /// Endpoints and deliveries in memory; `fail_complete` makes keeping the
    /// vendor's answer fail.
    #[derive(Default)]
    struct Store {
        endpoints: Mutex<HashMap<Uuid, (WebhookEndpoint, Option<String>)>>,
        deliveries: Mutex<Vec<(Uuid, PushedEvent)>>,
        fail_complete: bool,
    }

    impl AppWebhookStore for Store {
        async fn registered(
            &self,
            owner: &MacroUserIdStr<'static>,
            app: &str,
        ) -> Result<bool, Report> {
            Ok(self
                .endpoints
                .lock()
                .unwrap()
                .values()
                .any(|(endpoint, _)| endpoint.owner == *owner && endpoint.app == app))
        }
        async fn reserve(&self, endpoint: &WebhookEndpoint) -> Result<bool, Report> {
            let mut endpoints = self.endpoints.lock().unwrap();
            if endpoints
                .values()
                .any(|(kept, _)| kept.owner == endpoint.owner && kept.app == endpoint.app)
            {
                return Ok(false);
            }
            endpoints.insert(endpoint.id, (endpoint.clone(), None));
            Ok(true)
        }
        async fn complete(
            &self,
            endpoint: &WebhookEndpoint,
            vendor: Option<&str>,
        ) -> Result<(), Report> {
            if self.fail_complete {
                return Err(rootcause::report!("database down"));
            }
            if let Some(kept) = self.endpoints.lock().unwrap().get_mut(&endpoint.id) {
                *kept = (endpoint.clone(), vendor.map(str::to_owned));
            }
            Ok(())
        }
        async fn endpoints(&self) -> Result<Vec<(WebhookEndpoint, Option<String>)>, Report> {
            Ok(self.endpoints.lock().unwrap().values().cloned().collect())
        }
        async fn remove(&self, id: Uuid) -> Result<(), Report> {
            self.endpoints.lock().unwrap().remove(&id);
            Ok(())
        }
        async fn find(&self, id: Uuid) -> Result<Option<WebhookEndpoint>, Report> {
            Ok(self
                .endpoints
                .lock()
                .unwrap()
                .get(&id)
                .map(|(endpoint, _)| endpoint.clone()))
        }
        async fn receive(&self, endpoint_id: Uuid, event: &PushedEvent) -> Result<bool, Report> {
            let mut deliveries = self.deliveries.lock().unwrap();
            if deliveries
                .iter()
                .any(|(id, kept)| *id == endpoint_id && kept.delivery_id == event.delivery_id)
            {
                return Ok(false);
            }
            deliveries.push((endpoint_id, event.clone()));
            Ok(true)
        }
        async fn pending(&self, _: i64) -> Result<Vec<PendingDelivery>, Report> {
            Ok(Vec::new())
        }
        async fn admitted(&self, _: Uuid, _: &str) -> Result<(), Report> {
            Ok(())
        }
        async fn failed(&self, _: Uuid, _: &str) -> Result<(), Report> {
            Ok(())
        }
        async fn purge(&self) -> Result<u64, Report> {
            Ok(0)
        }
    }

    /// Stripe's MCP tools: every write call is recorded and answered with
    /// `answer`.
    struct Tools {
        calls: Arc<Mutex<Vec<Map<String, Value>>>>,
        answer: CallToolResult,
    }

    impl AppToolSet for Tools {
        fn tools(&self) -> Vec<(&str, &str, Value)> {
            vec![(
                "Stripe",
                "stripe_api_write",
                json!({ "properties": {
                "stripe_api_operation_id": {}, "parameters": {}, "confirm": {},
            } }),
            )]
        }
        async fn call(
            &self,
            _: &str,
            _: &str,
            arguments: Map<String, Value>,
        ) -> Result<CallToolResult, Report> {
            self.calls.lock().unwrap().push(arguments);
            Ok(self.answer.clone())
        }
    }

    #[derive(Clone, Copy, PartialEq)]
    enum Reach {
        Connected,
        Unreachable,
        Gone,
    }

    struct Apps {
        calls: Arc<Mutex<Vec<Map<String, Value>>>>,
        answer: CallToolResult,
        reach: Mutex<Reach>,
    }

    impl Apps {
        fn answering(answer: CallToolResult) -> Self {
            Self {
                calls: Arc::default(),
                answer,
                reach: Mutex::new(Reach::Connected),
            }
        }
        fn operations(&self) -> Vec<String> {
            self.calls
                .lock()
                .unwrap()
                .iter()
                .map(|call| call["stripe_api_operation_id"].as_str().unwrap().to_owned())
                .collect()
        }
    }

    impl AppToolAccess for Apps {
        type Tools = Tools;
        async fn open(
            &self,
            _: &MacroUserIdStr<'static>,
            _: &str,
        ) -> Result<AppReach<Tools>, Report> {
            Ok(match *self.reach.lock().unwrap() {
                Reach::Gone => AppReach::NotConnected,
                Reach::Unreachable => AppReach::Unreachable,
                Reach::Connected => AppReach::Tools(Tools {
                    calls: Arc::clone(&self.calls),
                    answer: self.answer.clone(),
                }),
            })
        }
    }

    fn created() -> CallToolResult {
        CallToolResult::success(vec![Content::text(
            r#"{"object":"webhook_endpoint","id":"we_1","secret":"whsec_abc"}"#,
        )])
    }

    #[tokio::test]
    async fn stripe_is_asked_for_a_webhook_once_whatever_its_answer() {
        // An answer that is not JSON, then a store that fails to keep it:
        // either way the endpoint Stripe made is the only one.
        for (answer, fail_complete) in [
            (
                CallToolResult::success(vec![Content::text("Created webhook endpoint")]),
                false,
            ),
            (created(), true),
        ] {
            let apps = Arc::new(Apps::answering(answer));
            let store = Store {
                fail_complete,
                ..Store::default()
            };
            let webhooks = AppWebhooks::new(store, Arc::clone(&apps), "https://api.example.com");
            for _ in 0..3 {
                let _ = webhooks.ensure(&owner(), STRIPE).await;
            }
            assert_eq!(apps.operations(), vec!["PostWebhookEndpoints"]);
        }
    }

    #[tokio::test]
    async fn a_refused_registration_is_tried_again_later() {
        let apps = Arc::new(Apps::answering(CallToolResult::error(vec![Content::text(
            "no",
        )])));
        let webhooks = AppWebhooks::new(Store::default(), Arc::clone(&apps), "https://api");
        assert!(webhooks.ensure(&owner(), STRIPE).await.is_err());
        assert!(webhooks.ensure(&owner(), STRIPE).await.is_err());
        assert_eq!(apps.operations().len(), 2);
    }

    #[tokio::test]
    async fn only_a_signed_delivery_to_a_stripe_endpoint_with_a_secret_is_kept() {
        let apps = Arc::new(Apps::answering(created()));
        let webhooks = AppWebhooks::new(Store::default(), Arc::clone(&apps), "https://api");
        assert!(webhooks.ensure(&owner(), STRIPE).await.unwrap());
        let (endpoint, _) = webhooks.store.endpoints().await.unwrap().remove(0);
        let now = 1_765_450_000;
        let signed = |secret: &str| format!("t={now},v1={}", sign(secret, now, BODY));
        let deliver = |id, signature: Option<String>| {
            let webhooks = &webhooks;
            async move {
                webhooks
                    .deliver(id, signature.as_deref(), BODY, now)
                    .await
                    .unwrap()
            }
        };

        assert_eq!(
            deliver(endpoint.id, Some(signed("whsec_abc"))).await,
            Delivery::Accepted
        );
        assert_eq!(
            deliver(endpoint.id, Some(signed("whsec_abc"))).await,
            Delivery::Duplicate
        );
        assert_eq!(
            deliver(endpoint.id, Some(signed("whsec_other"))).await,
            Delivery::Refused
        );
        assert_eq!(deliver(endpoint.id, None).await, Delivery::Refused);
        assert_eq!(
            deliver(Uuid::from_u128(9), Some(signed("whsec_abc"))).await,
            Delivery::Refused
        );

        // An endpoint Stripe gave no secret for, and one for another app.
        for (secret, app) in [(None, STRIPE), (Some("whsec_abc"), "linear")] {
            let other = WebhookEndpoint {
                id: quewd_uuid::generate_uuid_v7(),
                owner: MacroUserIdStr::parse_from_str(&format!(
                    "macro|{app}-{}@example.com",
                    secret.is_some()
                ))
                .unwrap()
                .into_owned(),
                app: app.to_owned(),
                secret: secret.map(str::to_owned),
            };
            webhooks.store.reserve(&other).await.unwrap();
            webhooks.store.complete(&other, Some("we_2")).await.unwrap();
            assert_eq!(
                deliver(other.id, Some(signed("whsec_abc"))).await,
                Delivery::Refused
            );
        }
        assert_eq!(webhooks.store.deliveries.lock().unwrap().len(), 1);
    }

    #[tokio::test]
    async fn an_unwatched_or_disconnected_webhook_is_deleted() {
        let apps = Arc::new(Apps::answering(created()));
        let webhooks = AppWebhooks::new(Store::default(), Arc::clone(&apps), "https://api");
        assert!(webhooks.ensure(&owner(), STRIPE).await.unwrap());
        let watched = vec![(owner(), STRIPE.to_owned())];

        // Watched and connected: kept.
        assert_eq!(webhooks.retire(&watched).await.unwrap(), 0);
        // Not watched, but Stripe cannot be reached: kept to delete later.
        *apps.reach.lock().unwrap() = Reach::Unreachable;
        assert_eq!(webhooks.retire(&[]).await.unwrap(), 0);
        // Not watched: deleted at Stripe, then here.
        *apps.reach.lock().unwrap() = Reach::Connected;
        assert_eq!(webhooks.retire(&[]).await.unwrap(), 1);
        assert_eq!(
            apps.operations(),
            vec![
                "PostWebhookEndpoints",
                "DeleteWebhookEndpointsWebhookEndpoint"
            ]
        );
        assert_eq!(
            apps.calls.lock().unwrap()[1]["parameters"]["webhook_endpoint"],
            "we_1"
        );
        assert!(!webhooks.store.registered(&owner(), STRIPE).await.unwrap());

        // The connection removed: forgotten here though still watched.
        assert!(webhooks.ensure(&owner(), STRIPE).await.unwrap());
        *apps.reach.lock().unwrap() = Reach::Gone;
        assert_eq!(webhooks.retire(&watched).await.unwrap(), 1);
        assert!(!webhooks.store.registered(&owner(), STRIPE).await.unwrap());
    }
}
