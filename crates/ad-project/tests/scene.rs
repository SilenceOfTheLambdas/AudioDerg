use ad_core::{AssetKind, Mood, SceneRequest};
use ad_media::NoteCache;
use ad_project::Project;

type Result = std::result::Result<(), Box<dyn std::error::Error>>;

#[test]
fn a_soundscape_survives_reopening_and_can_be_kept_as_looping_music() -> Result {
    let dir = tempfile::tempdir()?;
    let mut project = Project::create(dir.path(), "Scene")?;
    assert_eq!(project.scene()?, None);

    let mut scene = ad_media::write_scene(SceneRequest {
        mood: Mood::Calm,
        key: 0,
        secs: 5.0,
        looped: true,
        seed: 4,
    })?;
    scene.bars = 2;
    scene.tempo = 160.0;
    let saved = project.save_scene(scene)?;
    let path = project.path().to_path_buf();
    drop(project);
    let mut project = Project::open(&path)?;
    assert_eq!(project.scene()?, Some(saved.clone()));

    let audio = ad_media::render_scene(&saved, &mut NoteCache::default());
    let asset = project.keep_scene(&audio, &saved, 2, "Calm bed")?;
    assert_eq!(asset.details.kind, AssetKind::Music);
    assert_eq!((asset.channels, asset.frames), (2, 144_000));
    assert_eq!((asset.loop_start, asset.loop_end), (Some(0), Some(144_000)));
    assert_eq!((asset.variation, asset.request), (None, None));
    assert_eq!(project.render_asset(&asset.id)?.samples, audio.samples);
    Ok(())
}
