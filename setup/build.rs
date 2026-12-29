// Puts Ash's installer (built first, by `tauri build`) inside this program.
fn main() {
    println!("cargo:rerun-if-env-changed=ASH_INSTALLER");
    println!("cargo:rerun-if-changed=build.rs");
    let out = std::path::PathBuf::from(std::env::var_os("OUT_DIR").expect("OUT_DIR")).join("installer.bin");
    match std::env::var_os("ASH_INSTALLER") {
        Some(p) => {
            println!("cargo:rerun-if-changed={}", p.to_string_lossy());
            std::fs::copy(&p, &out).expect("ASH_INSTALLER must point to Ash's installer");
        }
        None => std::fs::write(&out, b"").expect("write"),
    }
    if std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("windows") {
        let mut r = tauri_winres::WindowsResource::new();
        r.set_icon("../src-tauri/icons/icon.ico");
        r.set("CompanyName", "Manav Dabhi").set("ProductName", "Ash").set("FileDescription", "Ash Setup");
        // Not an installer needing administrator rights, whatever its name suggests to Windows.
        r.set_manifest(
            r#"<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"><trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo><application xmlns="urn:schemas-microsoft-com:asm.v3"><windowsSettings><dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2</dpiAwareness></windowsSettings></application></assembly>"#,
        );
        r.compile().expect("resources");
    }
}
