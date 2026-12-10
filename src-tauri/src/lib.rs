use std::fs;
use std::path::{Path, PathBuf};

use serde::Serialize;

const PROJECT_DIR_NAME: &str = "demo-project";
const CURRENT_PROJECT_FILE: &str = "current.json";
const RECENT_PROJECTS_FILE: &str = "recent.json";

#[derive(Serialize)]
struct TreeItem {
    name: String,
    path: String,
    kind: String, // "file" or "folder"
    children: Option<Vec<TreeItem>>,
}

fn config_dir() -> Result<PathBuf, String> {
    dirs::config_dir()
        .map(|p| p.join("maktoob-editor"))
        .ok_or_else(|| "Failed to get config directory".to_string())
}

fn ensure_config_dir() -> Result<PathBuf, String> {
    let dir = config_dir()?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn current_project_path() -> Result<PathBuf, String> {
    Ok(ensure_config_dir()?.join(CURRENT_PROJECT_FILE))
}

fn recent_projects_path() -> Result<PathBuf, String> {
    Ok(ensure_config_dir()?.join(RECENT_PROJECTS_FILE))
}

fn load_json<T: serde::de::DeserializeOwned>(path: &PathBuf) -> Result<T, String> {
    if !path.exists() {
        return Err("not found".to_string());
    }
    let content = fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&content).map_err(|e| e.to_string())
}

fn save_json<T: serde::Serialize>(path: &PathBuf, value: &T) -> Result<(), String> {
    let content = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    fs::write(path, content).map_err(|e| e.to_string())
}

fn load_recent() -> Result<Vec<String>, String> {
    match load_json(&recent_projects_path()?) {
        Ok(v) => Ok(v),
        Err(_) => Ok(Vec::new()),
    }
}

fn save_recent(projects: &Vec<String>) -> Result<(), String> {
    save_json(&recent_projects_path()?, projects)
}

fn add_recent(project: String) -> Result<Vec<String>, String> {
    let mut recent = load_recent()?;
    recent.retain(|p| p != &project);
    recent.insert(0, project);
    recent.truncate(10);
    save_recent(&recent)?;
    Ok(recent)
}

fn app_dir() -> Result<PathBuf, String> {
    let exe = std::env::current_exe().map_err(|e| e.to_string())?;
    let parent = exe.parent().ok_or("Failed to get app directory")?;
    Ok(parent.to_path_buf())
}

fn default_project_dir() -> PathBuf {
    app_dir().map(|p| p.join(PROJECT_DIR_NAME)).unwrap_or_default()
}

fn get_current_project() -> Result<String, String> {
    match load_json(&current_project_path()?) {
        Ok(p) => Ok(p),
        Err(_) => Ok(default_project_dir().to_string_lossy().to_string()),
    }
}

fn set_current_project(path: &str) -> Result<(), String> {
    save_json(&current_project_path()?, &path.to_string())?;
    add_recent(path.to_string())?;
    Ok(())
}

fn current_project_dir() -> Result<PathBuf, String> {
    Ok(PathBuf::from(get_current_project()?))
}

fn build_tree(dir: &Path, base: &Path) -> Result<Vec<TreeItem>, String> {
    let mut items: Vec<TreeItem> = Vec::new();
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let rel_path = path
            .strip_prefix(base)
            .unwrap_or(&path)
            .to_string_lossy()
            .to_string();

        if entry.file_type().map(|ft| ft.is_dir()).unwrap_or(false) {
            items.push(TreeItem {
                name,
                path: rel_path,
                kind: "folder".to_string(),
                children: Some(build_tree(&path, base)?),
            });
        } else if entry.file_type().map(|ft| ft.is_file()).unwrap_or(false) {
            items.push(TreeItem {
                name,
                path: rel_path,
                kind: "file".to_string(),
                children: None,
            });
        }
    }
    items.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(items)
}

#[tauri::command]
fn init_project() -> Result<String, String> {
    let dir = current_project_dir()?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;

    let chapter1_path = dir.join("chapter-1.txt");
    let chapter2_path = dir.join("chapter-2.txt");

    if !chapter1_path.exists() {
        fs::write(&chapter1_path, "This is chapter 1\n").map_err(|e| e.to_string())?;
    }
    if !chapter2_path.exists() {
        fs::write(&chapter2_path, "This is chapter 2\n").map_err(|e| e.to_string())?;
    }

    Ok(dir.to_string_lossy().to_string())
}

#[tauri::command]
fn list_chapters() -> Result<String, String> {
    let dir = current_project_dir()?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let tree = build_tree(&dir, &dir)?;
    serde_json::to_string(&tree).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_chapter(path: String) -> Result<String, String> {
    let full = current_project_dir()?.join(&path);
    fs::read_to_string(&full).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_chapter(path: String, content: String) -> Result<(), String> {
    let full = current_project_dir()?.join(&path);
    if let Some(parent) = full.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    fs::write(&full, content).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_project(path: String) -> Result<(), String> {
    if path.is_empty() {
        return Err("Project path is empty".to_string());
    }
    let path_buf = PathBuf::from(&path);
    if !path_buf.is_dir() {
        return Err("Not a directory".to_string());
    }
    set_current_project(&path)?;
    Ok(())
}

#[tauri::command]
fn create_project(dest: String, files: Vec<(String, String)>) -> Result<(), String> {
    if dest.trim().is_empty() {
        return Err("Project path is empty".to_string());
    }
    let dir = PathBuf::from(&dest);
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    for (rel_path, content) in files {
        if Path::new(&rel_path)
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            return Err("Invalid file path".to_string());
        }
        let full = dir.join(&rel_path);
        if let Some(parent) = full.parent() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
        fs::write(&full, content).map_err(|e| e.to_string())?;
    }
    set_current_project(&dest)?;
    Ok(())
}

#[tauri::command]
fn get_current_project_cmd() -> Result<String, String> {
    get_current_project()
}

#[tauri::command]
fn get_recent_projects() -> Result<Vec<String>, String> {
    load_recent()
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            init_project,
            list_chapters,
            read_chapter,
            write_chapter,
            set_project,
            create_project,
            get_current_project_cmd,
            get_recent_projects
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
