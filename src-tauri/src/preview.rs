//! Passive previews only. Sniff before serving even when a player requests a later range.
use base64::prelude::*;
use std::{
    fs::File,
    io::{Read, Seek, SeekFrom},
    path::Path,
};
use tauri::http::{Request, Response};

const LIMIT: u64 = 64 * 1024 * 1024;

fn mime(ext: &str, head: &[u8]) -> Option<&'static str> {
    if ext == "svg" {
        let head = head.strip_prefix(b"\xef\xbb\xbf").unwrap_or(head);
        let mut xml = std::str::from_utf8(head)
            .map_or_else(
                |e| std::str::from_utf8(&head[..e.valid_up_to()]).unwrap_or(""),
                |s| s,
            )
            .trim_start();
        while let Some(end) = if xml.starts_with("<?xml") {
            Some("?>")
        } else if xml.starts_with("<!--") {
            Some("-->")
        } else if xml.starts_with("<!DOCTYPE svg") {
            Some(">")
        } else {
            None
        } {
            xml = xml.split_once(end)?.1.trim_start();
        }
        let next = xml.strip_prefix("<svg")?.chars().next()?;
        return (next.is_ascii_whitespace() || matches!(next, '/' | '>'))
            .then_some("image/svg+xml");
    }
    // GStreamer pads EBML DocType strings with NUL; infer only matches unpadded names.
    let detected = infer::get(head).map(|t| t.mime_type());
    let detected = if head.starts_with(b"\x1a\x45\xdf\xa3") {
        let header = &head[..head.len().min(256)];
        if header.windows(8).any(|s| s == b"\x42\x82\x85webm\0") {
            "video/webm"
        } else if header.windows(12).any(|s| s == b"\x42\x82\x89matroska\0") {
            "video/x-matroska"
        } else {
            detected?
        }
    } else {
        detected?
    };
    Some(match (ext, detected) {
        (_, "image/vnd.microsoft.icon") => "image/x-icon",
        (_, m) if m.starts_with("image/") => m,
        ("mp4" | "m4v", "video/mp4" | "video/x-m4v" | "video/quicktime") => "video/mp4",
        ("mov", "video/quicktime" | "video/mp4") => "video/quicktime",
        ("webm", "video/webm") => "video/webm",
        ("mkv", "video/x-matroska") => "video/x-matroska",
        ("ogv", "audio/ogg") => "video/ogg",
        ("mp3", "audio/mpeg") => "audio/mpeg",
        ("wav", "audio/x-wav") => "audio/wav",
        ("ogg" | "oga" | "opus", "audio/ogg" | "audio/opus") => "audio/ogg",
        ("m4a", "audio/m4a" | "video/mp4") => "audio/mp4",
        ("aac", "audio/aac" | "audio/x-aac") => "audio/aac",
        ("weba", "video/webm") => "audio/webm",
        ("flac", "audio/x-flac") => "audio/flac",
        _ => return None,
    })
}

fn range(header: &str, size: u64) -> Option<(u64, u64)> {
    let (a, b) = header.strip_prefix("bytes=")?.split_once('-')?;
    let start = if a.is_empty() {
        size.saturating_sub(b.parse().ok()?)
    } else {
        a.parse().ok()?
    };
    let end = if a.is_empty() || b.is_empty() {
        size
    } else {
        b.parse::<u64>().ok()?.saturating_add(1).min(size)
    };
    (start < end).then_some((start, end))
}

pub fn serve(request: &Request<Vec<u8>>) -> Option<Response<Vec<u8>>> {
    let path = percent_encoding::percent_decode_str(request.uri().path())
        .decode_utf8()
        .ok()?;
    let path = Path::new(path.as_ref());
    if !path.is_absolute() || !path.is_file() {
        return None;
    }
    let mut file = File::open(path).ok()?;
    let size = file.metadata().ok()?.len();
    let mut head = vec![0; size.min(8192) as usize];
    file.read_exact(&mut head).ok()?;
    let kind = mime(&path.extension()?.to_str()?.to_ascii_lowercase(), &head)?;
    let image = kind.starts_with("image/");
    if size == 0 || (image && size > LIMIT) {
        return None;
    }
    let mut response = Response::builder()
        .header("Content-Type", kind)
        .header("X-Content-Type-Options", "nosniff")
        .header(
            "Content-Security-Policy",
            "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox",
        );
    let mut start = 0;
    let mut end = size;
    if !image {
        response = response
            .header("Cache-Control", "no-store")
            .header("Accept-Ranges", "bytes")
            .header("Access-Control-Allow-Origin", "tauri://localhost")
            .header("Access-Control-Expose-Headers", "Content-Range");
        if let Some(header) = request.headers().get("Range") {
            let Some((a, b)) = range(header.to_str().ok()?, size) else {
                return response
                    .status(416)
                    .header("Content-Range", format!("bytes */{size}"))
                    .body(vec![])
                    .ok();
            };
            start = a;
            end = b;
        }
        if request.headers().contains_key("Range") || (size > LIMIT && request.method() != "HEAD") {
            end = end.min(start + 4 * 1024 * 1024);
            response = response
                .status(206)
                .header("Content-Range", format!("bytes {start}-{}/{size}", end - 1));
        }
    }
    let mut bytes = vec![];
    if request.method() != "HEAD" {
        file.seek(SeekFrom::Start(start)).ok()?;
        bytes.resize((end - start) as usize, 0);
        file.read_exact(&mut bytes).ok()?;
    }
    response
        .header("Content-Length", end - start)
        .body(bytes)
        .ok()
}

// Render a single bounded page rather than embedding active PDF content in the webview.
#[tauri::command]
pub async fn pdf_page(source: String, page: u32) -> crate::Reply<(u32, String)> {
    tauri::async_runtime::spawn_blocking(move || {
        let path = Path::new(&source);
        let mut magic = [0; 5];
        if page == 0
            || !path.is_absolute()
            || !path.is_file()
            || File::open(path)
                .and_then(|mut f| f.read_exact(&mut magic))
                .is_err()
            || &magic != b"%PDF-"
        {
            return Err("Invalid PDF".into());
        }
        let (pages, png) = render_pdf(path, page).ok_or("PDF preview unavailable")?;
        Ok((
            pages,
            format!("data:image/png;base64,{}", BASE64_STANDARD.encode(png)),
        ))
    })
    .await
    .map_err(crate::err)?
}

#[cfg(target_os = "linux")]
fn render_pdf(path: &Path, page: u32) -> Option<(u32, Vec<u8>)> {
    use crate::host_command;
    let info = host_command("pdfinfo")
        .env("LC_ALL", "C")
        .arg(path)
        .output()
        .ok()?;
    let pages = String::from_utf8_lossy(&info.stdout)
        .lines()
        .find_map(|s| s.strip_prefix("Pages:")?.trim().parse().ok())?;
    if page > pages {
        return None;
    }
    let output = host_command("pdftoppm")
        .args([
            "-png",
            "-singlefile",
            "-scale-to",
            "1800",
            "-f",
            &page.to_string(),
        ])
        .arg(path)
        .output()
        .ok()?;
    (output.status.success() && output.stdout.starts_with(b"\x89PNG"))
        .then_some((pages, output.stdout))
}

#[cfg(target_os = "macos")]
fn render_pdf(path: &Path, page: u32) -> Option<(u32, Vec<u8>)> {
    use std::ffi::{c_char, CString};
    extern "C" {
        fn pdf_preview(path: *const c_char, page: u32, dest: *const c_char) -> u32;
    }
    let file = tempfile::NamedTempFile::new().ok()?;
    let src = CString::new(path.to_str()?).ok()?;
    let dest = CString::new(file.path().to_str()?).ok()?;
    let pages = unsafe { pdf_preview(src.as_ptr(), page, dest.as_ptr()) };
    if pages == 0 {
        return None;
    }
    Some((pages, std::fs::read(file.path()).ok()?))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn passive_images_and_media() {
        assert_eq!(
            mime("svg", b"<?xml version='1.0'?><!-- icon --><svg/>"),
            Some("image/svg+xml")
        );
        assert_eq!(mime("svg", b"<html><svg/>"), None);
        assert_eq!(mime("svg", b"<svgscript>"), None);
        assert_eq!(
            mime("ico", b"\x00\x00\x01\x00\x01\x00"),
            Some("image/x-icon")
        );
        assert_eq!(
            mime("webm", b"\x1a\x45\xdf\xa3\x42\x82\x85webm\0"),
            Some("video/webm")
        );
        assert_eq!(mime("mp4", b"\0\0\0\x20ftypisom"), Some("video/mp4"));
        assert_eq!(mime("wav", b"plain text"), None);
    }

    #[test]
    fn range_checks_file_header_and_bounds() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("clip.wav");
        let request = |r: &str| {
            Request::builder()
                .uri(format!("preview://localhost{}", path.display()))
                .header("Range", r)
                .body(vec![])
                .unwrap()
        };
        std::fs::write(&path, b"RIFF1234WAVEdata").unwrap();
        let result = serve(&request("bytes=12-20")).unwrap();
        assert_eq!(result.status(), 206);
        assert_eq!(result.headers()["Content-Range"], "bytes 12-15/16");
        assert_eq!(result.body(), b"data");
        assert_eq!(serve(&request("bytes=-2")).unwrap().body(), b"ta");
        assert_eq!(serve(&request("bytes=16-")).unwrap().status(), 416);
        std::fs::write(&path, b"not audio, just text").unwrap();
        assert!(serve(&request("bytes=12-")).is_none());
    }
}
