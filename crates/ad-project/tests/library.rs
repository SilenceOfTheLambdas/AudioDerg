use std::fs;
use std::path::{Path, PathBuf};

use ad_core::{EditOp, ExportFormat, ExportSettings, GenerateRequest, Origin, SampleDepth};
use ad_media::{Audio, write_wav};
use ad_project::{Generated, Project};

type Result = std::result::Result<(), Box<dyn std::error::Error>>;

fn tone(frames: usize) -> Audio {
    let samples = (0..frames).map(|i| 0.5 * (i as f32 * 0.05).sin()).collect();
    Audio {
        channels: 1,
        rate: 48_000,
        samples,
    }
}

fn outside_file(dir: &Path, name: &str) -> std::result::Result<PathBuf, ad_media::MediaError> {
    let path = dir.join(name);
    write_wav(&path, &tone(4800), SampleDepth::Pcm16, None)?;
    Ok(path)
}

fn request() -> GenerateRequest {
    GenerateRequest {
        preset_id: "scifi.laser".into(),
        duration_secs: 0.1,
        pitch: 0.0,
        intensity: 50.0,
        texture: 50.0,
        randomness: 10.0,
        seed: u32::MAX,
        variations: 3,
        layers: None,
        graph: None,
    }
}

fn settings() -> ExportSettings {
    ExportSettings {
        format: ExportFormat::Wav,
        sample_rate: 48_000,
        depth: SampleDepth::Pcm16,
        quality: 6.0,
        channels: 1,
        normalize_db: None,
        folder: String::new(),
        name_template: String::new(),
        replace: false,
    }
}

#[test]
fn a_saved_sound_is_still_there_after_reopening() -> Result {
    let dir = tempfile::tempdir()?;
    let mut project = Project::create(dir.path(), "Game")?;
    let audio = tone(4800);
    let request = request();
    let saved = project.save_generated(&Generated {
        audio: &audio,
        request: &request,
        variation: 2,
        recipe: serde_json::json!({ "frames": 4800 }),
        engine_version: 1,
        name: "Zap",
        category: "scifi",
    })?;
    let path = project.path().to_path_buf();
    drop(project);

    let project = Project::open(&path)?;
    let library = project.library()?;
    assert_eq!(library.assets, std::slice::from_ref(&saved));
    assert_eq!(saved.origin, Origin::Procedural);
    assert_eq!((saved.variation, saved.request), (Some(2), Some(request)));
    assert_eq!(
        project.render_asset(&saved.id)?,
        audio,
        "stored without loss"
    );
    Ok(())
}

#[test]
fn importing_copies_and_editing_never_touches_the_source() -> Result {
    let dir = tempfile::tempdir()?;
    let mut project = Project::create(dir.path(), "Game")?;
    let original = outside_file(dir.path(), "Door slam.wav")?;
    let bytes = fs::read(&original)?;
    let asset = project.import(&original)?;
    assert_eq!(
        (asset.details.name.as_str(), asset.frames),
        ("Door slam", 4800)
    );
    let stored = project.source_path(&asset.id)?;
    assert_eq!(fs::read(&stored)?, bytes);

    let edits = [
        EditOp::Trim {
            start: 100,
            end: 1100,
        },
        EditOp::Reverse,
        EditOp::Gain { db: -6.0 },
    ];
    let edited = project.set_edits(&asset.id, &edits, Some((10, 5000)))?;
    assert_eq!(
        (edited.frames, edited.loop_start, edited.loop_end),
        (1000, Some(10), Some(1000))
    );
    assert_eq!(project.render_asset(&asset.id)?.frames(), 1000);
    assert!(
        project
            .set_edits(&asset.id, &[EditOp::Trim { start: 5, end: 5 }], None)
            .is_err()
    );

    let (first, second) = project.split(&asset.id, 250)?;
    assert_eq!((first.frames, second.frames), (250, 750));
    let mut joined = project.render_asset(&first.id)?.samples;
    joined.extend(project.render_asset(&second.id)?.samples);
    assert_eq!(joined, project.render_asset(&asset.id)?.samples);

    assert_eq!(fs::read(&stored)?, bytes, "source unchanged");
    assert_eq!(fs::read(&original)?, bytes, "original unchanged");
    Ok(())
}

#[test]
fn labels_collections_and_deletion() -> Result {
    let dir = tempfile::tempdir()?;
    let mut project = Project::create(dir.path(), "Game")?;
    let asset = project.import(&outside_file(dir.path(), "a.wav")?)?;
    project.create_collection("Level 1")?;
    let collection = project.library()?.collections.remove(0);
    let mut details = asset.details.clone();
    details.tags = vec![
        "metal".into(),
        " Metal ".into(),
        "door".into(),
        String::new(),
    ];
    details.collections = vec![collection.id.clone(), "nonsense".into()];
    details.favourite = true;
    let updated = project.update_details(&asset.id, &details)?;
    assert_eq!(updated.details.tags, ["door", "metal"]);
    assert_eq!(
        updated.details.collections,
        std::slice::from_ref(&collection.id)
    );
    details.name = "  ".into();
    assert!(project.update_details(&asset.id, &details).is_err());
    assert_eq!(
        project.asset(&asset.id)?,
        updated,
        "a rejected change changes nothing"
    );
    project.delete_collection(&collection.id)?;
    assert_eq!(project.library()?.assets.len(), 1);

    let (first, second) = project.split(&asset.id, 100)?;
    let stored = project.source_path(&asset.id)?;
    project.delete_asset(&asset.id)?;
    project.delete_asset(&first.id)?;
    assert!(stored.is_file(), "still used by the second half");
    project.delete_asset(&second.id)?;
    assert!(!stored.exists());
    assert!(
        project
            .path()
            .join("trash")
            .join(stored.file_name().ok_or("name")?)
            .is_file()
    );
    assert!(project.library()?.assets.is_empty());
    Ok(())
}

#[test]
fn missing_and_orphaned_files_are_recoverable() -> Result {
    let dir = tempfile::tempdir()?;
    let mut project = Project::create(dir.path(), "Game")?;
    let original = outside_file(dir.path(), "a.wav")?;
    let asset = project.import(&original)?;
    let stored = project.source_path(&asset.id)?;
    fs::rename(&stored, dir.path().join("moved.wav"))?;
    assert!(project.asset(&asset.id)?.missing);
    assert!(project.render_asset(&asset.id).is_err());
    let other = dir.path().join("other.wav");
    write_wav(&other, &tone(10), SampleDepth::Pcm16, None)?;
    assert!(project.relink(&asset.id, &other).is_err());
    assert!(
        !project
            .relink(&asset.id, &dir.path().join("moved.wav"))?
            .missing
    );

    fs::copy(&original, project.path().join("sources/stray.wav"))?;
    fs::write(project.path().join("sources/junk.wav"), b"junk")?;
    assert_eq!(project.library()?.orphans, 2);
    assert_eq!(project.recover_orphans()?, 1);
    assert_eq!(project.library()?.orphans, 1);
    assert_eq!(project.library()?.assets.len(), 2);
    Ok(())
}

#[test]
fn bad_imports_leave_nothing_behind() -> Result {
    let dir = tempfile::tempdir()?;
    let mut project = Project::create(dir.path(), "Game")?;
    fs::write(dir.path().join("fake.wav"), b"not audio")?;
    fs::write(dir.path().join("notes.txt"), b"text")?;
    assert!(project.import(&dir.path().join("fake.wav")).is_err());
    assert!(project.import(&dir.path().join("notes.txt")).is_err());
    assert!(project.import(&dir.path().join("absent.wav")).is_err());
    assert_eq!(fs::read_dir(project.path().join("sources"))?.count(), 0);
    assert!(project.library()?.assets.is_empty());
    Ok(())
}

#[test]
fn exports_are_named_recorded_and_kept_out_of_the_sources() -> Result {
    let dir = tempfile::tempdir()?;
    let mut project = Project::create(dir.path(), "Game")?;
    let asset = project.import(&outside_file(dir.path(), "Hit.wav")?)?;
    let record = project.export_asset(&asset.id, &settings())?;
    assert_eq!(record.error, None);
    assert_eq!(
        Path::new(&record.path),
        project.path().join("exports/Game_Hit.wav")
    );
    assert!(Path::new(&record.path).is_file());
    let inside = ExportSettings {
        folder: project
            .path()
            .join("sources")
            .to_string_lossy()
            .into_owned(),
        ..settings()
    };
    assert!(project.export_asset(&asset.id, &inside).is_err());
    let sneaky = ExportSettings {
        folder: format!("{}/exports/../sources/new", project.path().display()),
        ..settings()
    };
    assert!(project.export_asset(&asset.id, &sneaky).is_err());
    let bad = ExportSettings {
        sample_rate: 12_345,
        ..settings()
    };
    let failed = project.export_asset(&asset.id, &bad)?;
    assert!(failed.error.is_some());
    assert_eq!(project.exports()?.len(), 2);
    Ok(())
}

#[test]
fn batch_preview_reserves_names_and_protects_earlier_outputs() -> Result {
    let dir = tempfile::tempdir()?;
    let mut project = Project::create(dir.path(), "Game")?;
    let a = project.import(&outside_file(dir.path(), "A.wav")?)?;
    let b = project.import(&outside_file(dir.path(), "B.wav")?)?;
    let ids = [b.id, a.id];
    let mut config = settings();
    config.name_template = "Hit_{index}".to_owned();
    let preview = project.preview_exports(&ids, &config)?;
    assert_eq!(
        preview,
        [("Hit_01.wav".into(), false), ("Hit_02.wav".into(), false)]
    );
    for (index, id) in ids.iter().enumerate() {
        let result = project.export_asset(id, &Project::numbered(&config, index))?;
        assert!(Path::new(&result.path).ends_with(&preview[index].0));
    }
    config.replace = true;
    assert!(
        project
            .preview_exports(&ids, &config)?
            .iter()
            .all(|(_, exists)| *exists)
    );
    config.name_template = "Hit_01".to_owned();
    assert!(project.preview_exports(&ids, &config).is_err());
    config.replace = false;
    assert_eq!(
        project.preview_exports(&ids, &config)?,
        [
            ("Hit_01 (2).wav".into(), false),
            ("Hit_01 (3).wav".into(), false),
        ]
    );
    assert_eq!(
        project.exports()?.len(),
        2,
        "preview does not write files or history"
    );
    Ok(())
}
