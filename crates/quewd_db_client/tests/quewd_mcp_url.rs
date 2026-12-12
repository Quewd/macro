//! The Library import (`import_quewd`, app slug `quewd`) keeps calling the
//! old Quewd MCP at https://quewd.com/mcp. After the quewd.com cutover the
//! edge proxies `/mcp`, `/oauth/*` and `/.well-known/oauth-*` to the old
//! app, so that URL still names the resource the old app advertises; moving
//! it to another host would fail every token refresh.

const QUEWD_MCP: &str = "https://quewd.com/mcp";

#[sqlx::test]
async fn the_quewd_app_keeps_the_quewd_com_mcp_url(pool: sqlx::PgPool) -> anyhow::Result<()> {
    let url = sqlx::query_scalar!("SELECT server_url FROM mcp_overlays WHERE app_slug = 'quewd'")
        .fetch_one(&pool)
        .await?;
    assert_eq!(url, QUEWD_MCP);
    Ok(())
}
