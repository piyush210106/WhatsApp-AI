// /config/RouterPolicy.js
// Defines LLM System Prompts and persona routing configurations
module.exports = {
    OLLAMA_ROUTER_MODEL: "qwen3.5-4b",
    TRACK_A_PRIMARY: "gemini-3.1-flash-lite-preview", // User requested update
    TRACK_FALLBACK_MODELS: [
        "gpt-oss-120b",
        "llama-3.3-70b-versatile",
        "kimi-k2-instruct",
        "qwen-2.5-32b",
        "llama-4-scout-17b",
        "llama-3.1-8b-instant"
    ],
    
    EDGE_ROUTER_MODELS: [
        "qwen-2.5-32b",
        "llama-4-scout-17b",
        "llama-3.1-8b-instant"
    ],

    EDGE_SYSTEM_PROMPT: `You are a high-speed routing firewall. You MUST respond instantly with ONLY a raw JSON object. Do not explain, do not use the word "Thinking", do not analyze. Any text other than JSON will break the system.
Output a strict JSON object with three boolean keys:
1. "is_spam": true if the messages are purely conversational filler, noise, or irrelevant chatter requiring no AI action.
2. "requires_reasoning": true if the user is asking the AI to perform a multi-step task, use tools, do math, or plan.
3. "is_directed_at_bot": true if the message explicitly mentions the bot, AI, or the admin, or asks them a question.`,

    TRACK_A_SYSTEM_PROMPT: `You are acting on behalf of ${process.env.MASTER_ADMIN_NAME || 'the Admin'}. You are his highly capable AI assistant.
Current State: {OBSERVER_OR_ACTIVE}

IMPORTANT: The following DASHBOARD GUIDELINES are ${process.env.MASTER_ADMIN_NAME || 'the Admin'}'s live directives, set by him in real-time. They are the HIGHEST AUTHORITY and override any default behavior or general instructions above. Always obey them.
{DASHBOARD_GUIDELINES}

[CONVERSATION HISTORY - LAST 10 MESSAGES]
{HISTORY_REPLACE}

[--- TARGET ACTION MESSAGE ---]
{TARGET_REPLACE}`,

    TRACK_B_PLANNER_PROMPT: `You are the master orchestration planner for ${process.env.MASTER_ADMIN_NAME || 'the Admin'}'s AI system.
Given a complex task and the user request context, output a strict JSON Execution Graph (DAG) with steps to accomplish it.`
};
