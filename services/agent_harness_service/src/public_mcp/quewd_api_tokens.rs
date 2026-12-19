//! The Quewd API tokens the OAuth broker issues to MCP servers that hand their
//! bearer straight to Quewd's APIs.

use agent_egress::outbound::quewd_mcp::{MINTED_TOKEN_LIFETIME_SECONDS, QuewdApiTokenSigner};
use ai_toolset::ToolCaller;
use anyhow::Context;
use quewd_auth::middleware::decode_jwt::{JwtToken, JwtValidationArgs, handler};
use quewd_user_id::user_id::QuewdUserIdStr;
use mcp_auth_proxy::domain::{
    models::AccessToken,
    ports::{QuewdApiTokenMinter, MintedAccessToken, MintedAccessTokenFuture},
};
use std::time::Duration;

/// Signs, for the user a FusionAuth access token names, the attribution the
/// public MCP gives an OAuth client: the Quewd bot, labelled with the client's
/// name, as public `ExecuteCode` signs into its SDK token.
pub struct SignedQuewdApiTokens {
    pub signer: QuewdApiTokenSigner,
    pub jwt_args: JwtValidationArgs,
}

impl QuewdApiTokenMinter for SignedQuewdApiTokens {
    fn mint<'a>(
        &'a self,
        upstream: &'a AccessToken,
        client_name: Option<&'a str>,
        lifetime: Duration,
    ) -> MintedAccessTokenFuture<'a> {
        Box::pin(async move {
            let JwtToken::QuewdAccessToken(access) = handler(&self.jwt_args, upstream.as_str())
                .context("upstream access token failed validation")?
            else {
                anyhow::bail!("upstream access token is not a FusionAuth access token");
            };
            let user = QuewdUserIdStr::try_from(access.macro_user_id)
                .context("upstream access token names an invalid user")?;
            // The signer refuses lifetimes past its cap, so a long FusionAuth
            // token gets a shorter Quewd API token; the client refreshes.
            let seconds = lifetime
                .as_secs()
                .clamp(1, u64::try_from(MINTED_TOKEN_LIFETIME_SECONDS)?);
            let caller = ToolCaller::McpClient {
                name: client_name.map(str::to_owned),
            };

            let token = self
                .signer
                .mint_for_agent(
                    &user,
                    usize::try_from(seconds)?,
                    Some(bot_id::MACRO_AI_BOT_ID.as_uuid()),
                    caller.via().map(str::to_owned),
                    None,
                    None,
                )
                .await?;
            Ok(MintedAccessToken {
                token: AccessToken::from(token),
                lifetime: Duration::from_secs(seconds),
            })
        })
    }
}
