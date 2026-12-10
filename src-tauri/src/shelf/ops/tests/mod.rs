//! Tests of the shelf operations, by topic. Shared helpers live here.

mod books;
mod entries;
mod files;
mod regale;
mod tasks;
mod transfer;
mod trash;

use super::*;
use tempfile::TempDir;

fn write(root: &Path, rel: &str, content: &str) {
    let p = root.join(rel);
    fs::create_dir_all(p.parent().unwrap()).unwrap();
    fs::write(p, content).unwrap();
}

fn list(root: &Path, rel: &str) -> Vec<String> {
    let mut v: Vec<String> = fs::read_dir(root.join(rel))
        .unwrap()
        .map(|e| e.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    v.sort();
    v
}

fn titel(root: &Path, folder: &str) -> String {
    let text = fs::read_to_string(root.join(folder).join("buch.json")).unwrap();
    let v: Value = serde_json::from_str(&text).unwrap();
    v["titel"].as_str().unwrap().to_string()
}
