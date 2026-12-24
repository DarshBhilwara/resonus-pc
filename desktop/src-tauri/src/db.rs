//! SQLite for the web UI.
//!
//! Resonus keeps its libraries, downloads and caches in SQLite through
//! expo-sqlite. That package's web build needs OPFS and SharedArrayBuffer,
//! which WebKitGTK does not offer, so on desktop the database lives here (a
//! real, bundled SQLite) and `desktop/shims/expo-sqlite.ts` talks to it.
//!
//! One connection per opened database, like expo-sqlite on Android, so a
//! transaction that JS starts with BEGIN covers whatever runs until its COMMIT.

use std::{
    collections::HashMap,
    path::Path,
    sync::{
        Arc, Mutex,
        atomic::{AtomicU32, Ordering},
    },
    time::Duration,
};

use rusqlite::{
    Connection, params_from_iter,
    types::{Value, ValueRef},
};
use serde::Serialize;
use serde_json::{Map, Value as Json};
use tauri::State;

#[derive(Default)]
pub struct Dbs {
    next: AtomicU32,
    open: Mutex<HashMap<u32, Arc<Mutex<Connection>>>>,
}

impl Dbs {
    fn get(&self, id: u32) -> Result<Arc<Mutex<Connection>>, String> {
        self.open
            .lock()
            .unwrap()
            .get(&id)
            .cloned()
            .ok_or_else(|| format!("database {id} is not open"))
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RunResult {
    changes: usize,
    last_insert_row_id: i64,
}

fn to_sql(v: &Json) -> Value {
    match v {
        Json::Null => Value::Null,
        Json::Bool(b) => Value::Integer(*b as i64),
        Json::Number(n) => n
            .as_i64()
            .map(Value::Integer)
            .unwrap_or_else(|| Value::Real(n.as_f64().unwrap_or(0.0))),
        Json::String(s) => Value::Text(s.clone()),
        // A byte array stands for a BLOB.
        Json::Array(a) => Value::Blob(
            a.iter().map(|x| x.as_u64().unwrap_or(0) as u8).collect(),
        ),
        Json::Object(_) => Value::Text(v.to_string()),
    }
}

fn from_sql(v: ValueRef<'_>) -> Json {
    match v {
        ValueRef::Null => Json::Null,
        ValueRef::Integer(i) => Json::from(i),
        ValueRef::Real(f) => serde_json::Number::from_f64(f).map_or(Json::Null, Json::Number),
        ValueRef::Text(t) => Json::String(String::from_utf8_lossy(t).into_owned()),
        ValueRef::Blob(b) => Json::Array(b.iter().map(|x| Json::from(*x)).collect()),
    }
}

/// Runs blocking SQLite work off the main thread.
async fn blocking<T: Send + 'static>(
    f: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(f)
        .await
        .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn db_open(state: State<'_, Dbs>, name: String, dir: String) -> Result<u32, String> {
    let path = Path::new(&dir).join(&name);
    crate::access::check(&path.to_string_lossy(), crate::access::May::Own)?;
    let conn = blocking(move || {
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let conn = Connection::open(&path).map_err(|e| e.to_string())?;
        conn.busy_timeout(Duration::from_secs(10)).map_err(|e| e.to_string())?;
        Ok(conn)
    })
    .await?;
    let id = state.next.fetch_add(1, Ordering::Relaxed) + 1;
    state.open.lock().unwrap().insert(id, Arc::new(Mutex::new(conn)));
    Ok(id)
}

#[tauri::command]
pub async fn db_close(state: State<'_, Dbs>, id: u32) -> Result<(), String> {
    // Dropping the last reference closes the connection.
    state.open.lock().unwrap().remove(&id);
    Ok(())
}

#[tauri::command]
pub async fn db_exec(state: State<'_, Dbs>, id: u32, sql: String) -> Result<(), String> {
    let db = state.get(id)?;
    blocking(move || db.lock().unwrap().execute_batch(&sql).map_err(|e| e.to_string())).await
}

#[tauri::command]
pub async fn db_run(
    state: State<'_, Dbs>,
    id: u32,
    sql: String,
    params: Vec<Json>,
) -> Result<RunResult, String> {
    let db = state.get(id)?;
    blocking(move || {
        let conn = db.lock().unwrap();
        let changes = conn
            .prepare_cached(&sql)
            .and_then(|mut st| st.execute(params_from_iter(params.iter().map(to_sql))))
            .map_err(|e| e.to_string())?;
        Ok(RunResult { changes, last_insert_row_id: conn.last_insert_rowid() })
    })
    .await
}

/// Rows as objects keyed by column name. `first` stops after one row.
#[tauri::command]
pub async fn db_query(
    state: State<'_, Dbs>,
    id: u32,
    sql: String,
    params: Vec<Json>,
    first: bool,
) -> Result<Vec<Map<String, Json>>, String> {
    let db = state.get(id)?;
    blocking(move || {
        let conn = db.lock().unwrap();
        let mut st = conn.prepare_cached(&sql).map_err(|e| e.to_string())?;
        let cols: Vec<String> = st.column_names().into_iter().map(|c| c.to_string()).collect();
        let mut rows = st
            .query(params_from_iter(params.iter().map(to_sql)))
            .map_err(|e| e.to_string())?;
        let mut out = Vec::new();
        while let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let mut obj = Map::with_capacity(cols.len());
            for (i, name) in cols.iter().enumerate() {
                obj.insert(name.clone(), from_sql(row.get_ref(i).map_err(|e| e.to_string())?));
            }
            out.push(obj);
            if first {
                break;
            }
        }
        Ok(out)
    })
    .await
}
