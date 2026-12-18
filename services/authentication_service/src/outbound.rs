//! Adapters for authentication service use cases.

pub mod agent_connections;
pub mod agent_mailboxes;
pub mod agent_picture_events;
pub mod apple_store;
pub mod crm_member_access;
pub mod email_code_signup;
pub mod google_identity_links;
pub mod google_play;
pub mod icloud;
mod internal_cleanup;
pub mod invite_rewards;
pub mod marketplace_order_store;
pub mod microsoft;
pub mod paid_plan;
pub mod paypal_api;
pub mod paypal_store;
pub mod store_store;
pub mod stripe_audit;
pub mod stripe_consumers;
pub mod stripe_identity;
pub mod subscription_checkout;
pub mod team_owned_entity_cleanup;
pub mod user_deletion;

pub mod subscription_billing;
pub mod subscription_plan;
