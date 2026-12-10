use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;

const CURRENT_PROJECT_FILE: &str = "current.json";
const RECENT_PROJECTS_FILE: &str = "recent.json";

#[derive(Serialize)]
struct KitabFile {
    path: String,
    content: String,
}

#[derive(Default)]
struct InMemoryProject {
    path: Option<PathBuf>,
    files: Vec<(String, String)>,
}

struct AppState {
    project: Mutex<InMemoryProject>,
}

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

fn get_current_project() -> Result<String, String> {
    match load_json(&current_project_path()?) {
        Ok(p) => Ok(p),
        Err(_) => Ok(String::new()),
    }
}

fn set_current_project(path: &str) -> Result<(), String> {
    save_json(&current_project_path()?, &path.to_string())?;
    add_recent(path.to_string())?;
    Ok(())
}

fn insert_tree_path(items: &mut Vec<TreeItem>, prefix: &str, segments: &[String]) {
    let name = &segments[0];
    let path = if prefix.is_empty() {
        name.clone()
    } else {
        format!("{prefix}/{name}")
    };
    if segments.len() == 1 {
        if !items.iter().any(|i| i.path == path) {
            items.push(TreeItem {
                name: name.clone(),
                path,
                kind: "file".to_string(),
                children: None,
            });
        }
        return;
    }
    let idx = match items.iter().position(|i| i.kind == "folder" && i.path == path) {
        Some(idx) => idx,
        None => {
            items.push(TreeItem {
                name: name.clone(),
                path: path.clone(),
                kind: "folder".to_string(),
                children: Some(Vec::new()),
            });
            items.len() - 1
        }
    };
    let children = items[idx].children.as_mut().expect("folder has children");
    insert_tree_path(children, &path, &segments[1..]);
}

fn sort_tree(items: &mut Vec<TreeItem>) {
    items.sort_by(|a, b| a.name.cmp(&b.name));
    for item in items.iter_mut() {
        if let Some(children) = &mut item.children {
            sort_tree(children);
        }
    }
}

fn build_tree_from_files(files: &[(String, String)]) -> Vec<TreeItem> {
    let mut tree: Vec<TreeItem> = Vec::new();
    for (rel_path, _) in files {
        let segments: Vec<String> = rel_path
            .split('/')
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .collect();
        if !segments.is_empty() {
            insert_tree_path(&mut tree, "", &segments);
        }
    }
    sort_tree(&mut tree);
    tree
}

#[tauri::command]
fn list_chapters(state: tauri::State<'_, AppState>) -> Result<String, String> {
    let project = state.project.lock().map_err(|e| e.to_string())?;
    let tree = build_tree_from_files(&project.files);
    serde_json::to_string(&tree).map_err(|e| e.to_string())
}

#[tauri::command]
fn read_chapter(path: String, state: tauri::State<'_, AppState>) -> Result<String, String> {
    let project = state.project.lock().map_err(|e| e.to_string())?;
    project
        .files
        .iter()
        .find(|(p, _)| p == &path)
        .map(|(_, c)| c.clone())
        .ok_or_else(|| "Chapter not found".to_string())
}

#[tauri::command]
fn write_chapter(
    path: String,
    content: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    {
        let mut project = state.project.lock().map_err(|e| e.to_string())?;
        if let Some(entry) = project.files.iter_mut().find(|(p, _)| p == &path) {
            entry.1 = content;
        } else {
            project.files.push((path, content));
        }
    }
    persist_project_zip(&state)
}

#[tauri::command]
fn create_kitab(state: tauri::State<'_, AppState>) -> Result<Vec<KitabFile>, String> {
    let mut project = state.project.lock().map_err(|e| e.to_string())?;
    project.path = None;
    project.files = vec![("chapter-1.txt".to_string(), String::new())];
    Ok(vec![KitabFile {
        path: "chapter-1.txt".to_string(),
        content: String::new(),
    }])
}

#[tauri::command]
fn open_kitab(
    path: String,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<KitabFile>, String> {
    if path.trim().is_empty() {
        return Err("Project path is empty".to_string());
    }
    let file = fs::File::open(&path).map_err(|e| e.to_string())?;
    let mut archive = zip::ZipArchive::new(file).map_err(|e| e.to_string())?;
    let mut files: Vec<(String, String)> = Vec::new();
    for i in 0..archive.len() {
        let mut entry = archive.by_index(i).map_err(|e| e.to_string())?;
        if entry.is_dir() {
            continue;
        }
        let rel = entry
            .enclosed_name()
            .ok_or_else(|| "Invalid entry path in .kitab file".to_string())?;
        let mut content = String::new();
        entry.read_to_string(&mut content).map_err(|e| e.to_string())?;
        files.push((rel.to_string_lossy().replace('\\', "/"), content));
    }
    let result: Vec<KitabFile> = files
        .iter()
        .map(|(p, c)| KitabFile {
            path: p.clone(),
            content: c.clone(),
        })
        .collect();
    {
        let mut project = state.project.lock().map_err(|e| e.to_string())?;
        project.path = Some(PathBuf::from(&path));
        project.files = files;
    }
    set_current_project(&path)?;
    Ok(result)
}

fn persist_project_zip(state: &AppState) -> Result<(), String> {
    let snapshot = {
        let project = state.project.lock().map_err(|e| e.to_string())?;
        project
            .path
            .clone()
            .map(|dest| (dest, project.files.clone()))
    };
    if let Some((dest, files)) = snapshot {
        write_kitab_zip(&dest, &files)?;
    }
    Ok(())
}

fn validate_rel_path(path: &str) -> Result<(), String> {
    let p = Path::new(path);
    if path.trim().is_empty()
        || p.components().any(|c| {
            matches!(
                c,
                std::path::Component::ParentDir
                    | std::path::Component::RootDir
                    | std::path::Component::Prefix(_)
            )
        })
    {
        return Err("Invalid file path".to_string());
    }
    Ok(())
}

fn rename_in_files(
    files: &mut Vec<(String, String)>,
    old_path: &str,
    new_path: &str,
) -> Result<(), String> {
    validate_rel_path(old_path)?;
    validate_rel_path(new_path)?;
    if files.iter().any(|(p, _)| p == new_path) {
        return Err("A file with that name already exists".to_string());
    }
    let entry = files
        .iter_mut()
        .find(|(p, _)| p == old_path)
        .ok_or_else(|| "File not found".to_string())?;
    entry.0 = new_path.to_string();
    Ok(())
}

fn create_in_files(files: &mut Vec<(String, String)>, path: &str) -> Result<(), String> {
    validate_rel_path(path)?;
    if files.iter().any(|(p, _)| p == path) {
        return Err("A file with that name already exists".to_string());
    }
    files.push((path.to_string(), String::new()));
    Ok(())
}

fn delete_from_files(files: &mut Vec<(String, String)>, path: &str) -> Result<(), String> {
    validate_rel_path(path)?;
    let idx = files
        .iter()
        .position(|(p, _)| p == path)
        .ok_or_else(|| "File not found".to_string())?;
    files.remove(idx);
    Ok(())
}

fn write_kitab_zip(dest: &Path, files: &[(String, String)]) -> Result<(), String> {
    for (rel_path, _) in files {
        if Path::new(rel_path)
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            return Err("Invalid file path".to_string());
        }
    }
    if let Some(parent) = dest.parent() {
        if !parent.as_os_str().is_empty() {
            fs::create_dir_all(parent).map_err(|e| e.to_string())?;
        }
    }
    let tmp_path = PathBuf::from(format!("{}.tmp", dest.display()));
    let write_result = (|| -> Result<(), String> {
        let file = fs::File::create(&tmp_path).map_err(|e| e.to_string())?;
        let mut zip = zip::ZipWriter::new(file);
        let options = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        for (rel_path, content) in files {
            zip.start_file(rel_path, options)
                .map_err(|e| e.to_string())?;
            zip.write_all(content.as_bytes())
                .map_err(|e| e.to_string())?;
        }
        zip.finish().map_err(|e| e.to_string())?;
        Ok(())
    })();
    if let Err(e) = write_result {
        let _ = fs::remove_file(&tmp_path);
        return Err(e);
    }
    fs::rename(&tmp_path, dest).map_err(|e| e.to_string())
}

#[tauri::command]
fn save_kitab(path: String, state: tauri::State<'_, AppState>) -> Result<(), String> {
    let (dest, files) = {
        let project = state.project.lock().map_err(|e| e.to_string())?;
        let dest = if path.trim().is_empty() {
            project
                .path
                .clone()
                .ok_or_else(|| "Project path is empty".to_string())?
        } else {
            PathBuf::from(&path)
        };
        (dest, project.files.clone())
    };
    write_kitab_zip(&dest, &files)?;
    {
        let mut project = state.project.lock().map_err(|e| e.to_string())?;
        project.path = Some(dest.clone());
    }
    set_current_project(&dest.to_string_lossy())?;
    Ok(())
}

#[tauri::command]
fn rename_file(
    old_path: String,
    new_path: String,
    state: tauri::State<'_, AppState>,
) -> Result<(), String> {
    {
        let mut project = state.project.lock().map_err(|e| e.to_string())?;
        rename_in_files(&mut project.files, &old_path, &new_path)?;
    }
    persist_project_zip(&state)
}

#[tauri::command]
fn delete_file(path: String, state: tauri::State<'_, AppState>) -> Result<(), String> {
    {
        let mut project = state.project.lock().map_err(|e| e.to_string())?;
        delete_from_files(&mut project.files, &path)?;
    }
    persist_project_zip(&state)
}

#[tauri::command]
fn create_file(path: String, state: tauri::State<'_, AppState>) -> Result<(), String> {
    {
        let mut project = state.project.lock().map_err(|e| e.to_string())?;
        create_in_files(&mut project.files, &path)?;
    }
    persist_project_zip(&state)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn write_kitab_zip_roundtrip() {
        let dest = std::env::temp_dir()
            .join(format!("kitabtak-test-{}.kitab", std::process::id()));
        let files = vec![
            ("chapter-1.txt".to_string(), "hello".to_string()),
            ("notes/ch-2.txt".to_string(), "world".to_string()),
        ];
        write_kitab_zip(&dest, &files).expect("write should succeed");

        let file = fs::File::open(&dest).expect("open written zip");
        let mut archive = zip::ZipArchive::new(file).expect("read as zip");
        assert_eq!(archive.len(), 2);
        let mut c1 = String::new();
        archive
            .by_index(0)
            .expect("first entry")
            .read_to_string(&mut c1)
            .expect("read first entry");
        assert_eq!(c1, "hello");
        let mut c2 = String::new();
        {
            let mut second = archive.by_index(1).expect("second entry");
            assert_eq!(second.name(), "notes/ch-2.txt");
            second.read_to_string(&mut c2).expect("read second entry");
        }
        assert_eq!(c2, "world");
        drop(archive);
        fs::remove_file(&dest).expect("cleanup");

        let traversal = vec![("../evil.txt".to_string(), "x".to_string())];
        assert!(write_kitab_zip(&dest, &traversal).is_err());
        assert!(!dest.exists());
    }

    #[test]
    fn build_tree_groups_nested_files() {
        let files = vec![
            ("b.txt".to_string(), String::new()),
            ("notes/a.txt".to_string(), String::new()),
            ("notes/deep/c.txt".to_string(), String::new()),
        ];
        let tree = build_tree_from_files(&files);
        assert_eq!(tree.len(), 2);
        assert_eq!(tree[0].name, "b.txt");
        assert_eq!(tree[0].kind, "file");
        assert_eq!(tree[1].name, "notes");
        assert_eq!(tree[1].kind, "folder");
        let children = tree[1].children.as_ref().expect("folder children");
        assert_eq!(children.len(), 2);
        assert_eq!(children[0].name, "a.txt");
        assert_eq!(children[1].name, "deep");
        let deep = children[1].children.as_ref().expect("deep children");
        assert_eq!(deep.len(), 1);
        assert_eq!(deep[0].path, "notes/deep/c.txt");
    }

    #[test]
    fn file_operations_on_memory_files() {
        let mut files = vec![
            ("chapter-1.txt".to_string(), "one".to_string()),
            ("chapter-2.txt".to_string(), "two".to_string()),
        ];
        rename_in_files(&mut files, "chapter-1.txt", "intro.txt").expect("rename");
        assert_eq!(files[0].0, "intro.txt");
        assert_eq!(files[0].1, "one");
        assert!(rename_in_files(&mut files, "intro.txt", "chapter-2.txt").is_err());
        assert!(rename_in_files(&mut files, "missing.txt", "x.txt").is_err());

        create_in_files(&mut files, "notes/new.txt").expect("create");
        assert_eq!(files[2].0, "notes/new.txt");
        assert_eq!(files[2].1, "");
        assert!(create_in_files(&mut files, "notes/new.txt").is_err());
        assert!(create_in_files(&mut files, "../evil.txt").is_err());

        delete_from_files(&mut files, "chapter-2.txt").expect("delete");
        assert_eq!(files.len(), 2);
        assert!(delete_from_files(&mut files, "chapter-2.txt").is_err());
    }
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
        .manage(AppState {
            project: Mutex::new(InMemoryProject::default()),
        })
        .invoke_handler(tauri::generate_handler![
            list_chapters,
            read_chapter,
            write_chapter,
            create_kitab,
            open_kitab,
            save_kitab,
            rename_file,
            delete_file,
            create_file,
            get_current_project_cmd,
            get_recent_projects
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
