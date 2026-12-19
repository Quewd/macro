//! Inbound transport adapters for authorizing credentials.

/// Axum extractors backed by the authorization service.
pub mod axum;

#[allow(deprecated)]
pub use axum::{
    AccountHolderOrInternal, ActingEntity, ActingUser, ActingUserAuthorization, AnyPrincipal,
    AuthorizationPolicy, BOT_FOR_FUSIONAUTH_USER_ID_HEADER, BOT_FOR_QUEWD_USER_ID_HEADER,
    BOT_FOR_ORGANIZATION_ID_HEADER, BOT_SCOPE_HEADER, BOT_TOKEN_HEADER, BotOnly,
    CODE_EXECUTION_HEADER, HARNESS_FOR_QUEWD_USER_ID_HEADER, HARNESS_TOKEN_HEADER, HarnessOnly,
    INTERNAL_API_KEY_HEADER, INTERNAL_FUSIONAUTH_USER_ID_HEADER,
    INTERNAL_QUEWD_ORGANIZATION_ID_HEADER, INTERNAL_QUEWD_USER_ID_HEADER, InternalAuthorization,
    InternalEntity, InternalOnly, LEGACY_DSS_INTERNAL_API_KEY_HEADER,
    LEGACY_DSS_INTERNAL_QUEWD_USER_ID_HEADER, QuewdAuthorizationExtractor,
    QuewdAuthorizationRejection, QuewdAuthorizationState, OptionalQuewdAuthorizationExtractor,
    PROGRAM_SIGN_IN_REFUSAL, USER_API_KEY_HEADER, UserBotOrHarness, UserBotOrHarnessAuthorization,
    UserBotOrHarnessEntity, UserOnly, UserOrBot, UserOrBotAuthorization, UserOrBotEntity,
    UserOrInternal, UserOrInternalAuthorization, UserOrInternalCaller, UserOrInternalEntity,
    UserOrInternalService, UserOrInternalServiceAuthorization, is_agent_run, is_program_run,
    request_is_program, rewrite_program_json,
};
