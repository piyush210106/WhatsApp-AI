const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const dbPath = path.join(__dirname, '../../data/kernel.sqlite');

// Ensure directory exists
const dataDir = path.dirname(dbPath);
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
}

const db = new Database(dbPath);

// Enable WAL mode for concurrent read/writes
db.pragma('journal_mode = WAL');

// Initialize the Shadow Schema and Core Tables
function initSchema() {
    db.exec(`
        CREATE TABLE IF NOT EXISTS system_logs (
            id TEXT PRIMARY KEY,
            timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
            level TEXT,
            event_type TEXT,
            message TEXT,
            metadata_json TEXT
        );

        CREATE TABLE IF NOT EXISTS active_jobs (
            id TEXT PRIMARY KEY,
            chat_id TEXT,
            plan_json TEXT,
            current_step INTEGER,
            status TEXT,
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS contact_manager (
            phone_number TEXT PRIMARY KEY,
            name TEXT,
            assigned_cohorts TEXT -- JSON array string
        );

        CREATE TABLE IF NOT EXISTS calendar_events (
            id TEXT PRIMARY KEY,
            time TEXT,
            title TEXT,
            notes TEXT,
            -- Alias columns (shown when access denied instead of stripping)
            title_alias TEXT DEFAULT NULL,
            notes_alias TEXT DEFAULT NULL,
            -- Shadow Security Columns (Cell-Level ACL)
            time_sec TEXT DEFAULT NULL,
            title_sec TEXT DEFAULT NULL,
            notes_sec TEXT DEFAULT NULL,
            row_sec TEXT DEFAULT NULL
        );

        CREATE TABLE IF NOT EXISTS user_notes (
            id TEXT PRIMARY KEY,
            topic TEXT,
            content TEXT,
            -- Alias columns (shown when access denied)
            topic_alias TEXT DEFAULT NULL,
            content_alias TEXT DEFAULT NULL,
            -- Shadow Security Columns
            topic_sec TEXT DEFAULT NULL,
            content_sec TEXT DEFAULT NULL,
            row_sec TEXT DEFAULT NULL
        );

        CREATE TABLE IF NOT EXISTS reminders (
            id TEXT PRIMARY KEY,
            chat_id TEXT NOT NULL,
            sender_id TEXT,
            remind_at TEXT NOT NULL,
            message TEXT NOT NULL,
            status TEXT DEFAULT 'pending',
            created_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS dashboard_guidelines (
            id TEXT PRIMARY KEY,
            level INTEGER NOT NULL DEFAULT 0,
            target_id TEXT DEFAULT NULL,
            target_name TEXT DEFAULT NULL,
            guidelines_text TEXT NOT NULL,
            updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
        );

        -- FTS5 Index for Long-Term Memory
        CREATE VIRTUAL TABLE IF NOT EXISTS user_notes_fts USING fts5(
            topic, 
            content, 
            content='user_notes', 
            content_rowid='rowid'
        );

        -- FTS Triggers
        CREATE TRIGGER IF NOT EXISTS user_notes_ai AFTER INSERT ON user_notes BEGIN
            INSERT INTO user_notes_fts(rowid, topic, content) 
            VALUES (new.rowid, new.topic, new.content);
        END;

        CREATE TRIGGER IF NOT EXISTS user_notes_ad AFTER DELETE ON user_notes BEGIN
            INSERT INTO user_notes_fts(user_notes_fts, rowid, topic, content) 
            VALUES ('delete', old.rowid, old.topic, old.content);
        END;

        CREATE TRIGGER IF NOT EXISTS user_notes_au AFTER UPDATE ON user_notes BEGIN
            INSERT INTO user_notes_fts(user_notes_fts, rowid, topic, content) 
            VALUES ('delete', old.rowid, old.topic, old.content);
            INSERT INTO user_notes_fts(rowid, topic, content) 
            VALUES (new.rowid, new.topic, new.content);
        END;
    `);
}

initSchema();

module.exports = db;
