const db = require('../kernel/Database');

/**
 * ReminderDaemon - Background service that checks for due reminders every 30s
 * and dispatches them via the WhatsApp client.
 */
class ReminderDaemon {
    static client = null;
    static intervalId = null;

    /**
     * Start the daemon with a reference to the WhatsApp client
     * @param {Object} waClient - The whatsapp-web.js Client instance
     */
    static start(waClient) {
        this.client = waClient;
        
        // Check every 30 seconds for due reminders
        this.intervalId = setInterval(() => this.checkReminders(), 30000);
        console.log('[ReminderDaemon] ⏰ Background reminder service started (30s interval)');
    }

    static async checkReminders() {
        try {
            const now = new Date().toISOString();
            
            const dueReminders = db.prepare(`
                SELECT * FROM reminders 
                WHERE status = 'pending' AND remind_at <= ?
            `).all(now);

            for (const reminder of dueReminders) {
                try {
                    // Mark as sent immediately to prevent double-dispatch
                    db.prepare(`UPDATE reminders SET status = 'sent' WHERE id = ?`).run(reminder.id);
                    
                    const reminderText = `⏰ *Reminder*\n\n${reminder.message}`;
                    await this.client.sendMessage(reminder.chat_id, reminderText);
                    
                    console.log(`[ReminderDaemon] ✅ Dispatched reminder "${reminder.message}" to ${reminder.chat_id.substring(0, 12)}...`);
                } catch (sendErr) {
                    console.error(`[ReminderDaemon] ❌ Failed to send reminder ${reminder.id}:`, sendErr.message);
                    // Revert status so it retries next cycle
                    db.prepare(`UPDATE reminders SET status = 'pending' WHERE id = ?`).run(reminder.id);
                }
            }
        } catch (e) {
            // Silent — don't crash the daemon on DB errors
        }
    }

    static stop() {
        if (this.intervalId) {
            clearInterval(this.intervalId);
            console.log('[ReminderDaemon] Stopped.');
        }
    }
}

module.exports = ReminderDaemon;
