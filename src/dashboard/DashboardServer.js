const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const db = require('../kernel/Database');
const ModelTelemetry = require('../kernel/ModelTelemetry');

class DashboardServer {
    static io = null;
    static app = null;
    static server = null;
    static logBuffer = [];
    static MAX_LOG_BUFFER = 500;
    static kernelState = {
        whatsapp: 'initializing',
        uptime_start: Date.now(),
        paused: false
    };

    static start(port = 3000) {
        this.app = express();
        this.server = http.createServer(this.app);
        this.io = new Server(this.server, { cors: { origin: '*' } });

        this.app.use(express.json());
        this.app.use(express.static(path.join(__dirname)));

        // Serve dashboard.html on root
        this.app.get('/', (req, res) => {
            res.sendFile(path.join(__dirname, 'dashboard.html'));
        });

        // Intercept console for live streaming
        this._hijackConsole();

        // REST API
        this._registerRoutes();

        // Socket.io
        this.io.on('connection', (socket) => {
            // Send initial state on connect
            socket.emit('status', this.kernelState);
            socket.emit('log:history', this.logBuffer.slice(-200));
            socket.emit('telemetry', ModelTelemetry.getStats());
        });

        this.server.listen(port, () => {
            console.log(`[Dashboard] 🌐 Command Center live at http://localhost:${port}`);
        });
    }

    static emitStatus(key, value) {
        this.kernelState[key] = value;
        if (this.io) this.io.emit('status', this.kernelState);
    }

    static emitQR(qrData) {
        if (this.io) this.io.emit('qr', qrData);
    }

    static emitNotification(level, message, metadata = {}) {
        const entry = {
            id: Date.now().toString(),
            timestamp: new Date().toISOString(),
            level,
            message,
            metadata
        };
        // Also store in DB
        try {
            db.prepare(`INSERT INTO system_logs (id, level, event_type, message, metadata_json)
                VALUES (?, ?, ?, ?, ?)`).run(entry.id, level, 'DASHBOARD_NOTIFY', message, JSON.stringify(metadata));
        } catch (e) { /* ignore */ }
        if (this.io) this.io.emit('notification', entry);
    }

    static _hijackConsole() {
        const origLog = console.log;
        const origErr = console.error;
        const origWarn = console.warn;
        let isEmitting = false; // Recursion guard

        const pushLog = (level, args) => {
            if (isEmitting) return; // Prevent infinite loop
            try {
                const text = args.map(a => {
                    if (typeof a === 'string') return a;
                    try { return JSON.stringify(a); } catch { return String(a); }
                }).join(' ');
                const entry = { timestamp: new Date().toISOString(), level, text };
                this.logBuffer.push(entry);
                if (this.logBuffer.length > this.MAX_LOG_BUFFER) this.logBuffer.shift();
                if (this.io) {
                    isEmitting = true;
                    this.io.emit('log', entry);
                    isEmitting = false;
                }
            } catch (e) { isEmitting = false; }
        };

        console.log = (...args) => { origLog.apply(console, args); pushLog('info', args); };
        console.error = (...args) => { origErr.apply(console, args); pushLog('error', args); };
        console.warn = (...args) => { origWarn.apply(console, args); pushLog('warn', args); };
    }

    static _registerRoutes() {
        const app = this.app;

        // --- STATUS ---
        app.get('/api/status', (req, res) => {
            res.json({
                ...this.kernelState,
                uptime_seconds: Math.floor((Date.now() - this.kernelState.uptime_start) / 1000)
            });
        });

        app.post('/api/killswitch', (req, res) => {
            this.kernelState.paused = !this.kernelState.paused;
            this.io.emit('status', this.kernelState);
            res.json({ paused: this.kernelState.paused });
        });

        // --- TELEMETRY ---
        app.get('/api/telemetry', (req, res) => {
            res.json(ModelTelemetry.getStats());
        });

        // --- SYSTEM LOGS ---
        app.get('/api/logs', (req, res) => {
            const limit = parseInt(req.query.limit) || 50;
            const rows = db.prepare(`SELECT * FROM system_logs ORDER BY timestamp DESC LIMIT ?`).all(limit);
            res.json(rows);
        });

        // --- CALENDAR EVENTS ---
        app.get('/api/calendar', (req, res) => {
            res.json(db.prepare(`SELECT * FROM calendar_events ORDER BY time ASC`).all());
        });
        app.post('/api/calendar', (req, res) => {
            const { id, time, title, title_alias, notes, notes_alias, title_sec, notes_sec, row_sec } = req.body;
            const eventId = id || Date.now().toString();
            db.prepare(`INSERT OR REPLACE INTO calendar_events (id, time, title, title_alias, notes, notes_alias, title_sec, notes_sec, row_sec) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
                .run(eventId, time, title, title_alias || null, notes, notes_alias || null, title_sec || null, notes_sec || null, row_sec || null);
            res.json({ success: true, id: eventId });
        });
        app.delete('/api/calendar/:id', (req, res) => {
            db.prepare(`DELETE FROM calendar_events WHERE id = ?`).run(req.params.id);
            res.json({ success: true });
        });

        // --- USER NOTES ---
        app.get('/api/notes', (req, res) => {
            res.json(db.prepare(`SELECT * FROM user_notes ORDER BY rowid DESC`).all());
        });
        app.post('/api/notes', (req, res) => {
            const { id, topic, content, row_sec } = req.body;
            const noteId = id || Date.now().toString();
            db.prepare(`INSERT OR REPLACE INTO user_notes (id, topic, content, row_sec) VALUES (?, ?, ?, ?)`)
                .run(noteId, topic, content, row_sec || null);
            res.json({ success: true, id: noteId });
        });
        app.delete('/api/notes/:id', (req, res) => {
            db.prepare(`DELETE FROM user_notes WHERE id = ?`).run(req.params.id);
            res.json({ success: true });
        });

        // --- REMINDERS ---
        app.get('/api/reminders', (req, res) => {
            res.json(db.prepare(`SELECT * FROM reminders ORDER BY remind_at ASC`).all());
        });
        app.delete('/api/reminders/:id', (req, res) => {
            db.prepare(`DELETE FROM reminders WHERE id = ?`).run(req.params.id);
            res.json({ success: true });
        });

        // --- CONTACTS ---
        app.get('/api/contacts', (req, res) => {
            res.json(db.prepare(`SELECT * FROM contact_manager ORDER BY name ASC`).all());
        });
        app.post('/api/contacts', (req, res) => {
            const { phone_number, name, assigned_cohorts } = req.body;
            const cohorts = typeof assigned_cohorts === 'string' ? assigned_cohorts : JSON.stringify(assigned_cohorts || []);
            db.prepare(`INSERT OR REPLACE INTO contact_manager (phone_number, name, assigned_cohorts) VALUES (?, ?, ?)`)
                .run(phone_number, name, cohorts);
            res.json({ success: true });
        });
        app.delete('/api/contacts/:phone', (req, res) => {
            db.prepare(`DELETE FROM contact_manager WHERE phone_number = ?`).run(req.params.phone);
            res.json({ success: true });
        });
        app.post('/api/contacts/:phone/cohorts', (req, res) => {
            const { action, cohort } = req.body;
            const row = db.prepare(`SELECT assigned_cohorts FROM contact_manager WHERE phone_number = ?`).get(req.params.phone);
            if (!row) return res.status(404).json({ error: 'Contact not found' });
            let cohorts = [];
            try { cohorts = JSON.parse(row.assigned_cohorts || '[]'); } catch (e) { }
            if (action === 'add' && !cohorts.includes(cohort)) cohorts.push(cohort);
            if (action === 'remove') cohorts = cohorts.filter(c => c !== cohort);
            db.prepare(`UPDATE contact_manager SET assigned_cohorts = ? WHERE phone_number = ?`).run(JSON.stringify(cohorts), req.params.phone);
            res.json({ success: true, cohorts });
        });

        // --- SECURITY & ALIAS EDITOR ---
        app.put('/api/data/:table/:id/security', (req, res) => {
            const { table, id } = req.params;
            const allowed = ['calendar_events', 'user_notes'];
            if (!allowed.includes(table)) return res.status(400).json({ error: 'Table not allowed' });
            const updates = req.body; // e.g. { "title_sec": "@close_friends", "title_alias": "Busy" }
            const validCols = Object.keys(updates).filter(k => k.endsWith('_sec') || k.endsWith('_alias'));
            if (validCols.length === 0) return res.status(400).json({ error: 'No _sec or _alias columns provided' });
            const setClauses = validCols.map(c => `${c} = ?`).join(', ');
            const values = validCols.map(c => updates[c] || null);
            db.prepare(`UPDATE ${table} SET ${setClauses} WHERE id = ?`).run(...values, id);
            res.json({ success: true });
        });

        // --- GUIDELINES (Prompt Lab) ---
        app.get('/api/guidelines', (req, res) => {
            res.json(db.prepare(`SELECT * FROM dashboard_guidelines ORDER BY level ASC, target_name ASC`).all());
        });
        app.post('/api/guidelines', (req, res) => {
            const { id, level, target_id, target_name, guidelines_text } = req.body;
            const gId = id || Date.now().toString();
            db.prepare(`INSERT OR REPLACE INTO dashboard_guidelines (id, level, target_id, target_name, guidelines_text, updated_at) 
                VALUES (?, ?, ?, ?, ?, datetime('now'))`).run(gId, level, target_id || null, target_name || null, guidelines_text);
            res.json({ success: true, id: gId });
        });
        app.delete('/api/guidelines/:id', (req, res) => {
            db.prepare(`DELETE FROM dashboard_guidelines WHERE id = ?`).run(req.params.id);
            res.json({ success: true });
        });
    }
}

module.exports = DashboardServer;
