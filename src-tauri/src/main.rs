mod content;
mod files;
#[cfg(target_os = "linux")]
use gtk::gio::prelude::FileExt;
use serde_json::{json, Value};
use std::{
    env, fs,
    io::{BufRead, BufReader, Read, Write},
    os::unix::fs::PermissionsExt,
    path::{Path, PathBuf},
    process::{ChildStdin, Command, Stdio},
    sync::Mutex,
    time::{SystemTime, UNIX_EPOCH},
};
use tauri::{ipc::Channel, AppHandle, Manager};
use tauri_plugin_updater::UpdaterExt;

type Reply<T> = Result<T, String>;
fn err(e: impl ToString) -> String {
    e.to_string()
}
fn stamp() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap()
        .as_nanos()
}
fn data(app: &AppHandle) -> PathBuf {
    app.path().app_data_dir().unwrap()
}
fn home(app: &AppHandle) -> PathBuf {
    data(app).join("agent")
}
fn host_command(name: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut cmd = Command::new(name);
    // AppRun's bundled libraries (notably libcrypto) can break system curl and CLI tools.
    if let Some(dir) = env::var_os("APPDIR").filter(|d| !d.is_empty()) {
        if let Some(paths) = env::var_os("LD_LIBRARY_PATH") {
            let host = env::split_paths(&paths)
                .filter(|path| !path.starts_with(&dir) && !path.as_os_str().is_empty());
            cmd.env_remove("LD_LIBRARY_PATH");
            if let Ok(paths) = env::join_paths(host) {
                if !paths.is_empty() {
                    cmd.env("LD_LIBRARY_PATH", paths);
                }
            }
        }
    }
    cmd
}
fn run(app: &AppHandle, name: impl AsRef<std::ffi::OsStr>) -> Command {
    let mut cmd = host_command(name);
    cmd.env_remove("A0LITE_SESSION")
        .env_remove("A0LITE")
        .env_remove("VIRTUAL_ENV")
        .env_remove("PYTHONHOME")
        .env_remove("PYTHONPATH")
        .env("A0LITE_HOME", home(app));
    cmd
}
fn cli(app: &AppHandle, cwd: &str) -> Reply<Command> {
    let root = data(app).join("runtime").canonicalize().map_err(err)?;
    let bin = root.join("env/bin");
    let mut cmd = run(app, bin.join("a0lite"));
    cmd.env(
        "PATH",
        env::join_paths(
            [bin.clone(), root.clone()]
                .into_iter()
                .chain(env::split_paths(&env::var_os("PATH").unwrap_or_default())),
        )
        .map_err(err)?,
    )
    .env("VIRTUAL_ENV", root.join("env"))
    .env("UV_PYTHON_INSTALL_DIR", root.join("python"))
    .current_dir(cwd)
    .stdin(Stdio::piped())
    .stdout(Stdio::piped());
    Ok(cmd)
}
const PLUGIN: &str = include_str!("../../plugin/app.py");
const MANIFEST: &str = include_str!("../../plugin/plugin.json");

fn runtime(
    app: &AppHandle,
    folder: &Path,
    action: &str,
    version: &str,
    progress: Option<&Channel<u8>>,
) -> Reply<Vec<u8>> {
    let mut child = run(app, "sh")
        .current_dir(folder)
        .args([
            "-c",
            include_str!("../runtime.sh"),
            "runtime",
            action,
            version,
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(err)?;
    // Drain diagnostics concurrently, even when the installer produces a lot of output.
    let output = std::thread::scope(|scope| {
        if let Some(channel) = progress {
            let stages = BufReader::new(child.stdout.take().unwrap());
            scope.spawn(move || {
                for line in stages.lines().map_while(Result::ok) {
                    if let Ok(step) = line.parse() {
                        let _ = channel.send(step);
                    }
                }
            });
        }
        child.wait_with_output()
    })
    .map_err(err)?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).into_owned());
    }
    Ok(output.stdout)
}

fn prepare_plugin(
    app: &AppHandle,
    folder: &Path,
    action: &str,
    progress: &Channel<u8>,
) -> Reply<()> {
    let (plugin, manifest) = content::plugin(app);
    fs::write(folder.join("app.py"), plugin).map_err(err)?;
    fs::write(folder.join("plugin.json"), manifest).map_err(err)?;
    if let Err(error) = runtime(app, folder, action, "", Some(progress)) {
        // Never treat a failed plugin refresh as verified on the next launch.
        let _ = fs::remove_file(folder.join("app.py"));
        return Err(error);
    }
    Ok(())
}

#[tauri::command]
async fn install(app: AppHandle, repair: bool, progress: Channel<u8>) -> Reply<String> {
    let base = data(&app);
    fs::create_dir_all(&base).map_err(err)?;
    fs::set_permissions(&base, fs::Permissions::from_mode(0o700)).map_err(err)?;
    let current = base.join("runtime");
    let default = app.path().home_dir().map_err(err)?.display().to_string();
    if !repair && current.is_symlink() {
        let folder = current
            .canonicalize()
            .map_err(|_| "Runtime missing. Reinstall it to continue.")?;
        if !folder.join("env/bin/a0lite").is_file() {
            return Err("Runtime damaged. Reinstall it to continue.".into());
        }
        let (plugin, manifest) = content::plugin(&app);
        if fs::read_to_string(folder.join("app.py")).ok() != Some(plugin)
            || fs::read_to_string(folder.join("plugin.json")).ok() != Some(manifest)
        {
            prepare_plugin(&app, &folder, "plugin", &progress)?;
        }
        return Ok(default);
    }
    let folder = base.join(format!("runtime-{}", stamp()));
    fs::create_dir_all(&folder).map_err(err)?;
    let prepare = || -> Reply<()> {
        prepare_plugin(&app, &folder, "install", &progress)?;
        let next = base.join("next");
        let _ = fs::remove_file(&next);
        std::os::unix::fs::symlink(&folder, &next).map_err(err)?;
        fs::rename(next, &current).map_err(err)
    };
    let old = fs::read_link(&current).ok();
    if let Err(e) = prepare() {
        let _ = fs::remove_dir_all(&folder);
        return Err(e);
    }
    if let Some(old) = old.filter(|p| {
        p.parent() == Some(&base)
            && p.file_name()
                .unwrap()
                .to_string_lossy()
                .starts_with("runtime-")
    }) {
        let _ = fs::remove_dir_all(old);
    }
    Ok(default)
}
#[tauri::command]
fn reset(app: AppHandle) -> Reply<String> {
    let backup = home(&app).join(format!("backup-{}", stamp()));
    fs::create_dir_all(&backup).map_err(err)?;
    for name in ["config", "trust.json"] {
        let file = home(&app).join(name);
        if file.exists() {
            fs::rename(file, backup.join(name)).map_err(err)?;
        }
    }
    Ok(backup.display().to_string())
}
type Login = Mutex<Option<ChildStdin>>;

#[tauri::command]
fn cancel_login(app: AppHandle) {
    if let Some(stdin) = app.state::<Login>().lock().unwrap().as_mut() {
        let _ = stdin.write_all(b"\n");
    }
}

#[tauri::command]
async fn login(app: AppHandle, events: Channel<Value>) -> Reply<()> {
    let state = app.state::<Login>();
    let mut child = {
        let mut active = state.lock().unwrap();
        if active.is_some() {
            return Err("Sign-in already in progress".into());
        }
        let mut child = cli(&app, "/")?.arg("app-login").spawn().map_err(err)?;
        *active = child.stdin.take();
        child
    };
    let mut error = "ChatGPT sign-in did not complete.".to_string();
    for line in BufReader::new(child.stdout.take().unwrap())
        .lines()
        .map_while(Result::ok)
    {
        if let Ok(event) = serde_json::from_str::<Value>(&line) {
            if let Some(message) = event["error"].as_str() {
                error = message.to_owned();
            } else if events.send(event).is_err() {
                break;
            }
        }
    }
    state.lock().unwrap().take();
    if child.wait().map_err(err)?.success() {
        Ok(())
    } else {
        Err(error)
    }
}

#[tauri::command]
fn open_login() -> Reply<()> {
    open_link("https://auth.openai.com/codex/device".into())
}

#[tauri::command]
fn open_link(url: String) -> Reply<()> {
    let url = tauri::Url::parse(&url).map_err(err)?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Unsupported link".into());
    }
    host_command(if cfg!(target_os = "macos") {
        "/usr/bin/open"
    } else {
        "xdg-open"
    })
    .arg(url.as_str())
    .spawn()
    .map_err(err)?;
    Ok(())
}

#[tauri::command]
async fn project(app: AppHandle, cwd: String, request: Value) -> Reply<Value> {
    let mut child = cli(&app, &cwd)?
        .arg("app-state")
        .stderr(Stdio::piped())
        .spawn()
        .map_err(err)?;
    writeln!(child.stdin.take().unwrap(), "{request}").map_err(err)?;
    let out = child.wait_with_output().map_err(err)?;
    if !out.status.success() {
        return Err(String::from_utf8_lossy(&out.stderr).into_owned());
    }
    serde_json::from_slice(&out.stdout).map_err(err)
}
#[tauri::command]
async fn turn(
    app: AppHandle,
    cwd: String,
    session: Option<String>,
    text: String,
    events: Channel<Value>,
) -> Reply<()> {
    // Reading a Pipe blocks for the whole turn. Keep async workers free for other chats and Stop.
    tauri::async_runtime::spawn_blocking(move || {
        let mut cmd = cli(&app, &cwd)?;
        cmd.arg("--isolated");
        if let Some(id) = session {
            cmd.args(["resume", &id]);
        }
        let mut child = cmd.arg("pipe").spawn().map_err(err)?;
        let slash = text.starts_with('/');
        let request = if slash {
            json!({"command":text})
        } else {
            json!({"message":text})
        };
        writeln!(child.stdin.take().unwrap(), "{request}").map_err(err)?;
        let mut done = false;
        for line in BufReader::new(child.stdout.take().unwrap()).lines() {
            let event: Value = serde_json::from_str(&line.map_err(err)?).map_err(err)?;
            done |= event.get("done").is_some()
                || event.get("error").is_some()
                || (slash && event.get("code").is_some());
            if events.send(event).is_err() {
                let _ = child.kill();
                break;
            }
        }
        let status = child.wait().map_err(err)?;
        if !done || !status.success() {
            return Err(format!(
                "Agent ended before completing the request ({status})."
            ));
        }
        Ok(())
    })
    .await
    .map_err(err)?
}
#[tauri::command]
async fn stop(app: AppHandle, cwd: String, session: String) -> Reply<()> {
    if !cli(&app, &cwd)?
        .args([format!("--session={session}"), "stop".into()])
        .status()
        .map_err(err)?
        .success()
    {
        return Err("Session is no longer active".into());
    }
    Ok(())
}
#[cfg(target_os = "macos")]
#[tauri::command]
fn copy_text(text: String) -> Reply<()> {
    let mut child = Command::new("/usr/bin/pbcopy")
        .stdin(Stdio::piped())
        .spawn()
        .map_err(err)?;
    child
        .stdin
        .take()
        .unwrap()
        .write_all(text.as_bytes())
        .map_err(err)?;
    if !child.wait().map_err(err)?.success() {
        return Err("Could not copy text".into());
    }
    Ok(())
}
#[cfg(target_os = "macos")]
#[tauri::command]
fn paste(app: AppHandle) -> Reply<Value> {
    let dir = data(&app).join("screenshots");
    fs::create_dir_all(&dir).map_err(err)?;
    let file = dir.join(format!("Screenshot-{}.png", stamp()));
    let output = Command::new("/usr/bin/osascript")
        .args(["-l", "JavaScript", "-e", include_str!("../paste.js")])
        .arg(file)
        .output()
        .map_err(err)?;
    if !output.status.success() {
        return Err("Could not paste clipboard".into());
    }
    serde_json::from_slice(&output.stdout).map_err(err)
}
#[cfg(target_os = "linux")]
#[tauri::command]
fn copy_text(text: String) {
    gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD).set_text(&text);
}
#[cfg(target_os = "linux")]
#[tauri::command]
fn paste(app: AppHandle) -> Reply<Value> {
    let board = gtk::Clipboard::get(&gtk::gdk::SELECTION_CLIPBOARD);
    let paths: Vec<_> = board
        .wait_for_uris()
        .iter()
        .filter_map(|uri| gtk::gio::File::for_uri(uri).path())
        .collect();
    if !paths.is_empty() {
        return Ok(json!({"files":paths}));
    }
    if let Some(image) = board.wait_for_image() {
        let dir = data(&app).join("screenshots");
        fs::create_dir_all(&dir).map_err(err)?;
        let file = dir.join(format!("Screenshot-{}.png", stamp()));
        image.savev(&file, "png", &[]).map_err(err)?;
        return Ok(json!({"files":[file]}));
    }
    Ok(json!({"text":board.wait_for_text().unwrap_or_default().as_str()}))
}
#[tauri::command]
async fn runtime_update(
    app: AppHandle,
    target: Option<String>,
    progress: Channel<u8>,
) -> Reply<String> {
    let folder = data(&app).join("runtime").canonicalize().map_err(err)?;
    let output = runtime(&app, &folder, "check", "", None)?;
    let plan: Value = serde_json::from_slice(&output).map_err(err)?;
    let changes = plan["changes"]
        .as_array()
        .ok_or("Unknown uv update format")?;
    let Some(change) = changes
        .iter()
        .find(|c| c["name"] == "a0lite" && c["action"] == "installed")
    else {
        return Ok(String::new());
    };
    let version = change["version"]
        .as_str()
        .ok_or("Missing runtime version")?;
    if let Some(target) = target {
        if target != version {
            return Err("Runtime release changed. Check again.".into());
        }
        runtime(&app, &folder, "update", version, Some(&progress))?;
    }
    Ok(version.to_owned())
}

#[tauri::command]
async fn update(
    app: AppHandle,
    target: Option<String>,
    progress: Channel<u8>,
) -> Reply<Option<String>> {
    let Some(key) = content::key() else {
        return Ok(None);
    };
    let package = app.state::<std::sync::Arc<content::Content>>();
    let current = package.version.clone();
    let updater = app
        .updater_builder()
        .pubkey(key)
        .version_comparator(move |_, release| release.version > current)
        .build()
        .map_err(err)?;
    let Some(release) = updater.check().await.map_err(err)? else {
        return Ok(Some(String::new()));
    };
    if let Some(target) = target {
        if target != release.version {
            return Err("Desktop release changed. Check again.".into());
        }
        let next = semver::Version::parse(&target).map_err(err)?;
        let _ = progress.send(2);
        if next.major == package.version.major {
            content::stage(&package.root, &package.version, &release.raw_json)?;
            let _ = progress.send(3);
        } else {
            release
                .download_and_install(
                    |_, _| {},
                    || {
                        let _ = progress.send(3);
                    },
                )
                .await
                .map_err(err)?;
        }
        app.restart();
    }
    Ok(Some(release.version))
}
// Only serve images, never arbitrary local files or navigable HTML.
fn preview(uri: &tauri::http::Uri) -> Option<tauri::http::Response<Vec<u8>>> {
    const LIMIT: u64 = 64 * 1024 * 1024;
    let path = percent_encoding::percent_decode_str(uri.path())
        .decode_utf8()
        .ok()?;
    let path = Path::new(path.as_ref());
    let meta = path.metadata().ok()?;
    if !meta.is_file() || meta.len() == 0 || meta.len() > LIMIT {
        return None;
    }
    let mut bytes = Vec::new();
    fs::File::open(path)
        .ok()?
        .take(LIMIT + 1)
        .read_to_end(&mut bytes)
        .ok()?;
    if bytes.len() as u64 > LIMIT {
        return None;
    }
    let mime = if path.extension()?.eq_ignore_ascii_case("svg") {
        let xml = std::str::from_utf8(&bytes).ok()?.trim_start();
        let root = if xml.starts_with("<?xml") {
            xml.split_once("?>")?.1.trim_start()
        } else {
            xml
        };
        if !root.starts_with("<svg") {
            return None;
        }
        "image/svg+xml"
    } else {
        let mime = infer::get(&bytes)?.mime_type();
        if !mime.starts_with("image/") {
            return None;
        }
        mime
    };
    tauri::http::Response::builder()
        .header("Content-Type", mime)
        .header("X-Content-Type-Options", "nosniff")
        .header("Content-Security-Policy", "default-src 'none'; sandbox")
        .body(bytes)
        .ok()
}

fn main() {
    let mut context = tauri::generate_context!();
    let content = content::load(&mut context);
    tauri::Builder::default()
        .manage(files::DragCache::default())
        .manage(content)
        .setup(|app| {
            content::watch(app.handle());
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol("preview", |_, request, responder| {
            tauri::async_runtime::spawn_blocking(move || {
                responder.respond(preview(request.uri()).unwrap_or_else(|| {
                    tauri::http::Response::builder()
                        .status(404)
                        .body(Vec::new())
                        .unwrap()
                }));
            });
        })
        .manage(Login::default())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .invoke_handler(tauri::generate_handler![
            content::desktop_version,
            content::content_ready,
            install,
            reset,
            project,
            turn,
            stop,
            paste,
            copy_text,
            files::missing_files,
            files::open_file,
            files::save_files,
            files::prepare_drag,
            files::drag_file,
            update,
            runtime_update,
            login,
            cancel_login,
            open_login,
            open_link
        ])
        .build(context)
        .expect("A0 Lite desktop")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                app.state::<files::DragCache>().clear();
            }
        });
}
