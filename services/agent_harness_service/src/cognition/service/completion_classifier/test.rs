use super::*;

fn values(parsed: Option<Vec<Probability>>) -> Option<Vec<f32>> {
    parsed.map(|probabilities| probabilities.into_iter().map(Probability::get).collect())
}

#[test]
fn reads_one_probability_per_question() {
    assert_eq!(values(parse_probabilities("[0.9, 0.1]", 2)), Some(vec![0.9, 0.1]));
}

#[test]
fn ignores_text_around_the_array() {
    assert_eq!(
        values(parse_probabilities("Sure:\n[1, 0, 0.5]\nDone.", 3)),
        Some(vec![1.0, 0.0, 0.5])
    );
}

#[test]
fn rejects_a_wrong_count() {
    assert!(parse_probabilities("[0.9]", 2).is_none());
}

#[test]
fn rejects_out_of_range_or_non_numbers() {
    assert!(parse_probabilities("[1.5, 0.2]", 2).is_none());
    assert!(parse_probabilities("[\"yes\", 0.2]", 2).is_none());
    assert!(parse_probabilities("no array here", 1).is_none());
}

#[test]
fn numbers_the_questions_in_order() {
    let questions = vec![
        YesNoQuestion::try_from("Is it urgent?").expect("valid question"),
        YesNoQuestion::try_from("Is it about billing?").expect("valid question"),
    ];
    let message = user_message(&serde_json::json!({"subject": "invoice"}), &questions);
    assert!(message.contains("1. Is it urgent?\n2. Is it about billing?"));
    assert!(message.contains("2 probabilities"));
}
