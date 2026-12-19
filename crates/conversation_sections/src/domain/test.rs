use serde_json::json;

use super::*;

fn valid() -> Value {
    json!({
        "version": 1,
        "sections": [{ "id": "s1", "name": "Client Production", "sort": "updated", "collapsed": false }],
        "placements": { "agent_session:a": { "section": "s1", "by": "user" } },
        "classified": {}
    })
}

fn is_invalid(document: Value) -> bool {
    matches!(validate_document(&document), Err(SectionsError::Invalid(_)))
}

#[test]
fn accepts_a_well_formed_document() {
    assert!(validate_document(&valid()).is_ok());
    assert!(validate_document(&json!({ "version": 1, "sections": [] })).is_ok());
}

#[test]
fn refuses_other_shapes() {
    assert!(is_invalid(json!([])));
    assert!(is_invalid(json!({ "version": 2, "sections": [] })));
    assert!(is_invalid(json!({ "version": 1 })));
    assert!(is_invalid(json!({ "version": 1, "sections": "x" })));
    assert!(is_invalid(
        json!({ "version": 1, "sections": [], "placements": [] })
    ));
}

#[test]
fn refuses_unnamed_and_overlong_sections() {
    assert!(is_invalid(
        json!({ "version": 1, "sections": [{ "id": "s", "name": "  " }] })
    ));
    assert!(is_invalid(
        json!({ "version": 1, "sections": [{ "id": "", "name": "A" }] })
    ));
    let long = "x".repeat(MAX_SECTION_NAME_CHARS + 1);
    assert!(is_invalid(
        json!({ "version": 1, "sections": [{ "id": "s", "name": long }] })
    ));
}

#[test]
fn caps_section_count_and_size() {
    let sections: Vec<Value> = (0..=MAX_SECTIONS)
        .map(|i| json!({ "id": format!("s{i}"), "name": format!("Section {i}") }))
        .collect();
    assert!(is_invalid(json!({ "version": 1, "sections": sections })));

    let filler = "x".repeat(MAX_DOCUMENT_BYTES);
    assert!(is_invalid(
        json!({ "version": 1, "sections": [], "classified": { "a": filler } })
    ));
}
