use super::*;

fn resources() -> McpResources {
    McpResources::new(
        "https://mcp-server.quewd.com/mcp".to_owned(),
        "https://mcp-chatgpt.quewd.com/mcp".to_owned(),
    )
}

#[test]
fn chatgpt_url_is_chatgpt() {
    for resource in [
        "https://mcp-chatgpt.quewd.com/mcp",
        "https://mcp-chatgpt.quewd.com/mcp/",
    ] {
        assert_eq!(
            resources().resolve(Some(resource)),
            McpResource::Chatgpt,
            "{resource}"
        );
    }
}

#[test]
fn everything_else_is_the_harness() {
    assert_eq!(resources().resolve(None), McpResource::Harness);
    for resource in [
        "https://mcp-server.quewd.com/mcp",
        "https://gateway.quewd.com/mcp/mcp",
        "https://attacker.example/mcp",
        "https://mcp-chatgpt.quewd.com",
        "https://mcp-chatgpt.quewd.com/mcp/extra",
        "http://mcp-chatgpt.quewd.com/mcp",
        "",
    ] {
        assert_eq!(
            resources().resolve(Some(resource)),
            McpResource::Harness,
            "{resource}"
        );
    }
}
