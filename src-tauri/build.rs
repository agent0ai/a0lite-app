fn main() {
    println!("cargo:rerun-if-changed=../ui");
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("macos") {
        println!("cargo:rerun-if-changed=src/drag.m");
        println!("cargo:rerun-if-changed=src/pdf.m");
        println!("cargo:rerun-if-changed=src/paste.m");
        println!("cargo:rustc-link-lib=framework=CoreGraphics");
        cc::Build::new()
            .file("src/drag.m")
            .file("src/pdf.m")
            .file("src/paste.m")
            .flag("-fobjc-arc")
            .compile("drag");
    }
    tauri_build::build()
}
