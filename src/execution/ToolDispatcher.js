const fs = require('fs');
const path = require('path');
const SecurityDAC = require('../kernel/SecurityDAC');
const ContextExtractor = require('../kernel/ContextExtractor');
const db = require('../kernel/Database');
const DashboardServer = require('../dashboard/DashboardServer');

class ToolDispatcher {
    static plugins = {};

    static loadPlugins() {
        const pluginsDir = path.join(__dirname, '../plugins');
        if (!fs.existsSync(pluginsDir)) fs.mkdirSync(pluginsDir, { recursive: true });
        
        const files = fs.readdirSync(pluginsDir).filter(f => f.endsWith('.js') && !f.startsWith('_'));
        
        for (const file of files) {
            const plugin = require(path.join(pluginsDir, file));
            if (plugin.schema && plugin.schema.name) {
                this.plugins[plugin.schema.name] = plugin;
                console.log(`[ToolDispatcher] Loaded Plugin: ${plugin.schema.name}`);
            }
        }
    }

    /**
     * Executes a tool request from the LLM.
     * Pipeline: Validate → Execute → SecurityDAC filter → ContextExtractor truncate → Return
     */
    static async executeTool(tool_name, args, requestContext) {
        try {
            const plugin = this.plugins[tool_name];
            if (!plugin) {
                return `[SYSTEM ERROR: Tool '${tool_name}' does not exist.]`;
            }

            // The 'kernel' API passed to plugins (plugins do raw DB ops, NOT security filtering)
            const kernelApi = {
                SecurityDAC,
                db
            };

            console.log(`[ToolDispatcher] ⚙️  Executing tool: ${tool_name} | Args: ${JSON.stringify(args)} | User: ${requestContext.sender_id}`);
            DashboardServer.emitNotification('INFO', `Tool called: ${tool_name}`, { args, sender: requestContext.sender_id });
            const rawResult = await plugin.execute(args, requestContext, kernelApi);
            
            // CENTRALIZED Security Interception (Spec 04, Line 4032-4034)
            // If the result is an array of DB rows, filter each through SecurityDAC
            let secureResult = rawResult;
            if (plugin.schema.db_table) {
                // Plugin declares which table it reads from → auto-filter
                if (Array.isArray(rawResult)) {
                    secureResult = rawResult
                        .map(row => SecurityDAC.filter(row, requestContext, plugin.schema.db_table))
                        .filter(row => !row.system_flag || row.system_flag !== 'ACCESS_DENIED');
                    
                    if (secureResult.length === 0) {
                        secureResult = { system_flag: "ACCESS_DENIED", reason: "No accessible records found." };
                    }
                } else if (typeof rawResult === 'object' && rawResult !== null && !rawResult.success) {
                    secureResult = SecurityDAC.filter(rawResult, requestContext, plugin.schema.db_table);
                }
            }
            
            // Context Truncation (Spec 05 - prevent context overflow)
            const truncatedResult = ContextExtractor.extractContext(secureResult);
            
            return truncatedResult;

        } catch (error) {
            console.error(`[ToolDispatcher] Plugin ${tool_name} failed:`, error.message);
            DashboardServer.emitNotification('WARNING', `Tool ${tool_name} failed: ${error.message}`);
            return `[SYSTEM ERROR: Tool execution failed. Reason: ${error.message}. Please retry with corrected arguments.]`;
        }
    }
    
    static getAvailableToolsSchema() {
        return Object.values(this.plugins).map(p => p.schema);
    }
}

// Auto-load on require
ToolDispatcher.loadPlugins();

module.exports = ToolDispatcher;
