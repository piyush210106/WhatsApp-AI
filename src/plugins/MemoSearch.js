module.exports = {
    schema: {
        name: "search_memo",
        description: "Search long-term memory, past conversations, or saved notes using keywords.",
        db_table: "user_notes", // Used by ToolDispatcher for centralized SecurityDAC filtering
        parameters: {
            type: "object",
            properties: {
                query: { type: "string", description: "The keyword or phrase to search for." }
            },
            required: ["query"]
        }
    },

    execute: async (args, requestContext, kernel) => {
        if (!args.query) throw new Error("Missing required argument: query");

        // FTS5 Keyword Match Query — fixed join to use main.rowid (not main.id which is TEXT)
        const sql = `
            SELECT main.topic, main.content, main.row_sec, main.topic_sec, main.content_sec
            FROM user_notes_fts fts
            JOIN user_notes main ON fts.rowid = main.rowid
            WHERE user_notes_fts MATCH ?
            ORDER BY rank LIMIT 10
        `;
        
        // Clean query for FTS5 syntax safety
        const safeQuery = args.query.replace(/[^a-zA-Z0-9 ]/g, "");
        if (!safeQuery.trim()) return { system_note: "Invalid search query." };

        const rawResults = kernel.db.prepare(sql).all(safeQuery);

        // Return RAW results — SecurityDAC filtering is done centrally by ToolDispatcher
        return rawResults.length > 0 
            ? rawResults 
            : { system_note: "No matching memories found." };
    }
};
