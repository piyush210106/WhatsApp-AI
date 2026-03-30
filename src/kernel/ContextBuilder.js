const db = require('./Database');

class ContextBuilder {
    /**
     * Constructs the Skeleton Key (RequestContext) for a given message batch
     * @param {string} sender_id 
     * @param {string} chat_id 
     * @param {string} chat_type - 'personal' or 'group'
     * @returns {Object} RequestContext
     */
    static buildRequestContext(sender_id, chat_id, chat_type) {
        const { MASTER_ADMIN_NUMBER } = process.env;
        const is_admin = (sender_id === MASTER_ADMIN_NUMBER);
        
        // Base implicit badges
        let badges = [sender_id, chat_id, "global"];

        // Tier 2 "Broad" Badges — auto-assigned based on chat_type
        // Allows data to be scoped to "all personal chats" or "all group chats"
        if (chat_type === 'personal') badges.push('@personal_chats');
        if (chat_type === 'group') badges.push('@group_chats');

        // Query assigned cohorts from contact manager
        try {
            const userRow = db.prepare(`SELECT assigned_cohorts FROM contact_manager WHERE phone_number = ?`).get(sender_id);
            if (userRow && userRow.assigned_cohorts) {
                const cohorts = JSON.parse(userRow.assigned_cohorts);
                badges.push(...cohorts);
            }
        } catch (error) {
            // Table might be empty or missing row, safe to ignore
        }

        // DM Context Inheritance (Spec 03, Line 3883):
        // If personal DM, find mutual groups shared between admin and sender,
        // and append those group IDs to badges so DMs inherit group-level read permissions.
        if (chat_type === 'personal' && !is_admin) {
            try {
                // Query message history to find groups where both admin and sender have participated
                // For now, use a simple approach: check contact_manager for shared group cohorts
                const adminRow = db.prepare(`SELECT assigned_cohorts FROM contact_manager WHERE phone_number = ?`).get(MASTER_ADMIN_NUMBER);
                if (adminRow && adminRow.assigned_cohorts) {
                    const adminCohorts = JSON.parse(adminRow.assigned_cohorts);
                    const userRow = db.prepare(`SELECT assigned_cohorts FROM contact_manager WHERE phone_number = ?`).get(sender_id);
                    if (userRow && userRow.assigned_cohorts) {
                        const userCohorts = JSON.parse(userRow.assigned_cohorts);
                        // Find intersection of group-type cohorts (those starting with 'group_')
                        const mutualGroups = adminCohorts.filter(c => c.startsWith('group_') && userCohorts.includes(c));
                        badges.push(...mutualGroups);
                    }
                }
            } catch (e) {
                // Safe to continue without inheritance
            }
        }

        return {
            sender_id,
            chat_id,
            chat_type,
            is_admin,
            badges
        };
    }

    /**
     * Formats the conversation history template
     * @param {Array} messagesArray 
     * @param {boolean} is_admin 
     * @param {string} chat_id 
     * @param {string} chat_type - 'group' or 'personal'
     * @param {boolean} is_engaged - Indicates if bot was directly addressed
     */
    static formatPrompt(messagesArray, is_admin, chat_id, chat_type, is_engaged) {
        const { TRACK_A_SYSTEM_PROMPT } = require('../../config/RouterPolicy');
        
        const adminName = process.env.MASTER_ADMIN_NAME || 'the Admin';
        
        let observer_state;
        if (is_admin) {
            observer_state = `ACTIVE (You are talking directly to ${adminName}, your owner)`;
        } else if (chat_type === 'group') {
            if (is_engaged) {
                observer_state = `ENGAGED OBSERVER (Group chat — you were explicitly mentioned or asked a question. Reply naturally to assist.)`;
            } else {
                observer_state = `PASSIVE OBSERVER (Group chat. You are secretly processing this message for intel. You MUST output exactly: [SILENT]. Do NOT generate a chat reply. Use tools like save_note if you find something useful, then output [SILENT].)`;
            }
        } else {
            observer_state = `ACTIVE PROXY (Personal chat — you are representing ${adminName}. Reply naturally on his behalf.)`;
        }
        
        // Load Dashboard Guidelines (3-Level Cascade: Level 0 → 1 → 2)
        let dashboard_guidelines = "";
        try {
            const guidelines = db.prepare(
                `SELECT level, target_name, guidelines_text FROM dashboard_guidelines 
                 WHERE level = 0 OR (level = 1) OR (level = 2 AND target_id = ?)
                 ORDER BY level ASC`
            ).all(chat_id || '');
            
            if (guidelines.length > 0) {
                dashboard_guidelines = "\n[DASHBOARD GUIDELINES — PRIORITY CASCADE]\n" +
                    "Rules are listed lowest-to-highest priority. If a HIGHER level rule conflicts with a LOWER one, the HIGHER level rule ALWAYS wins.\n" +
                    guidelines.map(g => {
                        const prefix = g.level === 0 
                            ? '[PRIORITY 1 — GLOBAL GUARDRAIL]' 
                            : g.level === 1 
                                ? '[PRIORITY 2 — DOMAIN RULE]' 
                                : `[PRIORITY 3 — ENTITY OVERRIDE: ${g.target_name}] (THIS TAKES HIGHEST PRIORITY)`;
                        return `${prefix} ${g.guidelines_text}`;
                    }).join('\n') + "\n";
            }
        } catch (e) { /* No guidelines configured yet */ }

        let historyStr = "";
        messagesArray.forEach((msg, index) => {
            const time = new Date(msg.timestamp).toLocaleTimeString([], {hour: '2-digit', minute:'2-digit'});
            const senderTag = msg.fromMe ? "Ritanshu [You]" : `${msg.sender_id}`;
            historyStr += `[Msg ${index + 1}] (${time}) ${senderTag}: ${msg.text}\n`;
        });

        const targetMessageTemplate = messagesArray.length > 0 ? historyStr.trim().split('\n').pop() : "";

        let prompt = TRACK_A_SYSTEM_PROMPT
            .replace('{OBSERVER_OR_ACTIVE}', observer_state)
            .replace('{DASHBOARD_GUIDELINES}', dashboard_guidelines)
            .replace('{HISTORY_REPLACE}', historyStr)
            .replace('{TARGET_REPLACE}', targetMessageTemplate);

        return prompt;
    }
}

module.exports = ContextBuilder;
