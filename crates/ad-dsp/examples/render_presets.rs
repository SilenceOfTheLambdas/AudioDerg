//! Writes every preset as a raw mono f32 file for listening or inspection:
//! `cargo run --release -p ad-dsp --example render_presets -- OUT_DIR`
//! Then e.g. `ffplay -f f32le -ar 48000 -ch_layout mono OUT_DIR/scifi.laser.f32`
use std::io::Write;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let dir = std::path::PathBuf::from(
        std::env::args()
            .nth(1)
            .ok_or("usage: render_presets OUT_DIR")?,
    );
    std::fs::create_dir_all(&dir)?;
    for p in ad_dsp::presets()? {
        let out =
            ad_dsp::render(&p.recipe(48_213_907, 0, p.duration_secs(), p.default_macros())?);
        let mut file = std::fs::File::create(dir.join(format!("{}.f32", p.id())))?;
        for s in &out.samples {
            file.write_all(&s.to_le_bytes())?;
        }
        println!(
            "{:24} {:5.2} s  peak {:.2}  limited {:.1} dB",
            p.id(),
            p.duration_secs(),
            out.peak,
            out.limited_db
        );
    }
    Ok(())
}
