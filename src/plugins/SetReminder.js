module.exports = {
    schema: {
        name: "set_reminder",
        description: "Set a reminder that will send a WhatsApp message at a specific future time. Use this when the user says 'remind me' or 'alert me at'.",
        parameters: {
            type: "object",
            properties: {
                remind_at: { type: "string", description: "ISO 8601 datetime or human-readable time (e.g. '2026-03-30T17:00:00', '5:00 PM today'). MUST call get_datetime first to know the current time." },
                message: { type: "string", description: "The reminder message to send" },
                target_chat: { type: "string", description: "Optional: chat ID to send the reminder to. Defaults to the current chat." }
            },
            required: ["remind_at", "message"]
        }
    },

    execute: async (args, requestContext, kernel) => {
        if (!args.remind_at || !args.message) throw new Error("Missing required arguments: remind_at, message");

        // Parse the remind_at time
        const remindDate = new Date(args.remind_at);
        if (isNaN(remindDate.getTime())) {
            throw new Error(`Invalid date format: "${args.remind_at}". Please use ISO 8601 format like "2026-03-30T17:00:00".`);
        }

        const now = new Date();
        if (remindDate <= now) {
            throw new Error("Reminder time must be in the future.");
        }

        const id = Date.now().toString() + "_" + Math.floor(Math.random() * 1000);
        const targetChat = args.target_chat || requestContext.chat_id;

        kernel.db.prepare(`
            INSERT INTO reminders (id, chat_id, sender_id, remind_at, message, status)
            VALUES (?, ?, ?, ?, ?, 'pending')
        `).run(id, targetChat, requestContext.sender_id, remindDate.toISOString(), args.message);

        const timeUntil = Math.round((remindDate - now) / 60000); // minutes
        const humanTime = remindDate.toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: true, day: 'numeric', month: 'short' });

        return { 
            success: true, 
            reminder_id: id, 
            message: `Reminder set for ${humanTime} (in ~${timeUntil} minutes): "${args.message}"` 
        };
    }
};
