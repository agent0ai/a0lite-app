//! One versioned JSON package, served from the same Tauri origin as the embedded UI.
use super::{err, Reply};
use semver::Version;
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    borrow::Cow,
    fs,
    path::{Path, PathBuf},
    process::Command,
    sync::{
        atomic::{AtomicBool, Ordering},
        Arc,
    },
};
use tauri::{
    utils::assets::{AssetKey, AssetsIter, CspHash},
    AppHandle, Assets, Context, Manager, Wry,
};

pub fn key() -> Option<&'static str> {
    option_env!("A0_UPDATER_PUBLIC_KEY")
        .map(str::trim)
        .filter(|k| !k.is_empty())
}
const RELEASES: &str = "https://github.com/agent0ai/a0lite-app/releases";

pub struct Content {
    pub root: PathBuf,
    pub version: Version,
    files: Value,
    trial: AtomicBool,
}

struct WebAssets {
    package: Arc<Content>,
}
impl Assets<Wry> for WebAssets {
    fn get(&self, key: &AssetKey) -> Option<Cow<'_, [u8]>> {
        self.package.files["ui"][key.as_ref().trim_start_matches('/')]
            .as_str()
            .map(|s| Cow::Borrowed(s.as_bytes()))
    }
    fn iter(&self) -> Box<AssetsIter<'_>> {
        Box::new(
            self.package.files["ui"]
                .as_object()
                .unwrap()
                .iter()
                .filter_map(|(name, data)| {
                    Some((
                        Cow::Owned(format!("/{name}")),
                        Cow::Borrowed(data.as_str()?.as_bytes()),
                    ))
                }),
        )
    }
    fn csp_hashes(&self, _path: &AssetKey) -> Box<dyn Iterator<Item = CspHash<'_>> + '_> {
        Box::new(std::iter::empty())
    }
}

fn download(path: &str) -> Reply<Vec<u8>> {
    let output = Command::new("curl")
        .args([
            "-q",
            "-fsSL",
            "--proto",
            "=https",
            "--max-time",
            "12",
            "--max-filesize",
            "16777216",
        ])
        .arg(format!("{RELEASES}/{path}"))
        .output()
        .map_err(err)?;
    if !output.status.success() {
        return Err("Could not download application content from GitHub".into());
    }
    Ok(output.stdout)
}

fn parse(bytes: &[u8], shell: &Version) -> Option<(Version, Value)> {
    let package: Value = serde_json::from_slice(bytes).ok()?;
    let version = Version::parse(package["version"].as_str()?).ok()?;
    if version.major != shell.major || version <= *shell {
        return None;
    }
    for key in ["index.html", "app.js", "style.css"] {
        package["ui"][key].as_str()?;
    }
    package["app.py"].as_str()?;
    package["plugin.json"].as_str()?;
    Some((version, package))
}

fn write(root: &Path, name: &str, bytes: &[u8]) -> Reply<()> {
    let temp = root.join(format!(".tmp-{}", super::stamp()));
    fs::write(&temp, bytes).map_err(err)?;
    fs::rename(temp, root.join(name)).map_err(err)
}

pub fn stage(root: &Path, current: &Version, manifest: &Value) -> Reply<()> {
    let target =
        Version::parse(manifest["version"].as_str().ok_or("Missing version")?).map_err(err)?;
    if target.major != current.major || target <= *current {
        return Err("Incompatible application version".into());
    }
    let bytes = download(&format!("download/v{target}/content.json"))?;
    if manifest["content_sha256"]
        != Sha256::digest(&bytes)
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>()
        || parse(&bytes, current).map(|p| p.0) != Some(target)
    {
        return Err("Application content failed verification".into());
    }
    write(root, "pending.json", &bytes)
}

pub fn load(context: &mut Context<Wry>) -> Arc<Content> {
    let shell = context.package_info().version.clone();
    let root = dirs::data_dir()
        .expect("Missing application data directory")
        .join(&context.config().identifier)
        .join(format!("shell-{}", shell.major));
    let mut package = Content {
        root,
        version: shell.clone(),
        files: Value::Null,
        trial: AtomicBool::new(false),
    };
    if key().is_some() && fs::create_dir_all(&package.root).is_ok() {
        // A reused installer may predate the current content for this shell generation.
        if fs::File::create_new(package.root.join("initialized")).is_ok() {
            if let Ok(bytes) = download("latest/download/latest.json") {
                if let Ok(manifest) = serde_json::from_slice(&bytes) {
                    let _ = stage(&package.root, &shell, &manifest);
                }
            }
        }
        for name in ["pending.json", "current.json"] {
            let path = package.root.join(name);
            let Ok(bytes) = fs::read(&path) else { continue };
            let trial = name == "pending.json";
            // Consume a trial once. A crash or failed boot keeps the previous package active.
            if trial && fs::remove_file(path).is_err() {
                continue;
            }
            if let Some((version, files)) = parse(&bytes, &shell) {
                package.version = version;
                package.files = files;
                package.trial.store(trial, Ordering::Relaxed);
                break;
            }
        }
    }
    let package = Arc::new(package);
    if !package.files.is_null() {
        context.set_assets(Box::new(WebAssets {
            package: package.clone(),
        }));
    }
    package
}

pub fn plugin(app: &AppHandle) -> (String, String) {
    let package = app.state::<Arc<Content>>();
    (
        package.files["app.py"]
            .as_str()
            .unwrap_or(super::PLUGIN)
            .into(),
        package.files["plugin.json"]
            .as_str()
            .unwrap_or(super::MANIFEST)
            .into(),
    )
}

pub fn watch(app: &AppHandle) {
    if app.state::<Arc<Content>>().trial.load(Ordering::Relaxed) {
        let app = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_secs(120));
            if app.state::<Arc<Content>>().trial.load(Ordering::Relaxed) {
                app.restart();
            }
        });
    }
}

#[tauri::command]
pub fn content_ready(app: AppHandle, success: bool) -> Reply<()> {
    let package = app.state::<Arc<Content>>();
    if package.trial.load(Ordering::Relaxed) {
        if !success {
            app.restart();
        }
        write(
            &package.root,
            "current.json",
            &serde_json::to_vec(&package.files).map_err(err)?,
        )?;
        package.trial.store(false, Ordering::Relaxed);
    }
    Ok(())
}

#[tauri::command]
pub fn desktop_version(app: AppHandle) -> String {
    app.state::<Arc<Content>>().version.to_string()
}
