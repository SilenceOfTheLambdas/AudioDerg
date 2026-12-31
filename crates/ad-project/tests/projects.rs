use std::fs;

use ad_core::{AppSettings, ErrorCode};
use ad_project::{AppStore, Project};

type Result = std::result::Result<(), Box<dyn std::error::Error>>;

#[test]
fn create_save_and_reopen() -> Result {
    let tmp = tempfile::tempdir()?;
    let mut project = Project::create(tmp.path(), "  My Game ")?;
    project.set_description("Ambient set")?;
    project.checkpoint()?;
    let before = project.info()?;
    drop(project);

    assert!(tmp.path().join("My Game.adproj/sources").is_dir());
    let reopened = Project::open(&tmp.path().join("My Game.adproj"))?;
    assert_eq!(reopened.info()?, before);
    assert_eq!(before.name, "My Game");
    assert_eq!(before.description, "Ambient set");
    Ok(())
}

#[test]
fn a_copied_project_folder_still_opens() -> Result {
    let tmp = tempfile::tempdir()?;
    drop(Project::create(tmp.path(), "Original")?);
    let moved = tmp.path().join("elsewhere.adproj");
    fs::rename(tmp.path().join("Original.adproj"), &moved)?;
    assert_eq!(Project::open(&moved)?.info()?.path, moved.to_string_lossy());
    Ok(())
}

#[test]
fn rejects_bad_names_and_relative_folders() {
    let code = |parent: &str, name: &str| {
        Project::create(parent.as_ref(), name)
            .map(|_| ())
            .map_err(|e| e.code)
    };
    for name in ["", "   ", ".hidden", "a/b", "..", "what?"] {
        assert_eq!(code("/tmp", name), Err(ErrorCode::InvalidInput), "{name:?}");
    }
    assert_eq!(code("relative/dir", "ok"), Err(ErrorCode::InvalidInput));
}

#[test]
fn never_writes_into_an_existing_folder() -> Result {
    let tmp = tempfile::tempdir()?;
    let dir = tmp.path().join("Taken.adproj");
    fs::create_dir(&dir)?;
    fs::write(dir.join("keep.txt"), "mine")?;
    let error = Project::create(tmp.path(), "Taken").expect_err("must refuse");
    assert_eq!(error.code, ErrorCode::ProjectExists);
    assert_eq!(fs::read_dir(&dir)?.count(), 1);
    Ok(())
}

#[test]
fn only_one_window_can_hold_a_project() -> Result {
    let tmp = tempfile::tempdir()?;
    let first = Project::create(tmp.path(), "Locked")?;
    let path = first.path().to_path_buf();
    assert_eq!(
        Project::open(&path).expect_err("locked").code,
        ErrorCode::ProjectLocked
    );
    drop(first);
    Project::open(&path)?;
    Ok(())
}

#[test]
fn refuses_projects_from_a_newer_version() -> Result {
    let tmp = tempfile::tempdir()?;
    drop(Project::create(tmp.path(), "Future")?);
    let dir = tmp.path().join("Future.adproj");
    rusqlite::Connection::open(dir.join("project.db"))?.pragma_update(None, "user_version", 99)?;
    assert_eq!(
        Project::open(&dir).expect_err("newer").code,
        ErrorCode::ProjectTooNew
    );

    let manifest = fs::read_to_string(dir.join("project.json"))?;
    fs::write(
        dir.join("project.json"),
        manifest.replace("\"formatVersion\": 1", "\"formatVersion\": 9"),
    )?;
    assert_eq!(
        Project::open(&dir).expect_err("newer").code,
        ErrorCode::ProjectTooNew
    );
    Ok(())
}

#[test]
fn reports_damage_without_replacing_anything() -> Result {
    let tmp = tempfile::tempdir()?;
    drop(Project::create(tmp.path(), "Broken")?);
    let dir = tmp.path().join("Broken.adproj");
    let db = dir.join("project.db");

    fs::write(
        &db,
        b"this is not a database, just some text that is long enough",
    )?;
    assert_eq!(
        Project::open(&dir).expect_err("damaged").code,
        ErrorCode::ProjectDamaged
    );
    assert!(fs::read(&db)?.starts_with(b"this is not"));

    fs::rename(&db, dir.join("moved.db"))?;
    assert_eq!(
        Project::open(&dir).expect_err("missing").code,
        ErrorCode::ProjectDamaged
    );
    assert!(!db.exists(), "a missing database must not be recreated");

    assert_eq!(
        Project::open(tmp.path()).expect_err("no project").code,
        ErrorCode::ProjectNotFound
    );
    Ok(())
}

#[test]
fn recent_projects_are_ordered_capped_and_flagged() -> Result {
    let tmp = tempfile::tempdir()?;
    let store = AppStore::new(tmp.path().join("config"))?;
    let project = Project::create(tmp.path(), "Real")?;
    for i in 0..12 {
        store.remember("Gone", &format!("/nowhere/{i}.adproj"))?;
    }
    store.remember("Real", &project.info()?.path)?;
    store.remember("Real", &project.info()?.path)?;

    let recents = store.recents();
    assert_eq!(recents.len(), 10);
    assert_eq!(
        (recents[0].name.as_str(), recents[0].missing),
        ("Real", false)
    );
    assert!(recents[1].missing);

    store.forget(&project.info()?.path)?;
    assert_eq!(store.recents().len(), 9);
    assert!(
        project.path().exists(),
        "forgetting must not delete the project"
    );
    Ok(())
}

#[test]
fn settings_round_trip_clamp_and_survive_corruption() -> Result {
    let tmp = tempfile::tempdir()?;
    let store = AppStore::new(tmp.path().to_path_buf())?;
    assert_eq!(store.settings(), AppSettings::default());
    store.save_settings(AppSettings {
        ui_scale: 9.0,
        inspector_collapsed: true,
        ..Default::default()
    })?;
    assert_eq!(store.settings().ui_scale, 1.5);
    assert!(store.settings().inspector_collapsed);

    fs::write(tmp.path().join("settings.json"), "{ nonsense")?;
    assert_eq!(store.settings(), AppSettings::default());
    assert!(tmp.path().join("settings.json.bad").exists());
    Ok(())
}

#[test]
fn drafts_survive_reopening_and_refuse_rubbish() -> Result {
    let dir = tempfile::tempdir()?;
    let mut project = ad_project::Project::create(dir.path(), "Draft")?;
    assert_eq!(project.draft("sound")?, None);
    project.save_draft("sound", r#"{"seed":1}"#)?;
    project.save_draft("sound", r#"{"seed":2}"#)?;
    assert!(project.save_draft("sound", "not json").is_err());
    assert!(project.save_draft("other", "{}").is_err());
    let path = project.path().to_path_buf();
    drop(project);
    let project = ad_project::Project::open(&path)?;
    assert_eq!(project.draft("sound")?.as_deref(), Some(r#"{"seed":2}"#));
    Ok(())
}

#[test]
fn a_copy_carries_everything_and_leaves_the_original_alone() -> Result {
    let dir = tempfile::tempdir()?;
    let mut original = Project::create(dir.path(), "First")?;
    original.set_description("as it was")?;
    std::fs::write(original.path().join("sources/a.wav"), b"audio")?;

    let mut copy = original.save_copy(dir.path(), "Second")?;
    assert_eq!(copy.info()?.name, "Second");
    assert_ne!(copy.info()?.id, original.info()?.id);
    assert_eq!(copy.info()?.description, "as it was");
    assert_eq!(std::fs::read(copy.path().join("sources/a.wav"))?, b"audio");
    copy.set_description("changed in the copy")?;
    assert_eq!(original.info()?.description, "as it was");

    // Nothing is overwritten, and a project cannot be copied into itself.
    assert!(original.save_copy(dir.path(), "Second").is_err());
    assert!(original.save_copy(original.path(), "Inside").is_err());
    drop(copy);
    assert_eq!(
        Project::open(&dir.path().join("Second.adproj"))?
            .info()?
            .description,
        "changed in the copy"
    );
    Ok(())
}

#[test]
fn saving_over_a_sound_changes_every_clip_and_keeps_the_old_version() -> Result {
    use ad_core::{ClipSource, EditOp, GenerateRequest, SongClip, Track};
    use ad_media::Audio;
    use ad_project::Generated;

    let dir = tempfile::tempdir()?;
    let mut project = Project::create(dir.path(), "Game")?;
    let audio = |frames: usize| Audio {
        channels: 1,
        rate: 48_000,
        samples: vec![0.25; frames],
    };
    let request: GenerateRequest = serde_json::from_value(serde_json::json!({
        "presetId": "", "durationSecs": 1.0, "pitch": 0, "intensity": 0, "texture": 0,
        "randomness": 0, "seed": 1, "variations": 1, "layers": null, "graph": null
    }))?;
    let (short, long) = (audio(1000), audio(3000));
    let sound = |audio| Generated {
        audio,
        request: &request,
        variation: 0,
        recipe: serde_json::json!({}),
        engine_version: 1,
        name: "Charge",
        category: "",
    };
    let first = project.save_generated(&sound(&short))?;
    project.set_edits(
        &first.id,
        &[
            EditOp::Gain { db: -6.0 },
            EditOp::Trim { start: 0, end: 800 },
        ],
        None,
    )?;

    let clip = |id: &str, start, source_in, length| SongClip {
        id: id.into(),
        source: ClipSource::Asset {
            id: first.id.clone(),
        },
        start,
        source_in,
        length,
        gain_db: 0.0,
        fade_in: 0,
        fade_out: 0,
    };
    let mut song = project.song()?;
    song.tracks = vec![Track {
        id: "t".into(),
        name: "Riser".into(),
        color: "#ffffff".into(),
        gain_db: 0.0,
        pan: 0.0,
        mute: false,
        solo: false,
        // Whole with a near neighbour, trimmed, and whole with room.
        clips: vec![
            clip("a", 0, 0, 800),
            clip("b", 2000, 100, 300),
            clip("c", 5000, 0, 800),
        ],
    }];
    project.save_song(song)?;

    let update = project.update_generated(&first.id, &sound(&long))?;
    assert_eq!(update.asset.id, first.id);
    assert_eq!((update.asset.revision, update.asset.frames), (2, 3000));
    assert_eq!(update.asset.edits, vec![EditOp::Gain { db: -6.0 }]);
    assert!(update.trim_cleared);
    assert_eq!(update.cut, 1);
    let lengths = |p: &Project| -> ad_core::Result<Vec<u32>> {
        Ok(p.song()?.tracks[0].clips.iter().map(|c| c.length).collect())
    };
    assert_eq!(lengths(&project)?, [2000, 300, 3000]);

    // The old audio is still there, and can be brought back.
    assert_eq!(project.versions(&first.id)?.len(), 1);
    let restored = project.restore_version(&first.id, 1)?;
    assert_eq!((restored.asset.revision, restored.asset.frames), (3, 800));
    assert_eq!(project.render_asset(&first.id)?.samples.len(), 800);
    assert_eq!(project.versions(&first.id)?.len(), 2);
    assert!(project.restore_version(&first.id, 9).is_err());
    assert_eq!(project.library()?.orphans, 0);
    Ok(())
}
