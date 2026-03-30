const db = require('./Database');

class PerformanceGov {
    constructor(track, chat_id) {
        this.track = track;
        this.chat_id = chat_id;
        this.valid_call_count = 0;
        this.syntax_error_count = 0;
    }

    incrementValidCall() {
        this.valid_call_count++;
    }

    incrementSyntaxError() {
        this.syntax_error_count++;
    }

    isCognitiveLimitReached(limit) {
        return this.valid_call_count >= limit;
    }

    isSyntaxLimitReached(limit) {
        return this.syntax_error_count >= limit;
    }

    triggerTermination(error, contextLog, onTerminateCb) {
        console.error(`[TERMINATION PROTOCOL] Limit breached in ${this.track} for ${this.chat_id}`);
        
        // Log to system_logs
        try {
            db.prepare(`
                INSERT INTO system_logs (id, level, event_type, message, metadata_json) 
                VALUES (?, ?, ?, ?, ?)
            `).run(Date.now().toString(), "CRITICAL", "TERMINATION", error.message, JSON.stringify(contextLog));
        } catch (dbErr) {
            console.error("[PerformanceGov] Failed to write log:", dbErr.message);
        }

        if (onTerminateCb) onTerminateCb(error);
    }
}

module.exports = PerformanceGov;
