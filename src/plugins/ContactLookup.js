module.exports = {
    schema: {
        name: "contact_lookup",
        description: "Look up a contact by name or phone number. Returns their name, phone number, and assigned cohorts/groups.",
        db_table: "contact_manager",
        parameters: {
            type: "object",
            properties: {
                query: { type: "string", description: "Name or phone number to search for (partial match supported)" }
            },
            required: ["query"]
        }
    },

    execute: async (args, requestContext, kernel) => {
        if (!args.query) throw new Error("Missing required argument: query");

        const searchTerm = `%${args.query}%`;
        
        // Return RAW rows — SecurityDAC filtering is centralized in ToolDispatcher.
        // SchemaRegistry will strip phone_number (internal) and assigned_cohorts (internal)
        // for non-admin users, leaving only name (global).
        const results = kernel.db.prepare(`
            SELECT phone_number, name, assigned_cohorts 
            FROM contact_manager 
            WHERE name LIKE ? OR phone_number LIKE ?
            LIMIT 10
        `).all(searchTerm, searchTerm);

        if (results.length === 0) {
            return { system_note: `No contacts found matching "${args.query}".` };
        }

        // Return raw rows — DO NOT transform. SecurityDAC needs original column names.
        return results;
    }
};
