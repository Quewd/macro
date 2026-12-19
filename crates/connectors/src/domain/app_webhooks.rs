//! Vendor webhooks registered for one user through their own connection,
//! so their app's events start routines as they happen. Stripe only, for
//! now: its MCP server can register a webhook endpoint. The others are
//! polled (see `scheduled_action::domain::app_polling`) until Quewd has its
//! own app with each vendor.

use std::future::Future;
use std::sync::Arc;

use hmac::{Hmac, Mac};
use mcp_toolset::CallToolResultExt;
use quewd_user_id::user_id::MacroUserIdStr;
use quewd_uuid::Uuid;
use rmcp::model::CallToolResult;
use rootcause::Report;
use serde_json::{Map, Value};
use sha2::Sha256;
use subtle::ConstantTimeEq;

use crate::domain::models::{ConnectorId, ConnectorKey, Sought, UserMcpTools};
use crate::domain::service::McpConnectionsService;

#[cfg(test)]
mod test;

/// How old a signed delivery may be, in seconds, as Stripe's libraries allow.
pub const STRIPE_TOLERANCE_SECONDS: i64 = 300;

/// Whether `header` (`Stripe-Signature`: `t=<unix>,v1=<hex>,...`) signs
/// `body` with `secret` (the endpoint's `whsec_...`), at most
/// [`STRIPE_TOLERANCE_SECONDS`] from `now`. Any `v1` may match: Stripe signs
/// with every live secret while one rolls.
pub fn stripe_signature_valid(header: &str, body: &[u8], secret: &str, now: i64) -> bool {
    let mut timestamp = None;
    let mut signatures = Vec::new();
    for part in header.split(',') {
        match part.trim().split_once('=') {
            Some(("t", value)) => timestamp = value.parse::<i64>().ok(),
            Some(("v1", value)) => {
                if let Ok(bytes) = hex::decode(value) {
                    signatures.push(bytes);
                }
            }
            _ => {}
        }
    }
    let Some(timestamp) = timestamp else {
        return false;
    };
    if now.abs_diff(timestamp) > STRIPE_TOLERANCE_SECONDS.unsigned_abs() || signatures.is_empty() {
        return false;
    }
    let Ok(mut mac) = Hmac::<Sha256>::new_from_slice(secret.as_bytes()) else {
        return false;
    };
    mac.update(timestamp.to_string().as_bytes());
    mac.update(b".");
    mac.update(body);
    let expected = mac.finalize().into_bytes();
    signatures
        .iter()
        .any(|signature| bool::from(signature.as_slice().ct_eq(&expected[..])))
}

/// An event a vendor pushed, read from its body.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PushedEvent {
    /// The vendor's id for this delivery; a retry repeats it.
    pub delivery_id: String,
    /// The vendor's event type, such as `charge.succeeded`.
    pub kind: String,
    /// The object it is about.
    pub item_id: String,
    /// The object's name or description, when it has one.
    pub title: Option<String>,
    /// When the event happened, as the vendor wrote it.
    pub updated_at: Option<String>,
    /// The object itself, when small enough to keep.
    pub payload: Option<Value>,
}

/// A Stripe event body: `{id, type, created, data: {object: {id, ...}}}`.
pub fn stripe_event(body: &[u8]) -> Option<PushedEvent> {
    let event: Value = serde_json::from_slice(body).ok()?;
    let object = event.pointer("/data/object")?;
    let text = |value: Option<&Value>| value.and_then(Value::as_str).map(str::to_owned);
    Some(PushedEvent {
        delivery_id: text(event.get("id"))?,
        kind: text(event.get("type"))?.to_ascii_lowercase(),
        item_id: text(object.get("id"))?,
        title: text(object.get("description")).or_else(|| text(object.get("name"))),
        updated_at: event.get("created").map(Value::to_string),
        payload: Some(object.clone()),
    })
}

/// The arguments for Stripe MCP's write tool that create an endpoint for
/// `url`, in the shape its input schema asks for: `operation` style
/// (`stripe_api_operation_id` + `parameters`) when it names that field,
/// else plain `parameters`.
pub fn stripe_register_arguments(schema: &Value, url: &str) -> serde_json::Map<String, Value> {
    let parameters = serde_json::json!({ "url": url, "enabled_events": STRIPE_EVENTS, "description": "Quewd routines" });
    let properties = schema.get("properties");
    let has = |field: &str| properties.and_then(|p| p.get(field)).is_some();
    let mut arguments = serde_json::Map::new();
    if has("stripe_api_operation_id") {
        arguments.insert(
            "stripe_api_operation_id".into(),
            "PostWebhookEndpoints".into(),
        );
    }
    if has("confirm") {
        arguments.insert("confirm".into(), Value::Bool(true));
    }
    arguments.insert("parameters".into(), parameters);
    arguments
}

/// The new endpoint's id and signing secret from the write tool's output,
/// wherever it nests them. `None` when the output carries no `whsec_`.
pub fn registered_endpoint(output: &Value) -> Option<(String, String)> {
    match output {
        Value::Object(fields) => {
            let secret = fields.get("secret").and_then(Value::as_str);
            let id = fields.get("id").and_then(Value::as_str);
            if let (Some(id), Some(secret)) = (id, secret)
                && secret.starts_with("whsec_")
            {
                return Some((id.to_owned(), secret.to_owned()));
            }
            fields.values().find_map(registered_endpoint)
        }
        Value::Array(entries) => entries.iter().find_map(registered_endpoint),
        _ => None,
    }
}

/// The app whose MCP server can register a webhook for its user.
pub const STRIPE: &str = "stripe";
/// The Stripe events routines can watch, and the only ones its webhook asks
/// for. `scheduled_action`'s app selector allows exactly these for Stripe.
pub const STRIPE_EVENTS: &[&str] = &[
    "charge.dispute.created",
    "charge.failed",
    "charge.refunded",
    "charge.succeeded",
    "checkout.session.completed",
    "customer.created",
    "customer.subscription.created",
    "customer.subscription.deleted",
    "customer.subscription.updated",
    "invoice.paid",
    "invoice.payment_failed",
    "payment_intent.payment_failed",
    "payment_intent.succeeded",
    "payout.paid",
];
/// The route vendors deliver to; `{endpoint_id}` is ours.
pub const WEBHOOK_PATH: &str = "/connectors/webhooks/{endpoint_id}";
/// Stripe MCP's tool that calls any write endpoint of Stripe's API.
const STRIPE_WRITE_TOOL: &str = "stripe_api_write";

/// Tools that list an app's recent items, preferred in this order. Apps not
/// named here use the first tool whose name says it lists.
const LISTING_TOOLS: &[(&str, &[&str])] = &[
    ("linear", &["list_issues", "list_my_issues"]),
    ("notion", &["notion-search", "search"]),
    (
        "calendly",
        &[
            "meetings-list_events",
            "list_events",
            "list_scheduled_events",
        ],
    ),
    ("trello", &["list_cards", "get_cards", "search"]),
    (
        "asana",
        &["asana_search_tasks", "asana_list_tasks", "list_tasks"],
    ),
    ("jira", &["searchJiraIssuesUsingJql", "search_issues"]),
    ("clickup", &["clickup_search", "list_tasks"]),
];

/// The arguments a tool needs that a listing can fill without knowing the
/// user's data: an empty `query`. `None` when it needs anything else.
fn fillable_arguments(schema: &Value) -> Option<Map<String, Value>> {
    let required = schema
        .get("required")
        .and_then(Value::as_array)
        .cloned()
        .unwrap_or_default();
    let mut arguments = Map::new();
    for field in required {
        match field.as_str()? {
            "query" => {
                arguments.insert("query".into(), Value::String(String::new()));
            }
            _ => return None,
        }
    }
    Some(arguments)
}

/// The tool (server, name, arguments) that lists `app`'s recent items among
/// `tools`, if any: a preferred one for the app, else any whose name says it
/// lists. Only tools whose required arguments can be filled are chosen.
pub fn listing_tool<'a>(
    app: &str,
    tools: &[(&'a str, &'a str, Value)],
) -> Option<(&'a str, &'a str, Map<String, Value>)> {
    let usable = |name: &str| {
        tools
            .iter()
            .find(|(_, tool, _)| *tool == name)
            .and_then(|(server, tool, schema)| {
                fillable_arguments(schema).map(|arguments| (*server, *tool, arguments))
            })
    };
    let preferred = LISTING_TOOLS
        .iter()
        .find(|(slug, _)| *slug == app)
        .and_then(|(_, names)| names.iter().find_map(|name| usable(name)));
    preferred.or_else(|| {
        tools
            .iter()
            .filter(|(_, tool, _)| {
                let tool = tool.to_ascii_lowercase();
                tool.starts_with("list") || tool.contains("_list") || tool.contains("-list")
            })
            .find_map(|(_, tool, _)| usable(tool))
    })
}

/// A tool's output as JSON: its structured content, else its text read as
/// JSON. `None` for an error result, or text that is not JSON.
pub fn output_value(result: CallToolResult) -> Option<Value> {
    if result.is_error == Some(true) {
        return None;
    }
    if let Some(structured) = result.structured_content.clone() {
        return Some(structured);
    }
    serde_json::from_str(result.text_content().trim()).ok()
}

/// How far `owner`'s connection to an app reaches.
pub enum AppReach<T> {
    /// They have no connection to it (never made, or removed).
    NotConnected,
    /// They have one, but its server could not be reached now.
    Unreachable,
    /// Its tools.
    Tools(T),
}

/// One owner's tools for one app.
pub trait AppToolSet: Send + Sync {
    /// Each tool's server, its own name and its input schema.
    fn tools(&self) -> Vec<(&str, &str, Value)>;

    /// Call one tool by its server and its own name.
    fn call(
        &self,
        server: &str,
        tool: &str,
        arguments: Map<String, Value>,
    ) -> impl Future<Output = Result<CallToolResult, Report>> + Send;
}

impl AppToolSet for UserMcpTools {
    fn tools(&self) -> Vec<(&str, &str, Value)> {
        UserMcpTools::tools(self)
    }

    async fn call(
        &self,
        server: &str,
        tool: &str,
        arguments: Map<String, Value>,
    ) -> Result<CallToolResult, Report> {
        UserMcpTools::call(self, server, tool, arguments)
            .await
            .map_err(|error| rootcause::report!("{tool} failed: {error}"))
    }
}

/// Opens an owner's tools for one app, through their own connection.
pub trait AppToolAccess: Send + Sync + 'static {
    /// The tools of one connection.
    type Tools: AppToolSet;

    /// `owner`'s tools for `app`.
    fn open(
        &self,
        owner: &MacroUserIdStr<'static>,
        app: &str,
    ) -> impl Future<Output = Result<AppReach<Self::Tools>, Report>> + Send;
}

impl<C: McpConnectionsService> AppToolAccess for C {
    type Tools = UserMcpTools;

    async fn open(
        &self,
        owner: &MacroUserIdStr<'static>,
        app: &str,
    ) -> Result<AppReach<UserMcpTools>, Report> {
        let Ok(id) = ConnectorId::parse(app) else {
            return Ok(AppReach::NotConnected);
        };
        let connections = self
            .connections_to(owner, Sought::App(&id))
            .await
            .map_err(|error| rootcause::report!("could not read the connections: {error}"))?;
        let key = ConnectorKey::App(id);
        let handles: Vec<_> = connections
            .handles()
            .filter(|handle| *handle.key() == key)
            .cloned()
            .collect();
        if handles.is_empty() {
            return Ok(AppReach::NotConnected);
        }
        let tools = self.toolset(&handles).await;
        Ok(if tools.is_empty() {
            AppReach::Unreachable
        } else {
            AppReach::Tools(tools)
        })
    }
}

/// `app`'s recent items, as its listing tool returns them through
/// `owner`'s own connection. `None` without a reachable connection or a
/// listing tool.
pub async fn list_items<A: AppToolAccess>(
    apps: &A,
    owner: &MacroUserIdStr<'static>,
    app: &str,
) -> Result<Option<Value>, Report> {
    let AppReach::Tools(tools) = apps.open(owner, app).await? else {
        return Ok(None);
    };
    let catalog = tools.tools();
    let Some((server, tool, arguments)) = listing_tool(app, &catalog) else {
        tracing::info!(%app, "the app has no tool that lists; it cannot trigger routines");
        return Ok(None);
    };
    let (server, tool) = (server.to_owned(), tool.to_owned());
    let result = tools.call(&server, &tool, arguments).await?;
    Ok(output_value(result))
}

/// A webhook endpoint registered for one owner's app.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct WebhookEndpoint {
    /// Ours; the last segment of the delivery URL.
    pub id: Uuid,
    /// Whose connection registered it.
    pub owner: MacroUserIdStr<'static>,
    /// The app's slug, such as `stripe`.
    pub app: String,
    /// The signing secret; `None` when the vendor's tool gave none back.
    pub secret: Option<String>,
}

/// A verified delivery routine admission has not taken yet.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PendingDelivery {
    /// The endpoint it came to.
    pub endpoint_id: Uuid,
    /// The routine event id it was given when it arrived (a UUIDv7).
    pub event_id: Uuid,
    /// The endpoint's owner, the only one whose routines see it.
    pub owner: MacroUserIdStr<'static>,
    /// The app's slug.
    pub app: String,
    /// What happened.
    pub event: PushedEvent,
}

/// Where registered endpoints and verified deliveries are kept.
pub trait AppWebhookStore: Send + Sync + 'static {
    /// Whether `owner`'s `app` has an endpoint, registered or being
    /// registered.
    fn registered(
        &self,
        owner: &MacroUserIdStr<'static>,
        app: &str,
    ) -> impl Future<Output = Result<bool, Report>> + Send;

    /// Keep `endpoint` before asking the vendor for it, so a failure after
    /// the vendor made it never makes a second. `false` when `owner`'s app
    /// has one already (another replica's).
    fn reserve(
        &self,
        endpoint: &WebhookEndpoint,
    ) -> impl Future<Output = Result<bool, Report>> + Send;

    /// The vendor made the endpoint: keep its id and signing secret.
    fn complete(
        &self,
        endpoint: &WebhookEndpoint,
        vendor_endpoint_id: Option<&str>,
    ) -> impl Future<Output = Result<(), Report>> + Send;

    /// Every endpoint, with the vendor's id for it when known.
    fn endpoints(
        &self,
    ) -> impl Future<Output = Result<Vec<(WebhookEndpoint, Option<String>)>, Report>> + Send;

    /// Forget endpoint `id` and its deliveries.
    fn remove(&self, id: Uuid) -> impl Future<Output = Result<(), Report>> + Send;

    /// The endpoint with our id `id`.
    fn find(
        &self,
        id: Uuid,
    ) -> impl Future<Output = Result<Option<WebhookEndpoint>, Report>> + Send;

    /// Keep a verified delivery; `false` when it was kept before.
    fn receive(
        &self,
        endpoint_id: Uuid,
        event: &PushedEvent,
    ) -> impl Future<Output = Result<bool, Report>> + Send;

    /// Deliveries admission has not taken and that are due, oldest first.
    fn pending(
        &self,
        limit: i64,
    ) -> impl Future<Output = Result<Vec<PendingDelivery>, Report>> + Send;

    /// Admission took this delivery.
    fn admitted(
        &self,
        endpoint_id: Uuid,
        delivery_id: &str,
    ) -> impl Future<Output = Result<(), Report>> + Send;

    /// Admission failed for this delivery: try it later, backing off, so it
    /// never holds up the ones behind it.
    fn failed(
        &self,
        endpoint_id: Uuid,
        delivery_id: &str,
    ) -> impl Future<Output = Result<(), Report>> + Send;

    /// Forget deliveries received more than [`DELIVERY_RETENTION_DAYS`] ago.
    fn purge(&self) -> impl Future<Output = Result<u64, Report>> + Send;
}

/// How long a delivery, with the customer data it carries, is kept.
pub const DELIVERY_RETENTION_DAYS: i32 = 30;

/// What became of a delivery.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Delivery {
    /// Verified and kept for admission.
    Accepted,
    /// Verified, and kept before: a retry.
    Duplicate,
    /// Not ours, not signed by the endpoint's secret, or not an event.
    Refused,
}

/// Registers webhooks through users' connections and takes their deliveries.
pub struct AppWebhooks<St, C> {
    store: St,
    connectors: Arc<C>,
    public_url: String,
}

impl<St: AppWebhookStore, C: AppToolAccess> AppWebhooks<St, C> {
    /// Deliveries go to `public_url` + [`WEBHOOK_PATH`].
    pub fn new(store: St, connectors: Arc<C>, public_url: &str) -> Self {
        Self {
            store,
            connectors,
            public_url: public_url.trim_end_matches('/').to_owned(),
        }
    }

    /// Make sure `owner`'s `app` pushes its events here. `true` when it has
    /// an endpoint (registered now or before); `false` when the app cannot
    /// push or the owner's connection cannot register one now. The endpoint
    /// is kept before the vendor is asked, so it is asked at most once
    /// unless the call itself fails.
    pub async fn ensure(&self, owner: &MacroUserIdStr<'static>, app: &str) -> Result<bool, Report> {
        if app != STRIPE {
            return Ok(false);
        }
        if self.store.registered(owner, app).await? {
            return Ok(true);
        }
        let AppReach::Tools(tools) = self.connectors.open(owner, app).await? else {
            return Ok(false);
        };
        let catalog = tools.tools();
        let Some((server, _, schema)) = catalog
            .iter()
            .find(|(_, tool, _)| *tool == STRIPE_WRITE_TOOL)
        else {
            tracing::warn!("Stripe's MCP server has no {STRIPE_WRITE_TOOL} tool; it cannot push");
            return Ok(false);
        };
        let mut endpoint = WebhookEndpoint {
            id: quewd_uuid::generate_uuid_v7(),
            owner: owner.clone(),
            app: app.to_owned(),
            secret: None,
        };
        if !self.store.reserve(&endpoint).await? {
            return Ok(true);
        }
        let url = format!(
            "{}{}",
            self.public_url,
            WEBHOOK_PATH.replace("{endpoint_id}", &endpoint.id.to_string())
        );
        let arguments = stripe_register_arguments(schema, &url);
        let server = (*server).to_owned();
        let result = match tools.call(&server, STRIPE_WRITE_TOOL, arguments).await {
            Ok(result) if result.is_error != Some(true) => result,
            failed => {
                // Stripe made nothing: give the place back for a later try.
                self.store.remove(endpoint.id).await?;
                return Err(match failed {
                    Err(error) => {
                        rootcause::report!("registering the Stripe webhook failed: {error:?}")
                    }
                    Ok(_) => rootcause::report!("Stripe refused the webhook endpoint"),
                });
            }
        };
        // Any answer that is not an error made an endpoint: it stays
        // registered whatever the answer says.
        let output = output_value(result);
        let vendor_id = match output.as_ref().and_then(registered_endpoint) {
            Some((vendor_id, secret)) => {
                endpoint.secret = Some(secret);
                Some(vendor_id)
            }
            None => {
                tracing::warn!(
                    "Stripe's MCP server made a webhook endpoint without returning its secret; its deliveries are refused"
                );
                output.as_ref().and_then(endpoint_id_in)
            }
        };
        self.store.complete(&endpoint, vendor_id.as_deref()).await?;
        Ok(true)
    }

    /// Remove the endpoints no enabled routine watches any more, and those
    /// whose owner removed the connection. While the connection works, the
    /// vendor's endpoint is deleted first; one that cannot be deleted now
    /// stays to be tried next time. How many were removed.
    pub async fn retire(
        &self,
        watched: &[(MacroUserIdStr<'static>, String)],
    ) -> Result<usize, Report> {
        let mut removed = 0;
        for (endpoint, vendor_id) in self.store.endpoints().await? {
            let is_watched = watched
                .iter()
                .any(|(owner, app)| *owner == endpoint.owner && *app == endpoint.app);
            let reach = match self.connectors.open(&endpoint.owner, &endpoint.app).await {
                Ok(reach) => reach,
                Err(error) => {
                    tracing::warn!(error = ?error, "could not read a webhook owner's connection");
                    continue;
                }
            };
            match reach {
                AppReach::NotConnected => {}
                AppReach::Unreachable => continue,
                AppReach::Tools(_) if is_watched => continue,
                AppReach::Tools(tools) => {
                    if let Some(vendor_id) = vendor_id
                        && let Err(error) = delete_stripe_endpoint(&tools, &vendor_id).await
                    {
                        tracing::warn!(error = ?error, "deleting a Stripe webhook failed; trying again later");
                        continue;
                    }
                }
            }
            self.store.remove(endpoint.id).await?;
            removed += 1;
        }
        Ok(removed)
    }

    /// What routines' polling reads for `owner`'s `app`: its recent items
    /// through their connection, or `None` for an app that pushes instead
    /// (whose webhook this makes sure of) or one that cannot be read.
    pub async fn poll(
        &self,
        owner: &MacroUserIdStr<'static>,
        app: &str,
    ) -> Result<Option<Value>, Report> {
        if app == STRIPE {
            self.ensure(owner, app).await?;
            return Ok(None);
        }
        list_items(self.connectors.as_ref(), owner, app).await
    }

    /// Verify and keep one delivery to endpoint `endpoint_id`.
    pub async fn deliver(
        &self,
        endpoint_id: Uuid,
        signature: Option<&str>,
        body: &[u8],
        now: i64,
    ) -> Result<Delivery, Report> {
        let Some(endpoint) = self.store.find(endpoint_id).await? else {
            return Ok(Delivery::Refused);
        };
        let (Some(secret), Some(signature)) = (endpoint.secret.as_deref(), signature) else {
            return Ok(Delivery::Refused);
        };
        if endpoint.app != STRIPE || !stripe_signature_valid(signature, body, secret, now) {
            return Ok(Delivery::Refused);
        }
        let Some(event) = stripe_event(body) else {
            return Ok(Delivery::Refused);
        };
        Ok(if self.store.receive(endpoint_id, &event).await? {
            Delivery::Accepted
        } else {
            Delivery::Duplicate
        })
    }

    /// Deliveries admission has not taken and that are due, oldest first.
    pub async fn pending(&self, limit: i64) -> Result<Vec<PendingDelivery>, Report> {
        self.store.pending(limit).await
    }

    /// Admission took this delivery.
    pub async fn admitted(&self, endpoint_id: Uuid, delivery_id: &str) -> Result<(), Report> {
        self.store.admitted(endpoint_id, delivery_id).await
    }

    /// Admission failed for this delivery; it is tried again later.
    pub async fn failed(&self, endpoint_id: Uuid, delivery_id: &str) -> Result<(), Report> {
        self.store.failed(endpoint_id, delivery_id).await
    }

    /// Forget deliveries past [`DELIVERY_RETENTION_DAYS`].
    pub async fn purge(&self) -> Result<u64, Report> {
        self.store.purge().await
    }
}

/// The arguments for Stripe MCP's write tool that delete endpoint
/// `vendor_id`.
pub fn stripe_delete_arguments(vendor_id: &str) -> Map<String, Value> {
    let mut arguments = Map::new();
    arguments.insert(
        "stripe_api_operation_id".into(),
        "DeleteWebhookEndpointsWebhookEndpoint".into(),
    );
    arguments.insert("confirm".into(), Value::Bool(true));
    arguments.insert(
        "parameters".into(),
        serde_json::json!({ "webhook_endpoint": vendor_id }),
    );
    arguments
}

async fn delete_stripe_endpoint<T: AppToolSet>(tools: &T, vendor_id: &str) -> Result<(), Report> {
    let catalog = tools.tools();
    let Some((server, _, _)) = catalog
        .iter()
        .find(|(_, tool, _)| *tool == STRIPE_WRITE_TOOL)
    else {
        return Err(rootcause::report!(
            "Stripe's MCP server has no {STRIPE_WRITE_TOOL} tool"
        ));
    };
    let server = (*server).to_owned();
    let result = tools
        .call(
            &server,
            STRIPE_WRITE_TOOL,
            stripe_delete_arguments(vendor_id),
        )
        .await?;
    if result.is_error == Some(true) {
        return Err(rootcause::report!(
            "Stripe refused to delete the webhook endpoint"
        ));
    }
    Ok(())
}

/// A `we_...` id anywhere in a Stripe output.
fn endpoint_id_in(output: &Value) -> Option<String> {
    match output {
        Value::Object(fields) => fields
            .get("id")
            .and_then(Value::as_str)
            .filter(|id| id.starts_with("we_"))
            .map(str::to_owned)
            .or_else(|| fields.values().find_map(endpoint_id_in)),
        Value::Array(entries) => entries.iter().find_map(endpoint_id_in),
        _ => None,
    }
}
