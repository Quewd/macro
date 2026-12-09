use super::stacked_instructions;

#[test]
fn caller_instructions_follow_the_personas_instead_of_replacing_them() {
    assert_eq!(
        stacked_instructions(Some("Persona.".into()), Some("Design.".into())).as_deref(),
        Some("Persona.\n\nDesign.")
    );
}

#[test]
fn either_alone_is_kept_and_blank_parts_drop_out() {
    assert_eq!(
        stacked_instructions(None, Some("Design.".into())).as_deref(),
        Some("Design.")
    );
    assert_eq!(
        stacked_instructions(Some("Persona.".into()), None).as_deref(),
        Some("Persona.")
    );
    assert_eq!(
        stacked_instructions(Some("  ".into()), Some("Design.".into())).as_deref(),
        Some("Design.")
    );
    assert_eq!(stacked_instructions(None, Some(String::new())), None);
}
