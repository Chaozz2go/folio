//! Team view: the activity log, team members and their changes.

use super::*;

/// The log of the open shelf: everybody's entries of the last `days` days, newest first.
#[tauri::command]
pub async fn activity_log(state: State<'_, AppState>, days: u64) -> Result<Vec<crate::activity::Entry>, String> {
    // At most a week back: older entries are not loaded (they stay in the files).
    let since = crate::activity::since_for(days, locks::now_ms());
    Ok(crate::activity::list(&root_of(&state)?, since, 5000))
}

/// Names of everybody who uses the team folder (for `@` and roles); empty without one.
#[tauri::command]
pub async fn team_members(app: AppHandle) -> Result<Vec<String>, String> {
    Ok(area_path(&app, Area::Team).map(|root| crate::changes::people(&root)).unwrap_or_default())
}

/// Changes of the others in the team's shelf within the last `days` days.
#[tauri::command]
pub async fn team_changes(state: State<'_, AppState>, days: u64) -> Result<Vec<crate::changes::ShownChange>, String> {
    if area_of(&state) != Area::Team {
        return Ok(vec![]);
    }
    let since = locks::now_ms().saturating_sub(days * 24 * 60 * 60 * 1000);
    Ok(crate::changes::others(&root_of(&state)?, &me_of(&state).user, since))
}
