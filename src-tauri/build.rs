fn main() {
    println!("cargo:rustc-check-cfg=cfg(deck_hardware)");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("linux")
        && std::env::var_os("CARGO_FEATURE_PLAYER").is_none()
    {
        println!("cargo:rustc-cfg=deck_hardware");
    }
    tauri_build::build()
}
