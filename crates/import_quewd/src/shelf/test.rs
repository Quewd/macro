use super::*;

#[test]
fn zip_entries_keep_their_folders_and_never_collide() {
    let mut taken = BTreeSet::new();
    assert_eq!(entry_name("", "a.mp4", &mut taken), "a.mp4");
    assert_eq!(entry_name("Raw", "a.mp4", &mut taken), "Raw/a.mp4");
    assert_eq!(entry_name("", "A.mp4", &mut taken), "A (2).mp4");
    assert_eq!(entry_name("", "A.mp4", &mut taken), "A (3).mp4");
    assert_eq!(entry_name("", "notes", &mut taken), "notes");
    assert_eq!(entry_name("", "notes", &mut taken), "notes (2)");
    assert_eq!(entry_name("a\\b", "x\\y.txt", &mut taken), "a_b/x_y.txt");
}

#[test]
fn the_download_name_is_header_safe() {
    assert_eq!(header_name("Client \"A\"/Raw"), "Client _A__Raw.zip");
}

#[test]
fn zip_entry_names_can_never_climb_out_of_the_zip() {
    let mut taken = BTreeSet::new();
    for (inside, name) in [
        ("../../etc", "passwd"),
        ("/abs/path", "x.txt"),
        ("a/../../b", ".."),
        ("./.", "."),
        ("a//b", "../evil.sh"),
    ] {
        let entry = entry_name(inside, name, &mut taken);
        assert!(!entry.starts_with('/'), "{entry}");
        assert!(
            entry
                .split('/')
                .all(|part| !part.is_empty() && part != "." && part != ".."),
            "{entry}"
        );
    }
    assert_eq!(
        entry_name("../../etc", "passwd", &mut BTreeSet::new()),
        "etc/passwd"
    );
    assert_eq!(entry_name("", "..", &mut BTreeSet::new()), "_");
}
