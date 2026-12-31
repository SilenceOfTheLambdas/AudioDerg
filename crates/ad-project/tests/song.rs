use ad_core::{
    ClipSource, ComposeRequest, ExportFormat, ExportSettings, Instrument, Mood, Part, Pattern,
    SampleDepth, Song, SongClip, Track,
};
use ad_project::Project;

type Result = std::result::Result<(), Box<dyn std::error::Error>>;

fn settings() -> ExportSettings {
    ExportSettings {
        format: ExportFormat::Wav,
        sample_rate: 48_000,
        depth: SampleDepth::Pcm16,
        quality: 0.6,
        channels: 2,
        normalize_db: None,
        folder: String::new(),
        name_template: String::new(),
        replace: false,
    }
}

#[test]
fn the_song_survives_reopening_and_exports() -> Result {
    let dir = tempfile::tempdir()?;
    let mut project = Project::create(dir.path(), "Song")?;
    assert_eq!(project.song()?, Song::default());
    assert!(project.export_song(&settings(), "song", true).is_err());

    let request = ComposeRequest {
        mood: Mood::Heroic,
        bars: 2,
        seed: 3,
    };
    let composed = ad_media::add_loop(&Song::default(), request)?;
    let saved = project.save_song(composed)?;
    let path = project.path().to_path_buf();
    drop(project);
    let mut project = Project::open(&path)?;
    assert_eq!(project.song()?, saved);

    let pattern = format!("pattern:{}", saved.patterns[0].id);
    for what in ["song", "region", &pattern] {
        let record = project.export_song(&settings(), what, true)?;
        assert_eq!(record.error, None);
        let audio = ad_media::decode(record.path.as_ref())?;
        assert_eq!((audio.channels, audio.frames()), (2, 192_000));
    }
    assert!(
        project
            .export_song(&settings(), "pattern:gone", true)
            .is_err()
    );
    let names: Vec<_> = project
        .exports()?
        .into_iter()
        .map(|e| e.asset_name)
        .collect();
    assert_eq!(names, ["Pattern", "Loop region", "Mixdown"]);
    Ok(())
}

#[test]
fn deleting_a_sound_takes_it_out_of_the_song() -> Result {
    let dir = tempfile::tempdir()?;
    let mut project = Project::create(dir.path(), "Delete")?;
    let source = dir.path().join("hit.wav");
    let audio = ad_media::Audio {
        channels: 1,
        rate: 48_000,
        samples: vec![0.5; 480],
    };
    ad_media::write_wav(&source, &audio, SampleDepth::Pcm16, None)?;
    let id = project.import(&source)?.id;
    let song = Song {
        patterns: vec![Pattern {
            id: "p".into(),
            name: "A".into(),
            bars: 1,
            swing: 0.0,
            seed: None,
            parts: vec![Part {
                name: "pad".into(),
                instrument: Instrument::Sample {
                    asset_id: id.clone(),
                },
                notes: Vec::new(),
                locked: false,
            }],
        }],
        tracks: vec![Track {
            id: "t".into(),
            name: "T".into(),
            color: "#fff".into(),
            gain_db: 0.0,
            pan: 0.0,
            mute: false,
            solo: false,
            clips: vec![SongClip {
                id: "c".into(),
                source: ClipSource::Asset { id: id.clone() },
                start: 0,
                source_in: 0,
                length: 480,
                gain_db: 0.0,
                fade_in: 0,
                fade_out: 0,
            }],
        }],
        ..Song::default()
    };
    project.save_song(song.clone())?;

    let usage = project.asset_usage(&id)?;
    assert_eq!(
        (usage.clips, usage.tracks, usage.patterns),
        (1, vec!["T".into()], vec!["A".into()])
    );

    // Either the whole deletion happens or none of it.
    let db = rusqlite::Connection::open(project.path().join("project.db"))?;
    db.execute("UPDATE song SET json = 'not a song'", [])?;
    assert!(project.delete_asset(&id).is_err());
    assert_eq!(project.library()?.assets.len(), 1);
    assert!(project.source_path(&id)?.is_file());
    project.save_song(song.clone())?;

    project.delete_asset(&id)?;
    let after = project.song()?;
    assert!(after.tracks[0].clips.is_empty() && after.patterns[0].parts.is_empty());
    let trash = project.library()?.trash;
    assert_eq!(trash.len(), 1);
    assert_eq!(trash[0].id, id);

    let restored = project.restore_asset(&id)?;
    assert_eq!((restored.restored, restored.skipped), (2, 0));
    assert_eq!(project.song()?, song.validated()?);
    assert!(project.source_path(&id)?.is_file());
    assert!(project.library()?.trash.is_empty());

    // What was put on the track since is left alone.
    project.delete_asset(&id)?;
    let mut later = project.song()?;
    let other = project.import(&source)?.id;
    later.tracks[0].clips.push(SongClip {
        id: "d".into(),
        source: ClipSource::Asset { id: other },
        start: 100,
        source_in: 0,
        length: 480,
        gain_db: 0.0,
        fade_in: 0,
        fade_out: 0,
    });
    project.save_song(later.clone())?;
    let restored = project.restore_asset(&id)?;
    assert_eq!((restored.restored, restored.skipped), (1, 1));
    assert_eq!(project.song()?.tracks[0].clips, later.tracks[0].clips);
    Ok(())
}
