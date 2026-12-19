use super::*;

#[test]
fn a_usable_openai_key_keeps_openai() {
    assert_eq!(
        choose_provider("sk-proj-abcdefghijklmnopqrstuvwxyz"),
        Provider::OpenAi
    );
}

#[test]
fn an_unusable_openai_key_uses_gemini() {
    for key in [
        "",
        "   ",
        "local-openai-key",
        "sk-short",
        "sk-proj-abcdefghij klmnopqrstuvwxyz",
    ] {
        assert_eq!(choose_provider(key), Provider::Gemini, "key {key:?}");
    }
}
