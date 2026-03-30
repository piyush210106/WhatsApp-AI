/**
 * ModelTelemetry — Singleton tracking per-model performance stats.
 * Called from TrackA/TrackB after each LLM call.
 */
class ModelTelemetry {
    static stats = {};

    static record(modelName, { success = true, tokens = 0, latencyMs = 0 } = {}) {
        if (!this.stats[modelName]) {
            this.stats[modelName] = {
                model: modelName,
                requests_today: 0,
                tokens_today: 0,
                successes: 0,
                failures: 0,
                avg_latency_ms: 0,
                last_used: null,
                last_latency_ms: 0,
                fallback_count: 0
            };
        }

        const s = this.stats[modelName];
        s.requests_today++;
        s.tokens_today += tokens;
        s.last_used = new Date().toISOString();
        s.last_latency_ms = latencyMs;

        if (success) {
            s.successes++;
            // Running average
            s.avg_latency_ms = Math.round(((s.avg_latency_ms * (s.successes - 1)) + latencyMs) / s.successes);
        } else {
            s.failures++;
        }
    }

    static recordFallback(modelName) {
        if (!this.stats[modelName]) this.record(modelName, { success: false });
        this.stats[modelName].fallback_count++;
    }

    static getStats() {
        return Object.values(this.stats);
    }

    static getModelStats(modelName) {
        return this.stats[modelName] || null;
    }

    // Reset daily counters (call from a cron or on new day detection)
    static resetDaily() {
        for (const key in this.stats) {
            this.stats[key].requests_today = 0;
            this.stats[key].tokens_today = 0;
        }
    }
}

module.exports = ModelTelemetry;
