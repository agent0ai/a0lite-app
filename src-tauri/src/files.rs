use crate::{err, host_command, Reply};
use base64::prelude::*;
use std::{
    collections::HashMap,
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
    sync::Mutex,
    time::Duration,
};
use tauri::{
    async_runtime::{block_on, spawn_blocking},
    Manager, Url, WebviewWindow,
};
use tauri_plugin_dialog::DialogExt;
use tempfile::{NamedTempFile, TempDir};

#[tauri::command]
pub async fn missing_files(paths: Vec<String>) -> Reply<Vec<String>> {
    spawn_blocking(move || paths.into_iter().filter(|s| local(s).is_err()).collect())
        .await
        .map_err(err)
}

fn local(source: &str) -> Reply<PathBuf> {
    let path = Path::new(source);
    if !path.is_absolute() || !(path.is_file() || path.is_dir()) {
        return Err("File unavailable".into());
    }
    Ok(path.to_owned())
}

#[tauri::command]
pub async fn open_file(source: String, reveal: bool) -> Reply<()> {
    spawn_blocking(move || {
        let path = local(&source)?;
        let real = path.canonicalize().map_err(err)?;
        use std::os::unix::fs::PermissionsExt;
        if !reveal
            && ((real.is_file() && real.metadata().map_err(err)?.permissions().mode() & 0o111 != 0)
                || real.components().any(|part| {
                    matches!(
                        Path::new(part.as_os_str())
                            .extension()
                            .and_then(|s| s.to_str())
                            .unwrap_or_default()
                            .to_ascii_lowercase()
                            .as_str(),
                        "app" | "desktop" | "command" | "workflow" | "pkg" | "action" | "scpt"
                    )
                }))
        {
            return Err("Use Show in folder for executable files".into());
        }
        #[cfg(target_os = "macos")]
        let status = {
            let mut cmd = host_command("/usr/bin/open");
            if reveal {
                cmd.arg("-R");
            }
            cmd.arg(path).status()
        };
        #[cfg(target_os = "linux")]
        let status = host_command("xdg-open")
            .arg(if reveal {
                path.parent().unwrap_or(&path)
            } else {
                &path
            })
            .status();
        if status.map_err(err)?.success() {
            Ok(())
        } else {
            Err("Could not open file".into())
        }
    })
    .await
    .map_err(err)?
}

fn inline(source: &str) -> Option<(&str, &str)> {
    let (header, bytes) = source.split_once(',')?;
    let ext = match header.to_ascii_lowercase().as_str() {
        "data:image/png;base64" => "png",
        "data:image/jpeg;base64" | "data:image/jpg;base64" => "jpg",
        "data:image/gif;base64" => "gif",
        "data:image/webp;base64" => "webp",
        "data:image/avif;base64" => "avif",
        "data:image/bmp;base64" => "bmp",
        _ => return None,
    };
    Some((ext, bytes))
}

fn remote(source: &str) -> Reply<Url> {
    Url::parse(source)
        .ok()
        .filter(|u| {
            matches!(u.scheme(), "http" | "https")
                && u.username().is_empty()
                && u.password().is_none()
        })
        .ok_or_else(|| "Unsupported URL".into())
}

fn filename(source: &str) -> Reply<String> {
    if source.starts_with('/') {
        return Path::new(source)
            .file_name()
            .and_then(|s| s.to_str())
            .map(str::to_owned)
            .ok_or_else(|| "Invalid name".into());
    }
    if let Some((ext, _)) = inline(source) {
        return Ok(format!("Image.{ext}"));
    }
    let url = remote(source)?;
    let part = url.path().rsplit('/').next().unwrap_or_default();
    let name = percent_encoding::percent_decode_str(part).decode_utf8_lossy();
    let name = name.trim_start_matches(['.', ' ']);
    if name.is_empty()
        || name.len() > 220
        || name.contains(['/', '\\'])
        || name.contains(char::is_control)
    {
        return Ok("Download".into());
    }
    Ok(name.into())
}

async fn download(url: Url, file: &mut NamedTempFile) -> Reply<()> {
    // Share the updater’s rustls provider even before the first update check.
    #[allow(deprecated)]
    let _ = rustls::crypto::ring::default_provider().install_default();
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(180))
        .build()
        .map_err(err)?;
    let mut res = client
        .get(url)
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| err(e.without_url()))?;
    let mut left = 1024 * 1024 * 1024usize;
    while let Some(bytes) = res.chunk().await.map_err(|e| err(e.without_url()))? {
        left = left
            .checked_sub(bytes.len())
            .ok_or("Download exceeds 1 GiB")?;
        file.write_all(&bytes).map_err(err)?;
    }
    Ok(())
}

fn copy_tree(from: &Path, to: &Path) -> Reply<()> {
    for entry in fs::read_dir(from).map_err(err)? {
        let entry = entry.map_err(err)?;
        let target = to.join(entry.file_name());
        let kind = entry.file_type().map_err(err)?;
        if kind.is_dir() {
            fs::create_dir(&target).map_err(err)?;
            copy_tree(&entry.path(), &target)?;
        } else if kind.is_file() {
            fs::copy(entry.path(), target).map_err(err)?;
        } else {
            return Err("Folder contains a link or special file".into());
        }
    }
    Ok(())
}

// Reserve each name exclusively, including when a batch contains equal basenames.
fn save(source: &str, dir: &Path, name: &str, unique: bool) -> Reply<PathBuf> {
    let folder = source.starts_with('/') && local(source)?.is_dir();
    if folder
        && dir
            .canonicalize()
            .map_err(err)?
            .starts_with(fs::canonicalize(source).map_err(err)?)
    {
        return Err("Choose a destination outside the source folder".into());
    }
    let mut temp = if folder {
        None
    } else {
        let mut file = NamedTempFile::new_in(dir).map_err(err)?;
        if source.starts_with('/') {
            let mut input = fs::File::open(source).map_err(err)?;
            io::copy(&mut input, &mut file).map_err(err)?;
        } else if let Some((_, data)) = inline(source) {
            let bytes = BASE64_STANDARD.decode(data).map_err(err)?;
            if !infer::is_image(&bytes) {
                return Err("Invalid image".into());
            }
            file.write_all(&bytes).map_err(err)?;
        } else {
            block_on(download(remote(source)?, &mut file))?;
        }
        Some(file)
    };
    let (stem, ext) = name
        .rfind('.')
        .filter(|i| !folder && *i > 0)
        .map(|i| name.split_at(i))
        .unwrap_or((name, ""));
    for n in 1..=10000 {
        let target = if n == 1 {
            dir.join(name)
        } else {
            dir.join(format!("{stem} ({n}){ext}"))
        };
        let result = if let Some(file) = temp.take() {
            file.persist_noclobber(&target).map(|_| ()).map_err(|e| {
                temp = Some(e.file);
                e.error
            })
        } else {
            fs::create_dir(&target)
        };
        match result {
            Ok(()) => {
                if folder {
                    if let Err(e) = copy_tree(Path::new(source), &target) {
                        let _ = fs::remove_dir_all(&target);
                        return Err(e);
                    }
                }
                return Ok(target);
            }
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists && unique => continue,
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => {
                return Err("Choose a new filename".into())
            }
            Err(e) => return Err(err(e)),
        }
    }
    Err("Too many duplicate names".into())
}

#[tauri::command]
pub async fn save_files(window: WebviewWindow, sources: Vec<String>) -> Reply<Option<String>> {
    spawn_blocking(move || {
        let Some(first) = sources.first() else {
            return Ok(None);
        };
        let picker = window.dialog().file().set_parent(&window);
        let batch = sources.len() > 1 || (first.starts_with('/') && Path::new(first).is_dir());
        let chosen = if batch {
            picker.blocking_pick_folder()
        } else {
            picker.set_file_name(filename(first)?).blocking_save_file()
        };
        let Some(chosen) = chosen else {
            return Ok(None);
        };
        let path = chosen.into_path().map_err(err)?;
        if !batch {
            save(
                first,
                path.parent().ok_or("Invalid destination")?,
                path.file_name()
                    .and_then(|s| s.to_str())
                    .ok_or("Invalid filename")?,
                false,
            )?;
            return Ok(Some("Saved".into()));
        }
        let mut count = 0;
        let mut failure = None;
        for source in &sources {
            let result = filename(source).and_then(|name| {
                save(source, &path, &name, true).map_err(|e| format!("{name}: {e}"))
            });
            match result {
                Ok(_) => count += 1,
                Err(e) => {
                    failure.get_or_insert(e);
                }
            }
        }
        let mut report = format!("Saved {count} of {}", sources.len());
        if let Some(reason) = failure {
            report.push_str(&format!(" · {reason}"));
        }
        Ok(Some(report))
    })
    .await
    .map_err(err)?
}

#[derive(Default)]
pub struct DragCache(Mutex<HashMap<[u8; 32], (TempDir, PathBuf)>>);

impl DragCache {
    pub fn clear(&self) {
        self.0.lock().unwrap().clear();
    }
}

// A slow fetch may outlive the gesture. Let the webview check before starting a drag.
#[tauri::command]
pub async fn prepare_drag(window: WebviewWindow, source: String) -> Reply<PathBuf> {
    spawn_blocking(move || {
        use sha2::{Digest, Sha256};
        let key: [u8; 32] = Sha256::digest(source.as_bytes()).into();
        let cache = window.state::<DragCache>();
        if let Some((_, path)) = cache.0.lock().unwrap().get(&key) {
            if path.is_file() {
                return Ok(path.clone());
            }
        }
        let dir = tempfile::tempdir().map_err(err)?;
        let path = save(&source, dir.path(), &filename(&source)?, false)?;
        cache.0.lock().unwrap().insert(key, (dir, path.clone()));
        Ok(path)
    })
    .await
    .map_err(err)?
}

#[tauri::command]
pub async fn drag_file(window: WebviewWindow, source: String) -> Reply<()> {
    spawn_blocking(move || {
        let path = local(&source)?;
        let (tx, rx) = std::sync::mpsc::channel();
        let win = window.clone();
        window
            .run_on_main_thread(move || {
                let _ = tx.send(start_drag(win, &path));
            })
            .map_err(err)?;
        rx.recv().map_err(err)?
    })
    .await
    .map_err(err)?
}

#[cfg(target_os = "linux")]
fn start_drag(window: WebviewWindow, path: &Path) -> Reply<()> {
    use gtk::{gdk, prelude::*};
    let widget = window.gtk_window().map_err(err)?;
    let surface = widget.window().ok_or("No window")?;
    let pointer = surface
        .display()
        .default_seat()
        .and_then(|s| s.pointer())
        .ok_or("No pointer")?;
    let (_, x, y, mask) = surface.device_position(&pointer);
    if !mask.contains(gdk::ModifierType::BUTTON1_MASK) {
        return Err("Hold to drag".into());
    }
    let targets = gtk::TargetList::new(&[]);
    targets.add_uri_targets(0);
    let drag = widget
        .drag_begin_with_coordinates(&targets, gdk::DragAction::COPY, 1, None, x, y)
        .ok_or("Cannot drag file")?;
    drag.drag_set_icon_name("text-x-generic", 0, 0);
    let uri = gtk::gio::File::for_path(path).uri();
    let data = widget.connect_drag_data_get(move |_, _, selection, _, _| {
        selection.set_uris(&[&uri]);
    });
    let handlers = std::rc::Rc::new(std::cell::RefCell::new(None));
    let end = handlers.clone();
    let id = widget.connect_drag_end(move |widget, _| {
        if let Some((data, id)) = end.take() {
            widget.disconnect(data);
            widget.disconnect(id);
        }
    });
    handlers.replace(Some((data, id)));
    // GTK consumes the release during DnD. Without it WebKit ignores the next press.
    window
        .with_webview(move |webview| {
            use gtk::glib::translate::IntoGlibPtr;
            let view = webview.inner();
            let Some(surface) = view.window() else { return };
            let mut release = gdk::Event::new(gdk::EventType::ButtonRelease)
                .downcast::<gdk::EventButton>()
                .unwrap();
            release.set_device(
                surface
                    .display()
                    .default_seat()
                    .and_then(|s| s.pointer())
                    .as_ref(),
            );
            let event = release.as_mut();
            event.window = surface.into_glib_ptr();
            event.button = 1;
            event.state = gdk::ModifierType::BUTTON1_MASK.bits();
            event.x = -1.;
            event.y = -1.;
            view.event(&release);
        })
        .map_err(err)?;
    Ok(())
}

#[cfg(target_os = "macos")]
fn start_drag(window: WebviewWindow, path: &Path) -> Reply<()> {
    use std::ffi::{c_char, c_void, CString};
    extern "C" {
        fn drag_attachment(window: *mut c_void, path: *const c_char) -> bool;
    }
    let path = CString::new(path.as_os_str().as_encoded_bytes()).map_err(err)?;
    if unsafe { drag_attachment(window.ns_window().map_err(err)?, path.as_ptr()) } {
        Ok(())
    } else {
        Err("Hold to drag".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copies_never_clobber() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path();
        let name = "a ž.txt";
        let file = dir.join(name);
        fs::write(&file, "first").unwrap();
        let source = file.to_str().unwrap();
        assert!(save(source, dir, name, false).is_err());
        let copy = save(source, dir, name, true).unwrap();
        assert_eq!(copy, dir.join("a ž (2).txt"));
        fs::write(&file, "second").unwrap();
        assert_eq!(fs::read_to_string(copy).unwrap(), "first");
        assert_eq!(
            save(source, dir, name, true).unwrap(),
            dir.join("a ž (3).txt")
        );
        fs::remove_file(file.as_path()).unwrap();
        assert!(save(source, dir, name, true).is_err());
        assert_eq!(fs::read_dir(dir).unwrap().count(), 2);
    }

    #[test]
    fn folder_copy_rejects_recursion_and_links() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path();
        let folder = dir.join("docs");
        fs::create_dir_all(folder.join("nested")).unwrap();
        fs::write(folder.join("nested/item"), "contents").unwrap();
        let source = folder.to_str().unwrap();
        assert!(save(source, &folder, "docs", true).is_err());
        let copy = save(source, dir, "docs", true).unwrap();
        assert_eq!(
            fs::read_to_string(copy.join("nested/item")).unwrap(),
            "contents"
        );
        std::os::unix::fs::symlink(dir, folder.join("link")).unwrap();
        assert!(save(source, dir, "bad", true).is_err());
        assert!(!dir.join("bad").exists());
    }

    #[test]
    fn embedded_and_remote_sources() {
        let root = tempfile::tempdir().unwrap();
        let dir = root.path();
        let image = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==";
        assert_eq!(filename(image).unwrap(), "Image.gif");
        assert!(save(image, dir, "tiny.gif", false).is_ok());
        assert!(save("data:image/png;base64,YSBi", dir, "bad", false).is_err());
        assert!(filename("file:///tmp/x").is_err());
        assert_eq!(
            filename("https://example.org/%2Ftmp%2Fx").unwrap(),
            "Download"
        );
        assert_eq!(
            filename("https://example.org/a%20b.pdf?x=y").unwrap(),
            "a b.pdf"
        );
        use std::{io::Read, net::TcpListener};
        let server = TcpListener::bind("127.0.0.1:0").unwrap();
        let url = format!("http://{}/file", server.local_addr().unwrap());
        let thread = std::thread::spawn(move || {
            for status in ["200 OK", "404 Not Found"] {
                let (mut client, _) = server.accept().unwrap();
                let mut buf = [0; 4096];
                assert!(client.read(&mut buf).unwrap() > 0);
                write!(
                    client,
                    "HTTP/1.1 {status}\r\nContent-Length: 4\r\nConnection: close\r\n\r\ndata"
                )
                .unwrap();
            }
        });
        let copy = save(&url, dir, "remote", false).unwrap();
        assert_eq!(fs::read_to_string(copy).unwrap(), "data");
        assert!(save(&url, dir, "missing", false).is_err());
        assert!(!dir.join("missing").exists());
        thread.join().unwrap();
    }
}
