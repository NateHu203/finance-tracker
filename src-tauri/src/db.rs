//! One SQLite connection behind a mutex, so BEGIN/COMMIT issued from the
//! webview across several calls always land on the same connection.
use rusqlite::types::{Value, ValueRef};
use rusqlite::{params_from_iter, Connection};
use serde::Serialize;
use serde_json::{Map, Number, Value as J};
use std::sync::Mutex;

pub struct DbState(pub Mutex<Connection>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExecResult {
    changes: usize,
    last_id: i64,
}

fn to_sql(v: &J) -> Value {
    match v {
        J::Null => Value::Null,
        J::Bool(b) => Value::Integer(*b as i64),
        J::Number(n) => n
            .as_i64()
            .map(Value::Integer)
            .unwrap_or_else(|| Value::Real(n.as_f64().unwrap_or(0.0))),
        J::String(s) => Value::Text(s.clone()),
        other => Value::Text(other.to_string()),
    }
}

fn to_json(v: ValueRef) -> J {
    match v {
        ValueRef::Null => J::Null,
        ValueRef::Integer(i) => J::Number(i.into()),
        ValueRef::Real(f) => Number::from_f64(f).map(J::Number).unwrap_or(J::Null),
        ValueRef::Text(t) => J::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(_) => J::Null,
    }
}

#[tauri::command]
pub fn db_exec(state: tauri::State<DbState>, sql: String, params: Vec<J>) -> Result<ExecResult, String> {
    let conn = state.0.lock().map_err(|e| e.to_string())?;
    let changes = conn
        .execute(&sql, params_from_iter(params.iter().map(to_sql)))
        .map_err(|e| e.to_string())?;
    Ok(ExecResult { changes, last_id: conn.last_insert_rowid() })
}

#[tauri::command]
pub fn db_all(state: tauri::State<DbState>, sql: String, params: Vec<J>) -> Result<Vec<Map<String, J>>, String> {
    let conn = state.0.lock().map_err(|e| e.to_string())?;
    let mut stmt = conn.prepare(&sql).map_err(|e| e.to_string())?;
    let names: Vec<String> = stmt.column_names().map(|s| s.to_string()).collect();
    let rows = stmt
        .query_map(params_from_iter(params.iter().map(to_sql)), |row| {
            let mut m = Map::new();
            for (i, n) in names.iter().enumerate() {
                m.insert(n.clone(), to_json(row.get_ref(i)?));
            }
            Ok(m)
        })
        .map_err(|e| e.to_string())?;
    rows.collect::<Result<Vec<_>, _>>().map_err(|e| e.to_string())
}
