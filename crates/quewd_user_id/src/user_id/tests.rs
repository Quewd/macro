use crate::email::ReadEmailParts;
use crate::user_id::QuewdUserId as MacroUserId;

use super::*;

#[test]
fn it_should_parse() {
    let valid_emails = [
        "macro|sean@quewd.com",
        "macro|sean+testing.thing@example.gc.ca",
        "macro|###hello###+weird@something-strange.world.tour",
    ];
    let res: Result<Vec<_>, _> = valid_emails
        .iter()
        .copied()
        .map(QuewdUserId::parse_from_str)
        .collect();
    res.unwrap();
}

#[test]
fn it_should_fail() {
    let invalid_emails = [
        "macro|sean@quewd.com ",
        "macro| sean@quewd.com",
        "macro|sean@quewd.com\n",
        "macro|\nsean@quewd.com",
        "macro|sean..aye@quewd.com",
        "macro|sean@@quewd.com",
        "schmacro|sean@quewd.com",
    ];
    invalid_emails
        .iter()
        .copied()
        .map(QuewdUserId::parse_from_str)
        .for_each(|res| {
            res.unwrap_err();
        });
}

#[test]
fn email_works() {
    let id = MacroUserId::parse_from_str("macro|###hello###+weird@something-strange.world.tour")
        .unwrap();

    dbg!(&id);

    assert_eq!(
        id.email_part().email_str(),
        "###hello###+weird@something-strange.world.tour"
    );
}

#[test]
fn domain_part_works() {
    let id = MacroUserId::parse_from_str("macro|###hello###+weird@something-strange.world.tour")
        .unwrap();

    dbg!(&id);

    assert_eq!(
        id.email_part().domain_part(),
        "something-strange.world.tour"
    );
}

#[test]
fn local_part_works() {
    let id = MacroUserId::parse_from_str("macro|###hello###+weird@something-strange.world.tour")
        .unwrap();

    dbg!(&id);

    assert_eq!(id.email_part().local_part(), "###hello###+weird");
}

#[test]
fn casing_matters_for_prefix() {
    let _id = MacroUserId::parse_from_str("macRo|###hello###+weird@something-strange.world.tour")
        .unwrap_err();
}

#[test]
fn incomplete_input_does_not_panic() {
    assert!(QuewdUserId::parse_from_str("").is_err());
    assert!(QuewdUserId::parse_from_str("macro").is_err());
    assert!(QuewdUserId::parse_from_str("macro|").is_err());
}

#[test]
fn casing_ignored_for_email() {
    let id = MacroUserId::parse_from_str("macro|###hello###+WEIRD@something-strange.world.tour")
        .unwrap();

    assert_eq!(id.email_part().local_part(), "###hello###+WEIRD");
}

#[test]
fn debug_output_is_simple_string() {
    let id = QuewdUserId::parse_from_str("macro|hutch@quewd.com").unwrap();
    assert_eq!(format!("{:?}", id), "macro|hutch@quewd.com");

    let id_str = QuewdUserIdStr::parse_from_str("macro|hutch@quewd.com").unwrap();
    assert_eq!(format!("{:?}", id_str), "macro|hutch@quewd.com");
}

#[test]
fn it_should_fail_this() {
    QuewdUserIdStr::parse_from_str("macro|a'or$1=$1or'x'='x@y.example.com").unwrap_err();
}
