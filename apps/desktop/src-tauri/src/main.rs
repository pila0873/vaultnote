#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::fs;
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;
use std::time::UNIX_EPOCH;

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

struct VaultState {
    root: Mutex<Option<PathBuf>>,
}

#[derive(Clone, Serialize)]
struct FsChangeEvent {
    #[serde(rename = "type")]
    kind: String,
    path: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct FileStatDto {
    path: String,
    is_dir: bool,
    size: u64,
    mtime: u64,
}

fn io_error(error: std::io::Error) -> String {
    let code = match error.kind() {
        ErrorKind::NotFound => "NOT_FOUND",
        ErrorKind::AlreadyExists => "ALREADY_EXISTS",
        _ => "IO",
    };
    format!("{code}: {error}")
}

fn normalize_rel(input: &str) -> Result<String, String> {
    let mut parts: Vec<String> = Vec::new();
    for component in Path::new(input).components() {
        match component {
            Component::Normal(value) => parts.push(value.to_string_lossy().to_string()),
            Component::CurDir => {}
            _ => return Err(format!("IO: path escapes the vault root: {input}")),
        }
    }
    Ok(parts.join("/"))
}

fn root_path(state: &VaultState) -> Result<PathBuf, String> {
    state
        .root
        .lock()
        .map_err(|_| "IO: vault state poisoned".to_string())?
        .clone()
        .ok_or_else(|| "IO: vault root is not initialized".to_string())
}

fn resolve(state: &VaultState, input: &str) -> Result<(PathBuf, String), String> {
    let rel = normalize_rel(input)?;
    let root = root_path(state)?;
    let mut absolute = root.clone();
    for part in rel.split('/').filter(|part| !part.is_empty()) {
        absolute.push(part);
    }
    if !absolute.starts_with(&root) {
        return Err(format!("IO: path escapes the vault root: {input}"));
    }
    Ok((absolute, rel))
}

fn parent_of(path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(io_error)?;
    }
    Ok(())
}

fn mtime_ms(metadata: &fs::Metadata) -> u64 {
    metadata
        .modified()
        .ok()
        .and_then(|time| time.duration_since(UNIX_EPOCH).ok())
        .map(|duration| duration.as_millis() as u64)
        .unwrap_or(0)
}

fn stat_of(absolute: &Path, rel: &str) -> Result<Option<FileStatDto>, String> {
    match fs::metadata(absolute) {
        Ok(metadata) => Ok(Some(FileStatDto {
            path: rel.to_string(),
            is_dir: metadata.is_dir(),
            size: if metadata.is_dir() { 0 } else { metadata.len() },
            mtime: mtime_ms(&metadata),
        })),
        Err(error) if error.kind() == ErrorKind::NotFound => Ok(None),
        Err(error) => Err(io_error(error)),
    }
}

fn emit_change(app: &AppHandle, kind: &str, path: &str) {
    let _ = app.emit(
        "vault:fs",
        FsChangeEvent {
            kind: kind.to_string(),
            path: path.to_string(),
        },
    );
}

fn collect_entries(absolute: &Path, rel: &str, out: &mut Vec<String>) -> Result<(), String> {
    let entries = fs::read_dir(absolute).map_err(io_error)?;
    for entry in entries {
        let entry = entry.map_err(io_error)?;
        let name = entry.file_name().to_string_lossy().to_string();
        let child_rel = if rel.is_empty() {
            name.clone()
        } else {
            format!("{rel}/{name}")
        };
        let file_type = entry.file_type().map_err(io_error)?;
        out.push(child_rel.clone());
        if file_type.is_dir() {
            collect_entries(&entry.path(), &child_rel, out)?;
        }
    }
    Ok(())
}

fn rebase(rel: &str, from: &str, to: &str) -> String {
    if rel == from {
        return to.to_string();
    }
    let prefix = format!("{from}/");
    if let Some(tail) = rel.strip_prefix(&prefix) {
        return format!("{to}/{tail}");
    }
    rel.to_string()
}

// ─────────────────────────────── commands ──────────────────────────────

#[tauri::command]
fn vault_init(root: String, state: State<'_, VaultState>) -> Result<String, String> {
    let path = PathBuf::from(&root);
    if path.as_os_str().is_empty() {
        return Err("IO: empty vault root".to_string());
    }
    fs::create_dir_all(&path).map_err(io_error)?;
    let canonical = fs::canonicalize(&path).map_err(io_error)?;
    if !canonical.is_dir() {
        return Err(format!("IO: vault root is not a directory: {root}"));
    }
    *state
        .root
        .lock()
        .map_err(|_| "IO: vault state poisoned".to_string())? = Some(canonical.clone());
    Ok(canonical.to_string_lossy().to_string())
}

#[tauri::command]
fn fs_read(path: String, state: State<'_, VaultState>) -> Result<String, String> {
    let (absolute, _) = resolve(&state, &path)?;
    fs::read_to_string(&absolute).map_err(|error| match error.kind() {
        ErrorKind::NotFound => io_error(error),
        ErrorKind::InvalidData => format!("PARSE: not valid UTF-8: {path}"),
        _ => io_error(error),
    })
}

#[tauri::command]
fn fs_read_binary(path: String, state: State<'_, VaultState>) -> Result<Vec<u8>, String> {
    let (absolute, _) = resolve(&state, &path)?;
    fs::read(&absolute).map_err(io_error)
}

#[tauri::command]
fn fs_write(
    path: String,
    data: String,
    app: AppHandle,
    state: State<'_, VaultState>,
) -> Result<(), String> {
    let (absolute, rel) = resolve(&state, &path)?;
    let existed = absolute.exists();
    parent_of(&absolute)?;
    fs::write(&absolute, data).map_err(io_error)?;
    emit_change(&app, if existed { "update" } else { "create" }, &rel);
    Ok(())
}

#[tauri::command]
fn fs_write_binary(
    path: String,
    data: Vec<u8>,
    app: AppHandle,
    state: State<'_, VaultState>,
) -> Result<(), String> {
    let (absolute, rel) = resolve(&state, &path)?;
    let existed = absolute.exists();
    parent_of(&absolute)?;
    fs::write(&absolute, data).map_err(io_error)?;
    emit_change(&app, if existed { "update" } else { "create" }, &rel);
    Ok(())
}

#[tauri::command]
fn fs_list(dir: String, state: State<'_, VaultState>) -> Result<Vec<FileStatDto>, String> {
    let (absolute, rel) = resolve(&state, &dir)?;
    let metadata = fs::metadata(&absolute).map_err(io_error)?;
    if !metadata.is_dir() {
        return Err(format!("IO: not a directory: {dir}"));
    }
    let entries = fs::read_dir(&absolute).map_err(io_error)?;
    let mut result = Vec::new();
    for entry in entries {
        let entry = entry.map_err(io_error)?;
        let name = entry.file_name().to_string_lossy().to_string();
        let child_rel = if rel.is_empty() {
            name
        } else {
            format!("{rel}/{name}")
        };
        let entry_path = entry.path();
        if let Some(stat) = stat_of(&entry_path, &child_rel)? {
            result.push(stat);
        }
    }
    result.sort_by(|a, b| {
        b.is_dir
            .cmp(&a.is_dir)
            .then_with(|| a.path.to_lowercase().cmp(&b.path.to_lowercase()))
    });
    Ok(result)
}

#[tauri::command]
fn fs_stat(path: String, state: State<'_, VaultState>) -> Result<Option<FileStatDto>, String> {
    let (absolute, rel) = resolve(&state, &path)?;
    stat_of(&absolute, &rel)
}

#[tauri::command]
fn fs_exists(path: String, state: State<'_, VaultState>) -> Result<bool, String> {
    let (absolute, _) = resolve(&state, &path)?;
    absolute.try_exists().map_err(io_error)
}

#[tauri::command]
fn fs_remove(path: String, app: AppHandle, state: State<'_, VaultState>) -> Result<(), String> {
    let (absolute, rel) = resolve(&state, &path)?;
    let metadata = fs::metadata(&absolute).map_err(io_error)?;
    if metadata.is_dir() {
        let mut entries = vec![rel.clone()];
        collect_entries(&absolute, &rel, &mut entries)?;
        fs::remove_dir_all(&absolute).map_err(io_error)?;
        for entry in entries {
            emit_change(&app, "delete", &entry);
        }
    } else {
        fs::remove_file(&absolute).map_err(io_error)?;
        emit_change(&app, "delete", &rel);
    }
    Ok(())
}

#[tauri::command]
fn fs_rename(
    from: String,
    to: String,
    app: AppHandle,
    state: State<'_, VaultState>,
) -> Result<(), String> {
    let (source, source_rel) = resolve(&state, &from)?;
    let (target, target_rel) = resolve(&state, &to)?;

    if !source.exists() {
        return Err(format!("NOT_FOUND: {from}"));
    }
    if target.exists() {
        return Err(format!("ALREADY_EXISTS: {to}"));
    }
    parent_of(&target)?;

    let metadata = fs::metadata(&source).map_err(io_error)?;
    let mut moved: Vec<String> = vec![source_rel.clone()];
    if metadata.is_dir() {
        collect_entries(&source, &source_rel, &mut moved)?;
    }
    fs::rename(&source, &target).map_err(io_error)?;

    for entry in &moved {
        emit_change(&app, "delete", entry);
    }
    for entry in &moved {
        emit_change(&app, "create", &rebase(entry, &source_rel, &target_rel));
    }
    Ok(())
}

#[tauri::command]
fn fs_mkdir(path: String, app: AppHandle, state: State<'_, VaultState>) -> Result<(), String> {
    let (absolute, rel) = resolve(&state, &path)?;
    let existed = absolute.exists();
    fs::create_dir_all(&absolute).map_err(io_error)?;
    if !existed {
        emit_change(&app, "create", &rel);
    }
    Ok(())
}

#[tauri::command]
fn app_data_dir(app: AppHandle) -> Result<String, String> {
    let dir = app
        .path()
        .app_data_dir()
        .map_err(|error| format!("IO: {error}"))?;
    fs::create_dir_all(&dir).map_err(io_error)?;
    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn open_external(target: String) -> Result<(), String> {
    if target.trim().is_empty() {
        return Err("PARSE: empty target".to_string());
    }
    #[cfg(target_os = "windows")]
    let result = std::process::Command::new("rundll32")
        .args(["url.dll,FileProtocolHandler", &target])
        .spawn();
    #[cfg(target_os = "macos")]
    let result = std::process::Command::new("open").arg(&target).spawn();
    #[cfg(all(unix, not(target_os = "macos")))]
    let result = std::process::Command::new("xdg-open").arg(&target).spawn();

    result.map(|_| ()).map_err(io_error)
}

#[tauri::command]
fn pick_vault_folder() -> Result<Option<String>, String> {
    #[cfg(target_os = "windows")]
    {
        return pick_folder_windows();
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(None)
    }
}

#[cfg(target_os = "windows")]
fn pick_folder_windows() -> Result<Option<String>, String> {
    use std::os::windows::ffi::OsStringExt;
    use windows_sys::Win32::System::Com::CoTaskMemFree;
    use windows_sys::Win32::UI::Shell::{SHBrowseForFolderW, SHGetPathFromIDListW, BROWSEINFOW};
    use windows_sys::Win32::UI::WindowsAndMessaging::GetForegroundWindow;

    const MAX_PATH: usize = 260;
    const BIF_RETURNONLYFSDIRS: u32 = 0x0000_0001;

    let title: Vec<u16> = "Select vault folder\0".encode_utf16().collect();
    let mut display = [0u16; MAX_PATH];
    let browse = BROWSEINFOW {
        hwndOwner: unsafe { GetForegroundWindow() },
        pidlRoot: std::ptr::null_mut(),
        pszDisplayName: display.as_mut_ptr(),
        lpszTitle: title.as_ptr(),
        ulFlags: BIF_RETURNONLYFSDIRS,
        lpfn: None,
        lParam: 0,
        iImage: 0,
    };

    unsafe {
        let pidl = SHBrowseForFolderW(&browse);
        if pidl.is_null() {
            return Ok(None);
        }
        let mut buffer = [0u16; MAX_PATH];
        let ok = SHGetPathFromIDListW(pidl, buffer.as_mut_ptr());
        CoTaskMemFree(pidl as *const core::ffi::c_void);
        if ok == 0 {
            return Ok(None);
        }
        let len = buffer.iter().position(|value| *value == 0).unwrap_or(0);
        let path = std::ffi::OsString::from_wide(&buffer[..len]);
        Ok(Some(path.to_string_lossy().to_string()))
    }
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        .manage(VaultState {
            root: Mutex::new(None),
        })
        .invoke_handler(tauri::generate_handler![
            vault_init,
            fs_read,
            fs_read_binary,
            fs_write,
            fs_write_binary,
            fs_list,
            fs_stat,
            fs_exists,
            fs_remove,
            fs_rename,
            fs_mkdir,
            app_data_dir,
            open_external,
            pick_vault_folder
        ])
        .run(tauri::generate_context!())
        .expect("error while running vaultnote");
}
