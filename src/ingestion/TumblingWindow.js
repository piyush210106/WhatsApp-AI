const HeuristicGate = require('./HeuristicGate');
const EdgeRouter = require('./EdgeRouter');
const { TUMBLING_WINDOW_SECONDS, TUMBLING_WINDOW_BATCH_LIMIT } = require('../../config/HardwareConfig');

class TumblingWindow {
    /**
     * @param {Function} onFlush - Callback(chat_id, messagesArray, requires_reasoning)
     */
    constructor(onFlush) {
        // chat_id -> { messages: [], signal_weight: 0, timer: NodeJS.Timeout }
        this.windows = new Map();
        this.onFlush = onFlush;
    }

    /**
     * Ingest a new message into the window
     * @param {Object} msg - The sanitized message object from WhatsAppDaemon
     */
    addMessage(msg) {
        const { chat_id, text } = msg;
        
        if (!this.windows.has(chat_id)) {
            this.windows.set(chat_id, {
                messages: [],
                signal_weight: 0,
                timer: setTimeout(() => this.flush(chat_id), TUMBLING_WINDOW_SECONDS * 1000)
            });
        }

        const window = this.windows.get(chat_id);
        const weight = HeuristicGate.evaluate(text);
        
        window.messages.push(msg);
        window.signal_weight += weight;

        console.log(`[TumblingWindow] 📩 Msg from ${chat_id.substring(0,8)}... | Weight: ${weight} | Total Signal: ${window.signal_weight}/${TUMBLING_WINDOW_BATCH_LIMIT} | Text: "${(text || '').substring(0, 60)}"`);

        // Dual-trigger check
        if (window.signal_weight >= TUMBLING_WINDOW_BATCH_LIMIT) {
            clearTimeout(window.timer);
            this.flush(chat_id);
        }
    }

    /**
     * Flushes the window, runs it through EdgeRouter, and triggers callback
     */
    async flush(chat_id) {
        const window = this.windows.get(chat_id);
        if (!window || window.messages.length === 0) return;

        // Immediately delete from memory to prevent race conditions while processing
        this.windows.delete(chat_id);

        console.log(`\n[TumblingWindow] ⏰ FLUSH triggered for ${chat_id.substring(0,8)}... | ${window.messages.length} messages in batch`);

        // Format batched messages for EdgeRouter
        const batchedMessagesString = window.messages
            .map(m => `"${m.text || ''}"`)
            .join(', ');

        console.log(`[TumblingWindow] 🔀 Sending to EdgeRouter for classification...`);
        const routingDecision = await EdgeRouter.classify(batchedMessagesString);
        console.log(`[TumblingWindow] 🏷️  EdgeRouter verdict: spam=${routingDecision.is_spam}, reasoning=${routingDecision.requires_reasoning}`);

        if (routingDecision.is_spam) {
            console.log(`[TUMBLING WINDOW] Batch from ${chat_id} marked as SPAM. Dropping.`);
            return;
        }

        // Pass to Engine / Execution Tracks
        this.onFlush(chat_id, window.messages, routingDecision);
    }
}

module.exports = TumblingWindow;
