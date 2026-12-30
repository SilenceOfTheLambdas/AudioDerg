use gtk::prelude::*;

pub fn install(window: &gtk::ApplicationWindow) -> Result<(), Box<dyn std::error::Error>> {
    let bar = gtk::HeaderBar::new();
    bar.set_widget_name("audioderg-title");
    bar.set_has_subtitle(false);
    bar.set_title(Some(ad_core::APP_NAME));
    bar.set_decoration_layout(Some(":minimize,maximize,close"));
    bar.set_show_close_button(true);

    // GTK cannot resolve the webview's CSS variables.
    let tokens = include_str!("../../src/design-system/tokens.css");
    let mut css = include_str!("titlebar.css").to_owned();
    for line in tokens.lines() {
        if let Some((name, value)) = line.trim().split_once(": ")
            && name.starts_with("--color-")
        {
            css = css.replace(&format!("var({name})"), value.trim_end_matches(';'));
        }
    }
    let provider = gtk::CssProvider::new();
    provider.load_from_data(css.as_bytes())?;
    gtk::StyleContext::add_provider_for_screen(
        &bar.screen().ok_or("missing GTK screen")?,
        &provider,
        gtk::STYLE_PROVIDER_PRIORITY_APPLICATION,
    );
    window.set_titlebar(Some(&bar));
    bar.show();
    Ok(())
}
