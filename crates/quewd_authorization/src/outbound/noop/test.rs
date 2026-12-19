use super::*;

#[test]
#[should_panic(expected = "NoopQuewdAuthJwtValidator cannot validate JWTs")]
fn validate_panics() {
    let _ = NoopQuewdAuthJwtValidator.validate("jwt");
}
