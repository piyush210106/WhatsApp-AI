module.exports = {
    schema: {
        name: "manage_cohort",
        description: "ADMIN ONLY. Add or remove a cohort/badge tag from a contact. Use this to manage access control groups like @close_friends, @kros_devs, etc.",
        parameters: {
            type: "object",
            properties: {
                phone_number: { type: "string", description: "The contact's phone number (e.g. '+919999999999')" },
                action: { type: "string", description: "'add' or 'remove'" },
                cohort: { type: "string", description: "The cohort tag to add/remove (e.g. '@close_friends', '@kros_devs', 'group_mnnit_study')" },
                name: { type: "string", description: "Optional: contact name (used when adding a new contact)" }
            },
            required: ["phone_number", "action", "cohort"]
        }
    },

    execute: async (args, requestContext, kernel) => {
        // ADMIN ONLY — strict enforcement
        if (!requestContext.is_admin) {
            return { error: "ACCESS DENIED. Only the master admin can manage cohorts." };
        }

        if (!args.phone_number || !args.action || !args.cohort) {
            throw new Error("Missing required arguments: phone_number, action, cohort");
        }

        const action = args.action.toLowerCase();
        if (action !== 'add' && action !== 'remove') {
            throw new Error("Action must be 'add' or 'remove'.");
        }

        // Check if contact exists
        const existing = kernel.db.prepare(
            `SELECT phone_number, name, assigned_cohorts FROM contact_manager WHERE phone_number = ?`
        ).get(args.phone_number);

        if (!existing && action === 'add') {
            // Create new contact with the cohort
            const cohorts = JSON.stringify([args.cohort]);
            kernel.db.prepare(
                `INSERT INTO contact_manager (phone_number, name, assigned_cohorts) VALUES (?, ?, ?)`
            ).run(args.phone_number, args.name || 'Unknown', cohorts);
            
            return { success: true, message: `Created contact ${args.phone_number} with cohort [${args.cohort}].` };
        }

        if (!existing) {
            return { error: `Contact ${args.phone_number} not found. Use action 'add' to create it.` };
        }

        // Parse existing cohorts
        let cohorts = [];
        try { cohorts = JSON.parse(existing.assigned_cohorts || '[]'); } catch(e) {}

        if (action === 'add') {
            if (cohorts.includes(args.cohort)) {
                return { message: `Contact ${existing.name} already has cohort [${args.cohort}].` };
            }
            cohorts.push(args.cohort);
        } else {
            const idx = cohorts.indexOf(args.cohort);
            if (idx === -1) {
                return { message: `Contact ${existing.name} doesn't have cohort [${args.cohort}].` };
            }
            cohorts.splice(idx, 1);
        }

        // Update name if provided
        const newName = args.name || existing.name;
        kernel.db.prepare(
            `UPDATE contact_manager SET assigned_cohorts = ?, name = ? WHERE phone_number = ?`
        ).run(JSON.stringify(cohorts), newName, args.phone_number);

        return { 
            success: true, 
            message: `${action === 'add' ? 'Added' : 'Removed'} cohort [${args.cohort}] ${action === 'add' ? 'to' : 'from'} ${newName}.`,
            current_cohorts: cohorts
        };
    }
};
