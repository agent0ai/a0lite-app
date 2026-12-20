fn main() {
    println!("cargo:rerun-if-changed=../ui");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/drag.m");
        cc::Build::new()
            .file("src/drag.m")
            .flag("-fobjc-arc")
            .compile("drag");
    }
    tauri_build::build()
}
