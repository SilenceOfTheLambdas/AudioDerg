//! S6: can we store, read back and delete a secret through the OS secret service?
//! Each step is its own process, so `get` proves the value outlives `set`.
fn main() -> keyring::Result<()> {
    let entry = keyring::v1::Entry::new("dev.audioderg.spike", "test-entry")?;
    match std::env::args().nth(1).as_deref() {
        Some("set") => entry.set_password("not-a-real-key")?,
        Some("get") => println!("matches: {}", entry.get_password()? == "not-a-real-key"),
        Some("delete") => entry.delete_credential()?,
        Some("gone") => println!(
            "gone: {}",
            matches!(entry.get_password(), Err(keyring::Error::NoEntry))
        ),
        _ => eprintln!("usage: set|get|delete|gone"),
    }
    Ok(())
}
