const SchemaRegistry = require('../../config/SchemaRegistry');

class SecurityDAC {
    /**
     * Determines if the user context has access to the specific security tag string
     * @param {string} secString - Comma separated tags (e.g., '@close_friends,+919999999999')
     * @param {Array<string>} userBadges - Array of badges the user holds
     */
    static hasAccess(secString, userBadges) {
        if (!secString) return false;
        const requiredBadges = secString.split(',').map(b => b.trim());
        return requiredBadges.some(badge => userBadges.includes(badge));
    }

    /**
     * Evaluates access for a specific field based on the 3-Tier cascade
     */
    static evaluateFieldAccess(columnName, rawRow, requestContext, tableName) {
        const shadowCol = `${columnName}_sec`;
        const userBadges = requestContext.badges;

        // STEP 1: Cell-Level Check (Highest Priority)
        if (rawRow[shadowCol] !== undefined && rawRow[shadowCol] !== null) {
            return this.hasAccess(rawRow[shadowCol], userBadges);
        }

        // STEP 2: Row-Level Check (Fallback 1)
        if (rawRow['row_sec'] !== undefined && rawRow['row_sec'] !== null) {
            return this.hasAccess(rawRow['row_sec'], userBadges);
        }

        // STEP 3: Column-Level Check (Database Default via Registry)
        const tableRegistry = SchemaRegistry[tableName];
        if (!tableRegistry) return false; // Failsafe deny if table unregistered

        const columnDefault = tableRegistry[columnName];
        if (!columnDefault) return false; // Failsafe deny

        if (columnDefault === "global") return true;
        if (columnDefault === "internal") return requestContext.is_admin;
        
        return this.hasAccess(columnDefault, userBadges);
    }

    /**
     * 4-Tier Security Filter with Global Alias Masking
     * 
     * Instead of just stripping denied fields (Structural Reduction),
     * this now supports Semantic Omission: if a field is denied but has
     * a corresponding `_alias` column with a value, that alias is shown
     * instead. This implements the ChatWithGemini.txt spec where:
     * 
     * - Tier 1 (Global):       real value shown
     * - Tier 2 (Broad):        real value if chat_type matches, else alias
     * - Tier 3 (Entity-Bound): real value if sender matches, else alias
     * - Tier 4 (Internal):     only admin sees real value, else alias
     * 
     * @param {Object} rawRow - The raw database row from SQLite
     * @param {Object} requestContext - The Skeleton Key object
     * @param {string} tableName - The name of the table
     * @returns {Object} The sanitized row with real values or aliases
     */
    static filter(rawRow, requestContext, tableName) {
        // Identify data columns (exclude _sec and _alias metadata)
        const dataCols = Object.keys(rawRow).filter(col => 
            !col.endsWith('_sec') && !col.endsWith('_alias')
        );
        
        const secureJSON = {};
        let fieldPassed = false;

        for (const col of dataCols) {
            if (this.evaluateFieldAccess(col, rawRow, requestContext, tableName)) {
                // ACCESS GRANTED — show real value
                secureJSON[col] = rawRow[col];
                fieldPassed = true;
            } else {
                // ACCESS DENIED — check for global_alias masking
                const aliasCol = `${col}_alias`;
                if (rawRow[aliasCol] !== undefined && rawRow[aliasCol] !== null) {
                    // Semantic Omission: show the masked/alias value
                    secureJSON[col] = rawRow[aliasCol];
                    fieldPassed = true;
                }
                // If no alias exists, the field is structurally reduced (omitted entirely)
            }
        }

        // If the entire row resulted in 0 readable fields, it's fully blocked
        if (!fieldPassed) {
            return {
                system_flag: "ACCESS_DENIED",
                reason: "This document is restricted."
            };
        }

        return secureJSON;
    }
}

module.exports = SecurityDAC;
