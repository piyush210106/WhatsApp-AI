module.exports = {
    schema: {
        name: "save_calendar_event",
        description: "Saves a new event to the user's database calendar.",
        parameters: {
            type: "object",
            properties: {
                time: { type: "string", description: "Date and time of the event (e.g. '2026-10-15 14:00')" },
                title: { type: "string", description: "Short title of the event" },
                notes: { type: "string", description: "Detailed notes or links about the event" }
            },
            required: ["time", "title"]
        }
    },

    execute: async (args, requestContext, kernel) => {
        if (!args.time || !args.title) throw new Error("Missing required arguments: time, title");

        const targetRowSec = requestContext.chat_type === 'personal' 
            ? requestContext.sender_id 
            : requestContext.chat_id;

        const id = Date.now().toString() + "_" + Math.floor(Math.random() * 1000);

        // Security override defaults to NULL (defer to row_sec or registry)
        kernel.db.prepare(`
            INSERT INTO calendar_events (id, time, title, notes, row_sec) 
            VALUES (?, ?, ?, ?, ?)
        `).run(id, args.time, args.title, args.notes || null, targetRowSec);

        return { success: true, event_id: id, message: "Event successfully saved." };
    }
};
