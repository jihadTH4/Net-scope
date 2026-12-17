use std::path::Path;

use crate::discovery::{Device, NetworkSnapshot};
use rusqlite::{params, Connection};
use serde::Serialize;

pub struct Database {
    connection: Connection,
}

#[derive(Clone, Debug, Serialize, serde::Deserialize)]
pub struct SpeedTestRecord {
    pub date: String,
    pub download: f64,
    pub upload: f64,
    pub latency: f64,
    pub jitter: f64,
    pub probe_failures: f64,
    pub public_ip: Option<String>,
    pub server: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct ActivityRecord {
    pub id: i64,
    pub category: String,
    pub message: String,
    pub at: String,
}

impl Database {
    pub fn open(path: impl AsRef<Path>) -> rusqlite::Result<Self> {
        let connection = Connection::open(path)?;
        connection.pragma_update(None, "journal_mode", "WAL")?;
        connection.pragma_update(None, "foreign_keys", "ON")?;
        connection.execute_batch("CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY, applied_at TEXT NOT NULL);")?;
        let version: i64 = connection.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if version < 1 {
            connection.execute_batch("BEGIN IMMEDIATE;
              CREATE TABLE devices(ip TEXT NOT NULL, mac TEXT NOT NULL, interface_name TEXT NOT NULL, state TEXT NOT NULL, custom_name TEXT, trusted INTEGER NOT NULL DEFAULT 0, first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, PRIMARY KEY(ip,mac));
              CREATE TABLE activity(id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL);
              CREATE TABLE preferences(key TEXT PRIMARY KEY, value TEXT NOT NULL);
              CREATE TABLE speed_tests(id INTEGER PRIMARY KEY AUTOINCREMENT, download_mbps REAL NOT NULL, upload_mbps REAL NOT NULL, latency_ms REAL NOT NULL, public_ip TEXT, server TEXT NOT NULL, created_at TEXT NOT NULL);
              CREATE TABLE access_control(id INTEGER PRIMARY KEY AUTOINCREMENT, device_ip TEXT NOT NULL, action TEXT NOT NULL, adapter TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL);
              INSERT INTO schema_migrations(version, applied_at) VALUES (1, datetime('now'));
              PRAGMA user_version=1; COMMIT;")?;
        }
        let version: i64 = connection.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if version < 2 {
            connection.execute_batch("BEGIN IMMEDIATE;
              ALTER TABLE speed_tests ADD COLUMN jitter_ms REAL NOT NULL DEFAULT 0;
              ALTER TABLE speed_tests ADD COLUMN probe_failures_pct REAL NOT NULL DEFAULT 0;
              CREATE TABLE notifications(id INTEGER PRIMARY KEY AUTOINCREMENT, category TEXT NOT NULL, message TEXT NOT NULL, read INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
              INSERT INTO schema_migrations(version, applied_at) VALUES (2, datetime('now'));
              PRAGMA user_version=2; COMMIT;")?;
        }
        let version: i64 = connection.pragma_query_value(None, "user_version", |row| row.get(0))?;
        if version < 3 {
            connection.execute_batch(
                "BEGIN IMMEDIATE;
              ALTER TABLE devices ADD COLUMN notes TEXT;
              ALTER TABLE devices ADD COLUMN category TEXT;
              INSERT INTO schema_migrations(version, applied_at) VALUES (3, datetime('now'));
              PRAGMA user_version=3; COMMIT;",
            )?;
        }
        Ok(Self { connection })
    }

    pub fn record_scan(&mut self, snapshot: &NetworkSnapshot) -> rusqlite::Result<()> {
        let tx = self.connection.transaction()?;
        let scan_kind = if snapshot
            .note
            .as_deref()
            .is_some_and(|note| note.contains("bounded ICMP sweep"))
        {
            "Private IPv4 subnet ICMP sweep"
        } else {
            "Local neighbor table read"
        };
        tx.execute("UPDATE devices SET state='Not currently cached'", [])?;
        for device in &snapshot.devices {
            tx.execute("INSERT INTO devices(ip,mac,interface_name,state,first_seen,last_seen) VALUES(?1,?2,?3,?4,?5,?5) ON CONFLICT(ip,mac) DO UPDATE SET interface_name=excluded.interface_name,state=excluded.state,last_seen=excluded.last_seen", params![device.ip, device.mac, device.interface_name, device.state, snapshot.scanned_at.to_rfc3339()])?;
        }
        tx.execute(
            "INSERT INTO activity(category,message,created_at) VALUES('scan',?1,?2)",
            params![
                format!("{scan_kind} · {} entries", snapshot.devices.len()),
                snapshot.scanned_at.to_rfc3339()
            ],
        )?;
        tx.commit()
    }

    pub fn attach_device_history(
        &self,
        mut snapshot: NetworkSnapshot,
    ) -> rusqlite::Result<NetworkSnapshot> {
        let mut statement = self.connection.prepare("SELECT ip,mac,interface_name,state,custom_name,trusted,notes,category,first_seen,last_seen FROM devices ORDER BY ip")?;
        let saved: Vec<Device> = statement
            .query_map([], |row| {
                Ok(Device {
                    ip: row.get(0)?,
                    mac: row.get(1)?,
                    interface_name: row.get(2)?,
                    state: row.get(3)?,
                    hostname: None,
                    custom_name: row.get(4)?,
                    trusted: row.get::<_, i64>(5)? != 0,
                    notes: row.get(6)?,
                    category: row.get(7)?,
                    first_seen: row.get(8)?,
                    last_seen: row.get(9)?,
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?;
        let live = std::mem::take(&mut snapshot.devices);
        snapshot.devices = saved.into_iter().map(|mut device| {
            if let Some(current) = live.iter().find(|d| d.ip == device.ip && d.mac == device.mac) {
                device.hostname = current.hostname.clone();
                if device.category.is_none() { device.category = current.category.clone(); }
            }
            device
        }).collect();
        Ok(snapshot)
    }

    pub fn update_device(
        &self,
        ip: &str,
        custom_name: Option<&str>,
        trusted: bool,
        notes: Option<&str>,
        category: Option<&str>,
    ) -> rusqlite::Result<()> {
        self.connection.execute(
            "UPDATE devices SET custom_name=?1,trusted=?2,notes=?3,category=?4 WHERE ip=?5",
            params![
                custom_name,
                if trusted { 1_i64 } else { 0_i64 },
                notes,
                category,
                ip
            ],
        )?;
        Ok(())
    }

    pub fn save_preference(&self, key: &str, value: &str) -> rusqlite::Result<()> {
        self.connection.execute("INSERT INTO preferences(key,value) VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=excluded.value", params![key, value])?;
        Ok(())
    }

    pub fn get_preferences(&self) -> rusqlite::Result<std::collections::HashMap<String, String>> {
        let mut statement = self
            .connection
            .prepare("SELECT key,value FROM preferences")?;
        let rows = statement.query_map([], |row| Ok((row.get(0)?, row.get(1)?)))?;
        rows.collect()
    }

    pub fn record_speed_test(&self, record: &SpeedTestRecord) -> rusqlite::Result<()> {
        self.connection.execute("INSERT INTO speed_tests(download_mbps,upload_mbps,latency_ms,jitter_ms,probe_failures_pct,public_ip,server,created_at) VALUES(?1,?2,?3,?4,?5,?6,?7,?8)", params![record.download, record.upload, record.latency, record.jitter, record.probe_failures, record.public_ip, record.server, record.date])?;
        self.connection.execute(
            "INSERT INTO activity(category,message,created_at) VALUES('speed_test',?1,?2)",
            params![
                format!(
                    "Speed test · {:.1} / {:.1} Mbps",
                    record.download, record.upload
                ),
                record.date
            ],
        )?;
        Ok(())
    }

    pub fn list_speed_tests(&self, limit: i64) -> rusqlite::Result<Vec<SpeedTestRecord>> {
        let mut statement = self.connection.prepare("SELECT download_mbps,upload_mbps,latency_ms,jitter_ms,packet_loss_pct,public_ip,server,created_at FROM speed_tests ORDER BY id DESC LIMIT ?1")?;
        let rows = statement.query_map([limit.clamp(1, 100)], |row| {
            Ok(SpeedTestRecord {
                download: row.get(0)?,
                upload: row.get(1)?,
                latency: row.get(2)?,
                jitter: row.get(3)?,
                probe_failures: row.get(4)?,
                public_ip: row.get(5)?,
                server: row.get(6)?,
                date: row.get(7)?,
            })
        })?;
        rows.collect()
    }

    pub fn list_activity(&self, limit: i64) -> rusqlite::Result<Vec<ActivityRecord>> {
        let mut statement = self.connection.prepare(
            "SELECT id,category,message,created_at FROM activity ORDER BY id DESC LIMIT ?1",
        )?;
        let rows = statement.query_map([limit.clamp(1, 500)], |row| {
            Ok(ActivityRecord {
                id: row.get(0)?,
                category: row.get(1)?,
                message: row.get(2)?,
                at: row.get(3)?,
            })
        })?;
        rows.collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn migrations_create_local_tables() {
        let db = Database::open(":memory:").unwrap();
        let count: i64 = db
            .connection
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |row| {
                row.get(0)
            })
            .unwrap();
        assert_eq!(count, 3);
    }
}
