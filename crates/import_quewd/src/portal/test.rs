use super::*;

fn folders() -> Vec<(String, String)> {
    vec![
        ("1".into(), "Clients".into()),
        ("2".into(), "Clients/acme".into()),
        ("3".into(), "Clients/acme-two".into()),
        ("4".into(), "Clients/acme/promo".into()),
        ("5".into(), "Other/acme".into()),
        ("6".into(), "clients/Beta Co ".into()),
    ]
}

#[test]
fn finds_only_the_clients_own_folder_by_name() {
    let f = folders();
    let id = |name: &str| client_folder(name, &f).map(|(id, _)| id.as_str());
    assert_eq!(id("Acme"), Some("2"));
    assert_eq!(id("acme-two"), Some("3"));
    assert_eq!(id("beta co"), Some("6"));
    assert_eq!(id("Promo"), None);
    assert_eq!(id("Nobody"), None);
    assert_eq!(id(""), None);
}

#[test]
fn two_folders_of_one_name_are_no_folder() {
    let mut f = folders();
    f.push(("7".into(), "Clients/ACME ".into()));
    assert_eq!(client_folder("Acme", &f), None);
}

#[test]
fn groups_files_by_first_folder_and_keeps_empty_projects() {
    let file = |id: &str| PortalFile {
        id: id.into(),
        name: id.into(),
        size: 0,
        status: "toReview",
    };
    let (projects, loose) = group(
        vec![
            ("Promo".into(), file("a")),
            ("promo/cuts".into(), file("b")),
            (String::new(), file("c")),
        ],
        &["Launch".into(), "promo".into()],
    );
    let names: Vec<_> = projects.iter().map(|p| p.name.as_str()).collect();
    assert_eq!(names, ["Launch", "promo"]);
    assert_eq!(projects[1].files.len(), 2);
    assert_eq!(loose.len(), 1);
}

#[test]
fn review_tokens_are_stable_per_file_and_differ_across_portals() {
    assert_eq!(review_token("p", "f"), review_token("p", "f"));
    assert_ne!(review_token("p", "f"), review_token("q", "f"));
    assert_ne!(review_token("p", "f"), review_token("p", "g"));
}
