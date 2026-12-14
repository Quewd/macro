use super::*;

fn loc(role: &str, key: &str) -> Location {
    Location {
        role: role.to_owned(),
        bucket: "media".to_owned(),
        key: key.to_owned(),
    }
}

fn sound(locations: Vec<Location>) -> Sound {
    Sound {
        id: "1".to_owned(),
        name: "Boom".to_owned(),
        pack: "Premium SFX".to_owned(),
        folder: String::new(),
        bytes: Some(100),
        locations,
    }
}

#[test]
fn asked_role_wins() {
    let s = sound(vec![loc("preview", "p.mp3"), loc("original", "o.wav")]);
    assert_eq!(s.location_for("original").unwrap().key, "o.wav");
    assert_eq!(s.location_for("preview").unwrap().key, "p.mp3");
}

#[test]
fn falls_back_when_asked_role_absent() {
    // No preview: asked `preview` falls through to original.
    let s = sound(vec![loc("original", "o.wav")]);
    assert_eq!(s.location_for("preview").unwrap().key, "o.wav");
}

#[test]
fn waveform_is_not_an_audio_fallback() {
    // Only a waveform present: an audio request finds nothing (waveform is
    // peaks JSON, never a substitute), but a waveform request matches it.
    let s = sound(vec![loc("waveform", "w.json")]);
    assert!(s.location_for("preview").is_none());
    assert!(s.location_for("original").is_none());
    assert_eq!(s.location_for("waveform").unwrap().key, "w.json");
}

#[test]
fn no_locations_is_none() {
    let s = sound(vec![]);
    assert!(s.location_for("preview").is_none());
}

#[test]
fn folder_is_segment_after_pack() {
    let locs = vec![loc("original", "studio-assets/Premium SFX/01_Openers/boom.wav")];
    assert_eq!(folder_of(&locs, "Premium SFX"), "01_Openers");
}

#[test]
fn parses_jsonl_skips_bad_and_drops_hidden() {
    let dir = std::env::temp_dir();
    let path = dir.join(format!("sfx-test-{}.jsonl", uuid::Uuid::now_v7()));
    std::fs::write(
        &path,
        "{\"id\":\"a\",\"name\":\"Boom\",\"pack\":\"Premium SFX\",\"bytes\":9,\"sha256\":\"x\",\"locations\":[{\"role\":\"preview\",\"store\":\"r2\",\"bucket\":\"media\",\"key\":\"studio-library/previews/x.mp3\"}]}\n\
         not json\n\
         {\"id\":\"h\",\"name\":\"Hidden\",\"hidden\":true,\"locations\":[]}\n\
         {\"id\":\"b\",\"name\":\"Zap\",\"locations\":[]}\n",
    )
    .unwrap();
    let lib = SoundLibrary::load(path.to_str().unwrap(), "owner-1".to_owned()).unwrap();
    std::fs::remove_file(&path).ok();
    assert_eq!(lib.sounds.len(), 2); // bad line skipped, hidden dropped
    assert_eq!(lib.get("a").unwrap().name, "Boom");
    assert_eq!(lib.get("a").unwrap().pack, "Premium SFX");
    assert!(lib.get("h").is_none());
    assert!(lib.get("b").unwrap().locations.is_empty());
}
