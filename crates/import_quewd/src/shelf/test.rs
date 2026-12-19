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
