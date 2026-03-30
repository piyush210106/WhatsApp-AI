module.exports = {
    schema: {
        name: "query_calendar",
        description: "Searches the calendar database for events matching a specific date, time, or topic. Use this to check availability or find meetings.",
        db_table: "calendar_events", // Used by ToolDispatcher for centralized SecurityDAC filtering
        parameters: {
            type: "object",
            properties: {
                date: { type: "string", description: "Date string to search for (e.g. '2026-03-30', or leave empty to fetch all upcoming)" },
                keyword: { type: "string", description: "Optional title or notes keyword to filter events" }
            },
            required: []
        }
    },

    execute: async (args, requestContext, kernel) => {
        const keyword = `%${args.keyword || ''}%`;
        const dateQuery = `%${args.date || ''}%`;
        
        // Return RAW results — SecurityDAC filtering is done centrally by ToolDispatcher
        const rows = kernel.db.prepare(`
            SELECT * FROM calendar_events 
            WHERE (time LIKE ?) AND (title LIKE ? OR notes LIKE ?)
            ORDER BY time ASC
            LIMIT 20
        `).all(dateQuery, keyword, keyword);

        return rows.length > 0 ? rows : { system_note: "No events found matching this criteria." };
    }
};
