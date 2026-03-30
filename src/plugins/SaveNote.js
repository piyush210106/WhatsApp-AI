module.exports = {
    schema: {
        name: "save_note",
        description: "Save a note, piece of information, or knowledge to long-term memory. Use this when the user asks you to remember something, or when you learn important information during a conversation.",
        parameters: {
            type: "object",
            properties: {
                topic: { type: "string", description: "Short topic/title for the note (e.g. 'Rahul birthday', 'project deadline')" },
                content: { type: "string", description: "The full content/details to remember" }
            },
            required: ["topic", "content"]
        }
    },

    execute: async (args, requestContext, kernel) => {
        if (!args.topic || !args.content) throw new Error("Missing required arguments: topic, content");

        const id = Date.now().toString() + "_" + Math.floor(Math.random() * 1000);

        // Row-level security: lock to sender (DM) or group (group chat)
        const targetRowSec = requestContext.chat_type === 'personal' 
            ? requestContext.sender_id 
            : requestContext.chat_id;

        kernel.db.prepare(`
            INSERT INTO user_notes (id, topic, content, row_sec) 
            VALUES (?, ?, ?, ?)
        `).run(id, args.topic, args.content, targetRowSec);

        return { success: true, note_id: id, message: `Note "${args.topic}" saved successfully.` };
    }
};
