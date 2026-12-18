use std::sync::LazyLock;

use crate::account_link_state::AccountLinkStateKey;
use crate::service::signup_policy::SignupPolicy;
use anyhow::Context;
use database_env_vars::{DatabaseUrl, RedisUri};
use gtm_invite::domain::models::{GtmInviteConfig, PromoCode};
use quewd_auth::InternalApiKey;
pub use quewd_env::Environment;
use quewd_env_var::{env_vars, maybe_env_vars};

// BASE_URL config value. This is validated when creating the config in main.rs
pub static BASE_URL: LazyLock<String> = LazyLock::new(|| {
    BaseUrl::new()
        .expect("BASE_URL must be provided via APP_SECRETS_JSON or env")
        .as_ref()
        .to_string()
});

env_vars! {
    pub struct BaseUrl;
    pub struct FusionAuthApiSecretKey;
    pub struct FusionAuthClientId;
    pub struct FusionAuthClientSecretKey;
    pub struct FusionAuthBaseUrl;
    pub struct FusionAuthOauthRedirectUri;
    pub struct GoogleClientId;
    pub struct GoogleClientSecretKey;
    pub struct StripeSecretKey;
    pub struct ServiceInternalAuthKey;
    pub struct GithubClientId;
    pub struct GithubClientSecret;
    pub struct GithubIdpId;
    /// HMAC-SHA256 key for the signed `state` on account-link OAuth requests:
    /// at least 32 bytes of random data. See `account_link_state`.
    pub struct AccountLinkStateSecret;
    pub struct StripePriceId;
    /// Comma-separated Kafka bootstrap servers for the macro event broker.
    pub struct KafkaBrokers;
    /// KMS key (alias or ARN) that encrypts the sign-ins of the residential
    /// proxies agent teammates' browsers exit through. Its key policy only
    /// allows the `agent-browser-proxy` encryption context.
    pub struct AgentBrowserProxyKmsKeyId;
}

maybe_env_vars! {
    /// Browser-reachable FusionAuth origin used for OAuth authorization redirects.
    pub struct FusionAuthPublicUrl;
    pub struct MicrosoftClientId;
    pub struct MicrosoftClientSecret;
    pub struct MicrosoftTenantId;
    pub struct MicrosoftTokenKmsKeyId;
    /// KMS key that encrypts users' Cursor API keys. Deliberately not the
    /// Microsoft one: sharing it would grant whatever decrypts Cursor keys
    /// access to the key protecting everyone's mailbox credentials.
    ///
    /// Optional *here* only because Pulumi injects it into the task
    /// definition rather than Doppler, and the Doppler config validator
    /// deserializes this struct from Doppler alone — a required field it
    /// cannot see fails CI. The service still refuses to start without it;
    /// see [`Config::cursor_api_key_kms_key_id`], which also reads the
    /// process environment because `MacroConfig` does not fall back to it
    /// when `APP_SECRETS_JSON` is present.
    pub struct CursorApiKeyKmsKeyId;
    /// Dedicated CMK for encrypted Codex OAuth envelopes, injected by infrastructure.
    pub struct CodexOauthKmsKeyId;
    pub struct GaMeasurementId;
    pub struct GaApiSecret;
    pub struct MetaPixelId;
    pub struct MetaAccessToken;
    pub struct MetaTestEventCode;
    pub struct PosthogApiKey;
    pub struct PosthogHost;
    pub struct LoopsApiKey;
    /// JSON array of exact email addresses allowed to sign up in Develop.
    pub struct DevelopmentSignupAllowlistJson;
    /// Stripe promotion code GTM invite links grant at checkout. Defaults to `1MF`.
    pub struct GtmInvitePromoCode;
    /// Hours a GTM invite link stays openable after creation. Defaults to 48.
    pub struct GtmInviteLinkTtlHours;
    /// `true` where a Firecracker computer fleet runs: this service then takes
    /// back the agent teammates of computers released after a failed first
    /// start. Absent means off: no worker runs.
    pub struct ComputersAgentEffects;
    /// Stripe price id of the original $200/month Max seat. Optional so the
    /// service can deploy before a Max price exists in Stripe; with no Max
    /// price, Max checkout and plan changes answer 400. Once
    /// `STRIPE_MAX_MONTHLY_PRICE_ID` is set it is no longer sold, and its
    /// subscribers keep it as a legacy Max price.
    pub struct StripeMaxPriceId;
    /// Stripe price id of the month-to-month Max seat ($220). Replaces
    /// `STRIPE_MAX_PRICE_ID` for new monthly Max seats when set.
    pub struct StripeMaxMonthlyPriceId;
    /// Stripe price id of the annual Max seat ($200/month billed yearly).
    /// Until it is set, annual Max checkout answers 400.
    pub struct StripeMaxYearlyPriceId;
    /// Stripe price id of the month-to-month Business seat ($90). Until it
    /// is set, monthly Business checkout answers 400.
    pub struct StripeBusinessMonthlyPriceId;
    /// Stripe price id of the annual Business seat ($80/month billed
    /// yearly). Until it is set, annual Business checkout answers 400.
    pub struct StripeBusinessYearlyPriceId;
    /// The one account that owns the purchased SFX library and the
    /// teleprompter. Unset: the teleprompter is off for everyone.
    pub struct SfxLibraryOwnerId;
    /// The one account store reviewers sign in with (see
    /// `service::reviewer_login`). Unset: the reviewer sign-in is off.
    pub struct ReviewerLoginEmail;
    /// SHA-256 (hex) of the reviewer account's fixed sign-in code.
    pub struct ReviewerLoginCodeHash;
    /// `true` is the hard switch: the reviewer sign-in is off whatever else is set.
    pub struct ReviewerLoginDisabled;
    /// PayPal REST app client id. With its secret, webhook id and both
    /// Premium plans set, personal plans are paid through PayPal instead of
    /// Stripe; with none of them set, Stripe stays in place.
    pub struct PaypalClientId;
    /// PayPal REST app secret.
    pub struct PaypalClientSecret;
    /// The PayPal webhook id our webhook events are signed for.
    pub struct PaypalWebhookId;
    /// PayPal plan: Premium monthly whose first 30-day cycle is a free trial.
    pub struct PaypalPlanPremiumTrial;
    /// PayPal plan: Premium monthly, billed from day one.
    pub struct PaypalPlanPremiumMonthly;
    /// PayPal plan: Business monthly. Unset: not sold through PayPal.
    pub struct PaypalPlanBusinessMonthly;
    /// PayPal plan: Business annual. Unset: not sold through PayPal.
    pub struct PaypalPlanBusinessYearly;
    /// PayPal plan: Max monthly. Unset: not sold through PayPal.
    pub struct PaypalPlanMaxMonthly;
    /// PayPal plan: Max annual. Unset: not sold through PayPal.
    pub struct PaypalPlanMaxYearly;
    /// `true` turns on in-app purchases through the App Store and Google Play.
    pub struct QuewdIapEnabled;
    /// JSON map of store product id to what it grants (see `StoreProducts`).
    pub struct QuewdIapProducts;
    /// The app's bundle id and Play package name, `com.quewd.mobile`.
    pub struct QuewdIapBundleId;
    /// `true` accepts App Store sandbox and Play test purchases.
    pub struct QuewdIapAllowSandbox;
    /// Comma-separated account ids whose sandbox purchases count (reviewers,
    /// testers); `*` accepts every account. Used only with the sandbox switch.
    pub struct QuewdIapSandboxAccounts;
    /// Google Play service account key file (JSON) that reads purchases.
    pub struct GooglePlayServiceAccountJson;
    /// The audience of the Pub/Sub push subscription's OIDC token.
    pub struct GooglePlayRtdnAudience;
    /// The Pub/Sub push subscription's service account.
    pub struct GooglePlayRtdnPushAccount;
}

/// The configuration parameters for the application.
///
/// These can either be passed on the command line, or pulled from environment variables.
/// The latter is preferred as environment variables are one of the recommended ways to
/// populate the Docker container
///
/// See `.env.sample` in document-storage-service root for details.
#[derive(quewd_config::MacroConfig)]
// #[quewd_config::from_ref_all]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub struct Config {
    /// Admit new Outlook accounts only after the deployment is ready. Reconnect is separate.
    #[macro_config_default(false)]
    pub outlook_connections_enabled: bool,
    /// Admit new iCloud Mail accounts; reconnects ignore it. Off until the
    /// release turns it on.
    #[macro_config_default(false)]
    pub icloud_connections_enabled: bool,
    /// Default-off quota admission and prospective usage counting.
    #[macro_config_default(ai_billing::AiUsageEnforcement::Disabled)]
    pub enable_ai_usage_enforcement: ai_billing::AiUsageEnforcement,
    /// Default-off settlement of usage past allowances: prepaid credit
    /// consumption and Stripe overage collection. This service owns Stripe, so
    /// its policy decides every settlement, however it was requested.
    #[macro_config_default(ai_billing::AiUsageBilling::Disabled)]
    pub enable_ai_usage_billing: ai_billing::AiUsageBilling,
    /// The free plan's hard monthly AI cap, in cents at provider cost.
    /// Mandatory; set in Doppler.
    pub ai_usage_free_included_allowance_cents: ai_billing::IncludedAllowanceCents,
    /// In-plan AI allowance per Premium seat per period, in cents at provider
    /// cost. Mandatory; set in Doppler.
    pub ai_usage_included_allowance_cents: ai_billing::IncludedAllowanceCents,
    /// In-plan AI allowance per Business seat per period, in cents at provider
    /// cost. Mandatory; set in Doppler.
    pub ai_usage_business_included_allowance_cents: ai_billing::IncludedAllowanceCents,
    /// In-plan AI allowance per Max seat per period, in cents at provider
    /// cost. Mandatory; set in Doppler.
    pub ai_usage_max_included_allowance_cents: ai_billing::IncludedAllowanceCents,
    /// Markup on paid AI usage past the allowance, as a whole percent of
    /// provider cost. Mandatory; set in Doppler.
    pub ai_usage_overage_markup_percent: ai_billing::OverageMarkupPercent,
    #[allow(dead_code)]
    pub base_url: BaseUrl,
    /// The connection URL for the Postgres database this application should use.
    pub database_url: DatabaseUrl,
    /// The Redis URI for the Redis this application should use.
    pub redis_uri: RedisUri,
    /// FusionAuth API key secret name
    pub fusionauth_api_key_secret_key: FusionAuthApiSecretKey,
    /// FusionAuth client id
    pub fusionauth_client_id: FusionAuthClientId,
    /// FusionAuth client secret key
    pub fusionauth_client_secret_key: FusionAuthClientSecretKey,
    /// FusionAuth base url
    pub fusionauth_base_url: FusionAuthBaseUrl,
    /// Browser-reachable FusionAuth URL. Falls back to the API base URL when unset.
    pub fusionauth_public_url: FusionAuthPublicUrl,
    /// FusionAuth oauth redirect uri
    pub fusionauth_oauth_redirect_uri: FusionAuthOauthRedirectUri,
    /// Google client id
    pub google_client_id: GoogleClientId,
    /// Google client secret key
    pub google_client_secret_key: GoogleClientSecretKey,
    /// Microsoft OAuth client ID.
    pub microsoft_client_id: MicrosoftClientId,
    /// Microsoft OAuth client secret.
    pub microsoft_client_secret: MicrosoftClientSecret,
    /// Microsoft Entra tenant ID.
    pub microsoft_tenant_id: MicrosoftTenantId,
    /// KMS key used to encrypt mailbox credentials' data keys: Microsoft
    /// refresh tokens and iCloud app-specific passwords, each under its own
    /// encryption context.
    pub microsoft_token_kms_key_id: MicrosoftTokenKmsKeyId,
    /// The teleprompter's only account (see [`SfxLibraryOwnerId`]).
    pub sfx_library_owner_id: SfxLibraryOwnerId,
    /// The reviewer sign-in's address (see [`ReviewerLoginEmail`]).
    pub reviewer_login_email: ReviewerLoginEmail,
    /// The reviewer sign-in's code hash.
    pub reviewer_login_code_hash: ReviewerLoginCodeHash,
    /// The reviewer sign-in's hard switch.
    pub reviewer_login_disabled: ReviewerLoginDisabled,
    /// PayPal REST app client id (see [`PaypalClientId`]).
    pub paypal_client_id: PaypalClientId,
    /// PayPal REST app secret.
    pub paypal_client_secret: PaypalClientSecret,
    /// PayPal webhook id.
    pub paypal_webhook_id: PaypalWebhookId,
    /// PayPal Premium trial plan.
    pub paypal_plan_premium_trial: PaypalPlanPremiumTrial,
    /// PayPal Premium monthly plan.
    pub paypal_plan_premium_monthly: PaypalPlanPremiumMonthly,
    /// PayPal Business monthly plan.
    pub paypal_plan_business_monthly: PaypalPlanBusinessMonthly,
    /// PayPal Business annual plan.
    pub paypal_plan_business_yearly: PaypalPlanBusinessYearly,
    /// PayPal Max monthly plan.
    pub paypal_plan_max_monthly: PaypalPlanMaxMonthly,
    /// PayPal Max annual plan.
    pub paypal_plan_max_yearly: PaypalPlanMaxYearly,
    /// In-app purchase switch (see [`QuewdIapEnabled`]).
    pub quewd_iap_enabled: QuewdIapEnabled,
    /// In-app purchase products.
    pub quewd_iap_products: QuewdIapProducts,
    /// In-app purchase app id.
    pub quewd_iap_bundle_id: QuewdIapBundleId,
    /// Accept sandbox purchases.
    pub quewd_iap_allow_sandbox: QuewdIapAllowSandbox,
    /// Accounts whose sandbox purchases count.
    pub quewd_iap_sandbox_accounts: QuewdIapSandboxAccounts,
    /// Google Play service account key.
    pub google_play_service_account_json: GooglePlayServiceAccountJson,
    /// Pub/Sub push audience.
    pub google_play_rtdn_audience: GooglePlayRtdnAudience,
    /// Pub/Sub push service account.
    pub google_play_rtdn_push_account: GooglePlayRtdnPushAccount,
    /// KMS key used to encrypt users' Cursor API keys. Required in practice —
    /// read through [`Config::cursor_api_key_kms_key_id`], which refuses an
    /// absent or blank value at startup.
    pub cursor_api_key_kms_key_id: CursorApiKeyKmsKeyId,
    /// Dedicated Codex envelope encryption CMK; absent deployments return 503 for Codex.
    pub codex_oauth_kms_key_id: CodexOauthKmsKeyId,
    /// Stripe secret key
    pub stripe_secret_key: StripeSecretKey,
    /// The port to listen for HTTP requests on.
    #[macro_config_default(8080)]
    pub port: usize,
    /// The environment we are in
    #[macro_config_default(Environment::new_or_prod())]
    pub environment: Environment,
    /// Dev only: comma-separated Quewd user ids that get computers without the
    /// PostHog flag. Refused in production.
    pub computers_rollout_allowlist: Option<String>,
    /// The internal auth key used by other services
    pub service_internal_auth_key: ServiceInternalAuthKey,
    /// The github client id
    pub github_client_id: GithubClientId,
    /// The github client secret
    pub github_client_secret: GithubClientSecret,
    /// The github idp id
    pub github_idp_id: GithubIdpId,
    /// Signs the `state` carried through account-link OAuth flows. Checked
    /// for length by [`Config::account_link_state_key`] at startup.
    pub account_link_state_secret: AccountLinkStateSecret,
    /// GA4 Measurement ID (optional, e.g., "G-XXXXXXXXXX")
    pub ga_measurement_id: GaMeasurementId,
    /// GA4 Measurement Protocol API secret (optional)
    pub ga_api_secret: GaApiSecret,
    /// Meta Pixel ID (optional)
    pub meta_pixel_id: MetaPixelId,
    /// Meta Conversions API access token (optional)
    pub meta_access_token: MetaAccessToken,
    /// Meta test event code for testing (optional)
    pub meta_test_event_code: MetaTestEventCode,
    /// PostHog API key (optional)
    pub posthog_api_key: PosthogApiKey,
    /// PostHog host (optional)
    pub posthog_host: PosthogHost,
    /// Loops API key (optional). When set, Quewd sign-ups are added to our
    /// Loops audience.
    pub loops_api_key: LoopsApiKey,
    /// JSON array of exact non-Macro email addresses allowed to sign up in Develop.
    ///
    /// All `@macro.com` email addresses are allowed by the Develop policy automatically.
    pub development_signup_allowlist_json: DevelopmentSignupAllowlistJson,
    /// Whether Develop allows every public signup without reading
    /// `DEVELOPMENT_SIGNUP_ALLOWLIST_JSON`. Production and Local ignore it.
    #[macro_config_default(false)]
    pub development_bypass_signup_allowlist: bool,
    /// Stripe promotion code applied at checkout for accounts that signed up
    /// through a GTM invite link (optional, defaults to `1MF`).
    pub gtm_invite_promo_code: GtmInvitePromoCode,
    /// Hours a GTM invite link can be opened and redeemed (optional, defaults to 48).
    pub gtm_invite_link_ttl_hours: GtmInviteLinkTtlHours,
    /// Whether the computers agents worker runs (see [`ComputersAgentEffects`]).
    pub computers_agent_effects: ComputersAgentEffects,
    /// The stripe price id for the Premium plan seat
    pub stripe_price_id: StripePriceId,
    /// The stripe price id for the original Max plan seat (optional, see
    /// [`StripeMaxPriceId`])
    pub stripe_max_price_id: StripeMaxPriceId,
    /// Month-to-month Max seat price (optional, see [`StripeMaxMonthlyPriceId`]).
    pub stripe_max_monthly_price_id: StripeMaxMonthlyPriceId,
    /// Annual Max seat price (optional, see [`StripeMaxYearlyPriceId`]).
    pub stripe_max_yearly_price_id: StripeMaxYearlyPriceId,
    /// Month-to-month Business seat price (optional, see
    /// [`StripeBusinessMonthlyPriceId`]).
    pub stripe_business_monthly_price_id: StripeBusinessMonthlyPriceId,
    /// Annual Business seat price (optional, see
    /// [`StripeBusinessYearlyPriceId`]).
    pub stripe_business_yearly_price_id: StripeBusinessYearlyPriceId,
    /// The internal api key
    pub internal_api_key: InternalApiKey,
    /// Comma-separated Kafka bootstrap servers for the macro event broker.
    pub kafka_brokers: KafkaBrokers,
    /// KMS key for agent browser proxy sign-ins (see
    /// [`AgentBrowserProxyKmsKeyId`]). Unread since the pool moved to
    /// agent_harness_service; removed in a later change, after that deploy.
    pub agent_browser_proxy_kms_key_id: AgentBrowserProxyKmsKeyId,
    /// Whether Gmail link consent requests the Google Calendar scope. Off by
    /// default so deployed environments don't ask users for a scope the
    /// calendar feature isn't using yet.
    #[macro_config_default(false)]
    pub calendar_scope_enabled: bool,
}

/// Complete Microsoft OAuth credentials used to enable Outlook account linking.
pub(crate) struct MicrosoftCredentials {
    pub(crate) client_id: String,
    pub(crate) client_secret: String,
    pub(crate) tenant_id: String,
    pub(crate) token_kms_key_id: String,
}

/// Parse a configured Stripe price id, rejecting anything but `price_` and a safe suffix.
///
/// `stripe::PriceId` accepts any string, so malformed configuration fails here instead.
pub fn configured_price_id(value: &str) -> anyhow::Result<stripe::PriceId> {
    anyhow::ensure!(
        lazy_regex::regex_is_match!(r"^price_[A-Za-z0-9_]{1,64}$", value),
        "Stripe price id {value:?} must match ^price_[A-Za-z0-9_]{{1,64}}$"
    );
    Ok(value.parse()?)
}

impl Config {
    /// The AI pricing every billing component is composed with. Every value
    /// is validated when the configuration loads.
    pub fn ai_pricing(&self) -> ai_billing::AiPricing {
        ai_billing::AiPricing::new(
            ai_billing::PlanAllowances {
                free: self.ai_usage_free_included_allowance_cents,
                premium: self.ai_usage_included_allowance_cents,
                business: self.ai_usage_business_included_allowance_cents,
                max: self.ai_usage_max_included_allowance_cents,
            },
            self.ai_usage_overage_markup_percent,
        )
    }

    /// The computers rollout allowlist; refused in production.
    pub fn computer_rollout_allowlist(
        &self,
    ) -> anyhow::Result<hosted_runtimes::domain::rollout::RolloutAllowlist> {
        Ok(hosted_runtimes::outbound::rollout_allowlist::configured(
            self.computers_rollout_allowlist.as_deref(),
            self.environment,
        )?)
    }

    /// Whether this deployment runs the computers agents worker: off unless
    /// `COMPUTERS_AGENT_EFFECTS` is `true`; any other value fails startup.
    pub fn computer_agent_effects(&self) -> anyhow::Result<bool> {
        match self.computers_agent_effects.value() {
            None => Ok(false),
            Some("true") => Ok(true),
            Some("false") => Ok(false),
            Some(other) => {
                anyhow::bail!("COMPUTERS_AGENT_EFFECTS must be true or false, not {other:?}")
            }
        }
    }

    pub fn from_env() -> anyhow::Result<Self> {
        let enforcement = ai_usage::config::load_ai_usage_enforcement()
            .map_err(|error| anyhow::anyhow!("{error}"))?;
        let billing = ai_billing::config::load_ai_usage_billing()
            .map_err(|error| anyhow::anyhow!("{error}"))?;
        let mut config = quewd_config::ConfigLoader::load::<Config>()
            .context("failed to load authentication service config")?;
        config.enable_ai_usage_enforcement = enforcement;
        config.enable_ai_usage_billing = billing;
        Ok(config)
    }

    /// The KMS key that encrypts Cursor API keys.
    ///
    /// # Errors
    /// If it is unset or blank. There is no "this deployment does not accept
    /// Cursor keys" mode to fall back to: registering a key is a plain
    /// feature of the settings surface, and a service that cannot encrypt one
    /// should fail at startup rather than at the first user who tries.
    pub(crate) fn cursor_api_key_kms_key_id(&self) -> anyhow::Result<String> {
        // `MacroConfig` will not see a Pulumi-injected process env var once
        // Doppler's `APP_SECRETS_JSON` is present. Re-read through the env-var
        // type, which does fall back to process env.
        let from_process_env = CursorApiKeyKmsKeyId::new();
        resolve_cursor_api_key_kms_key_id(
            &self.cursor_api_key_kms_key_id,
            from_process_env
                .as_ref()
                .and_then(CursorApiKeyKmsKeyId::value),
        )
    }

    /// Resolve the dedicated CMK, including Pulumi-injected process environment.
    pub(crate) fn codex_oauth_kms_key_id(&self) -> Option<String> {
        let process = CodexOauthKmsKeyId::new();
        nonblank_value(self.codex_oauth_kms_key_id.value())
            .or_else(|| {
                process
                    .as_ref()
                    .and_then(CodexOauthKmsKeyId::value)
                    .and_then(|value| nonblank_value(Some(value)))
            })
            .map(str::to_owned)
    }

    /// The key that signs and verifies account-link OAuth state.
    ///
    /// # Errors
    /// If the configured secret is blank or shorter than 32 bytes.
    pub(crate) fn account_link_state_key(&self) -> anyhow::Result<AccountLinkStateKey> {
        AccountLinkStateKey::new(self.account_link_state_secret.as_ref())
    }

    /// Checks the account-link signing secret without exposing it. Public for
    /// the Doppler config check binary.
    pub fn validate_account_link_state_secret(&self) -> anyhow::Result<()> {
        self.account_link_state_key().map(drop)
    }

    /// The PostHog project key, when one is configured. A blank value counts
    /// as none, so a deployment can switch PostHog off where its environment
    /// file is shared with services that require a key.
    pub(crate) fn posthog_api_key(&self) -> Option<&str> {
        nonblank_value(self.posthog_api_key.value())
    }

    /// Resolves Microsoft credentials, enforcing that all values are configured together.
    pub(crate) fn microsoft_credentials(&self) -> anyhow::Result<Option<MicrosoftCredentials>> {
        resolve_microsoft_credentials(
            &self.microsoft_client_id,
            &self.microsoft_client_secret,
            &self.microsoft_tenant_id,
            &self.microsoft_token_kms_key_id,
        )
    }

    /// Resolves PayPal billing: `None` when no PayPal value is set (Stripe
    /// bills), an error when only some of the required ones are.
    pub(crate) fn paypal(
        &self,
    ) -> anyhow::Result<
        Option<(
            crate::outbound::paypal_api::PayPalCredentials,
            crate::domain::paypal_subscriptions::PayPalPlans,
        )>,
    > {
        let value = |value: Option<&str>| nonblank_value(value).map(str::to_owned);
        let required = [
            value(self.paypal_client_id.value()),
            value(self.paypal_client_secret.value()),
            value(self.paypal_webhook_id.value()),
            value(self.paypal_plan_premium_trial.value()),
            value(self.paypal_plan_premium_monthly.value()),
        ];
        match required {
            [None, None, None, None, None] => Ok(None),
            [
                Some(client_id),
                Some(client_secret),
                Some(webhook_id),
                Some(premium_trial),
                Some(premium_monthly),
            ] => Ok(Some((
                crate::outbound::paypal_api::PayPalCredentials {
                    client_id,
                    client_secret,
                    webhook_id,
                },
                crate::domain::paypal_subscriptions::PayPalPlans {
                    premium_trial,
                    premium_monthly,
                    business_monthly: value(self.paypal_plan_business_monthly.value()),
                    business_yearly: value(self.paypal_plan_business_yearly.value()),
                    max_monthly: value(self.paypal_plan_max_monthly.value()),
                    max_yearly: value(self.paypal_plan_max_yearly.value()),
                },
            ))),
            _ => anyhow::bail!(
                "PAYPAL_CLIENT_ID, PAYPAL_CLIENT_SECRET, PAYPAL_WEBHOOK_ID, PAYPAL_PLAN_PREMIUM_TRIAL and PAYPAL_PLAN_PREMIUM_MONTHLY must be set together"
            ),
        }
    }

    /// Resolves in-app purchases: `None` while `QUEWD_IAP_ENABLED` is not
    /// `true`; an error when it is on without its products and app id, or with
    /// only some of the Google values.
    pub(crate) fn store(&self) -> anyhow::Result<Option<StoreSetup>> {
        if nonblank_value(self.quewd_iap_enabled.value()) != Some("true") {
            return Ok(None);
        }
        let products = nonblank_value(self.quewd_iap_products.value()).ok_or_else(|| {
            anyhow::anyhow!("QUEWD_IAP_PRODUCTS must be set with QUEWD_IAP_ENABLED")
        })?;
        let bundle_id = nonblank_value(self.quewd_iap_bundle_id.value())
            .ok_or_else(|| {
                anyhow::anyhow!("QUEWD_IAP_BUNDLE_ID must be set with QUEWD_IAP_ENABLED")
            })?
            .to_owned();
        let google = match [
            nonblank_value(self.google_play_service_account_json.value()),
            nonblank_value(self.google_play_rtdn_audience.value()),
            nonblank_value(self.google_play_rtdn_push_account.value()),
        ] {
            [None, None, None] => None,
            [Some(key), Some(audience), Some(account)] => {
                let service_account: crate::outbound::google_play::ServiceAccount =
                    serde_json::from_str(key).map_err(|_| {
                        anyhow::anyhow!(
                            "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON is not a service account key"
                        )
                    })?;
                Some(crate::outbound::google_play::GooglePlayConfig {
                    package_name: bundle_id.clone(),
                    service_account,
                    push_audience: audience.to_owned(),
                    push_email: account.to_owned(),
                })
            }
            _ => anyhow::bail!(
                "GOOGLE_PLAY_SERVICE_ACCOUNT_JSON, GOOGLE_PLAY_RTDN_AUDIENCE and GOOGLE_PLAY_RTDN_PUSH_ACCOUNT must be set together"
            ),
        };
        Ok(Some(StoreSetup {
            products: crate::domain::store_purchases::StoreProducts::from_json(products)
                .map_err(|_| anyhow::anyhow!("QUEWD_IAP_PRODUCTS is not a valid product map"))?,
            bundle_id,
            allow_sandbox: nonblank_value(self.quewd_iap_allow_sandbox.value()) == Some("true"),
            sandbox_accounts: nonblank_value(self.quewd_iap_sandbox_accounts.value())
                .map(|list| {
                    list.split(',')
                        .map(|id| id.trim().to_ascii_lowercase())
                        .filter(|id| !id.is_empty())
                        .collect()
                })
                .unwrap_or_default(),
            google,
        }))
    }

    /// Resolves the signup policy for the configured environment.
    pub(crate) fn signup_policy(&self) -> anyhow::Result<SignupPolicy> {
        self.signup_policy_for_environment(self.environment)
    }

    /// Resolves the signup policy for an explicit environment. Public for the
    /// Doppler config check binary, which validates both environments.
    pub fn signup_policy_for_environment(
        &self,
        environment: Environment,
    ) -> anyhow::Result<SignupPolicy> {
        resolve_signup_policy(
            environment,
            self.development_bypass_signup_allowlist,
            &self.development_signup_allowlist_json,
        )
    }

    /// Resolves the offer GTM invite links carry.
    pub(crate) fn gtm_invite_config(&self) -> anyhow::Result<GtmInviteConfig> {
        resolve_gtm_invite_config(&self.gtm_invite_promo_code, &self.gtm_invite_link_ttl_hours)
    }
}

fn resolve_microsoft_credentials(
    client_id: &MicrosoftClientId,
    client_secret: &MicrosoftClientSecret,
    tenant_id: &MicrosoftTenantId,
    token_kms_key_id: &MicrosoftTokenKmsKeyId,
) -> anyhow::Result<Option<MicrosoftCredentials>> {
    let client_id = nonblank_value(client_id.value());
    let client_secret = nonblank_value(client_secret.value());
    let tenant_id = nonblank_value(tenant_id.value());
    let token_kms_key_id = nonblank_value(token_kms_key_id.value());

    match (client_id, client_secret, tenant_id) {
        (None, None, None) => Ok(None),
        (Some(client_id), Some(client_secret), Some(tenant_id)) => {
            let token_kms_key_id = token_kms_key_id.context(
                "MICROSOFT_TOKEN_KMS_KEY_ID must be set to a nonblank value when Microsoft OAuth is enabled",
            )?;
            Ok(Some(MicrosoftCredentials {
                client_id: client_id.to_owned(),
                client_secret: client_secret.to_owned(),
                tenant_id: tenant_id.to_owned(),
                token_kms_key_id: token_kms_key_id.to_owned(),
            }))
        }
        _ => anyhow::bail!(
            "MICROSOFT_CLIENT_ID, MICROSOFT_CLIENT_SECRET, and MICROSOFT_TENANT_ID must all be set to nonblank values or all be unset"
        ),
    }
}

fn resolve_signup_policy(
    environment: Environment,
    development_bypass_signup_allowlist: bool,
    development_signup_allowlist_json: &DevelopmentSignupAllowlistJson,
) -> anyhow::Result<SignupPolicy> {
    match environment {
        Environment::Production | Environment::Local => Ok(SignupPolicy::allow_all()),
        Environment::Develop if development_bypass_signup_allowlist => {
            Ok(SignupPolicy::allow_all())
        }
        Environment::Develop => {
            let raw_allowlist = nonblank_value(development_signup_allowlist_json.value())
                .context("DEVELOPMENT_SIGNUP_ALLOWLIST_JSON is required in Develop")?;
            SignupPolicy::from_allowlist_json(raw_allowlist)
                .context("DEVELOPMENT_SIGNUP_ALLOWLIST_JSON is invalid")
        }
    }
}

/// The promotion code applied when `GTM_INVITE_PROMO_CODE` is unset: 100% off
/// the first month, created in Stripe for exactly this program.
const DEFAULT_GTM_INVITE_PROMO_CODE: &str = "1MF";
/// How long an invite link stays usable when `GTM_INVITE_LINK_TTL_HOURS` is unset.
const DEFAULT_GTM_INVITE_LINK_TTL_HOURS: i64 = 48;
/// Free months the default promotion grants, for user-facing copy.
const GTM_INVITE_FREE_MONTHS: u8 = 1;

fn resolve_gtm_invite_config(
    promo_code: &GtmInvitePromoCode,
    link_ttl_hours: &GtmInviteLinkTtlHours,
) -> anyhow::Result<GtmInviteConfig> {
    let promo_code: PromoCode = nonblank_value(promo_code.value())
        .unwrap_or(DEFAULT_GTM_INVITE_PROMO_CODE)
        .parse()
        .context("GTM_INVITE_PROMO_CODE is invalid")?;
    let link_ttl_hours: i64 = match nonblank_value(link_ttl_hours.value()) {
        Some(hours) => hours
            .trim()
            .parse()
            .context("GTM_INVITE_LINK_TTL_HOURS must be a whole number of hours")?,
        None => DEFAULT_GTM_INVITE_LINK_TTL_HOURS,
    };
    if link_ttl_hours <= 0 {
        anyhow::bail!("GTM_INVITE_LINK_TTL_HOURS must be positive");
    }
    Ok(GtmInviteConfig {
        promo_code,
        link_ttl: chrono::Duration::hours(link_ttl_hours),
        free_months: GTM_INVITE_FREE_MONTHS,
    })
}

/// In-app purchases, resolved from config.
pub(crate) struct StoreSetup {
    /// What each store product grants.
    pub products: crate::domain::store_purchases::StoreProducts,
    /// The app's bundle id and package name.
    pub bundle_id: String,
    /// Whether sandbox and test purchases count.
    pub allow_sandbox: bool,
    /// Accounts whose sandbox purchases count; `*` is everyone.
    pub sandbox_accounts: Vec<String>,
    /// Google Play, when configured; Apple needs no secret to verify.
    pub google: Option<crate::outbound::google_play::GooglePlayConfig>,
}

fn nonblank_value(value: Option<&str>) -> Option<&str> {
    value.filter(|value| !value.trim().is_empty())
}

/// Pulumi injects `CURSOR_API_KEY_KMS_KEY_ID` as a container env var, not
/// through Doppler. ECS always has `APP_SECRETS_JSON`, and `MacroConfig` will
/// not look at process env once that blob is present, so the field on `Config`
/// is unset in deployed environments. `CursorApiKeyKmsKeyId::new()` still
/// falls back to process env, which is what `process_env` is.
fn resolve_cursor_api_key_kms_key_id(
    configured: &CursorApiKeyKmsKeyId,
    process_env: Option<&str>,
) -> anyhow::Result<String> {
    nonblank_value(configured.value())
        .or_else(|| nonblank_value(process_env))
        .map(str::to_owned)
        .context("CURSOR_API_KEY_KMS_KEY_ID is required")
}

#[cfg(test)]
mod test;
