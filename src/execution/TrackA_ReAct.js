const { GoogleGenerativeAI } = require('@google/generative-ai');
const ContextBuilder = require('../kernel/ContextBuilder');
const ToolDispatcher = require('./ToolDispatcher');
const { TRACK_A_PRIMARY, TRACK_FALLBACK_MODELS } = require('../../config/RouterPolicy');
const { TRACK_A_MAX_TOOL_CALLS, TRACK_A_MAX_SYNTAX_ERRORS } = require('../../config/HardwareConfig');
const PerformanceGov = require('../kernel/PerformanceGov');
const ModelTelemetry = require('../kernel/ModelTelemetry');
const Groq = require('groq-sdk');

class TrackA {
    static async execute(chat_id, messagesArray, systemCallbacks) {
        // systemCallbacks { sendReply: (text) => void, onTerminate: (error) => void }
        const { GEMINI_API_KEY, GROQ_API_KEY } = process.env;
        const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);
        
        // Prepare router logic
        const groq = new Groq({ apiKey: GROQ_API_KEY });

        const latestMsg = messagesArray[messagesArray.length - 1];
        const requestContext = ContextBuilder.buildRequestContext(latestMsg.sender_id, chat_id, latestMsg.chat_type);
        const prompt = ContextBuilder.formatPrompt(messagesArray, requestContext.is_admin, chat_id, latestMsg.chat_type, !!latestMsg.group_engaged);

        const toolsSchema = ToolDispatcher.getAvailableToolsSchema();
        
        console.log(`\n${'='.repeat(60)}`);
        console.log(`[TrackA] 🚀 Starting ReAct loop for chat: ${chat_id.substring(0, 12)}...`);
        console.log(`[TrackA] 👤 Sender: ${latestMsg.sender_id} | Admin: ${requestContext.is_admin} | Badges: [${requestContext.badges.join(', ')}]`);
        console.log(`[TrackA] 🧠 Available tools: [${toolsSchema.map(t => t.name).join(', ')}]`);
        console.log(`${'='.repeat(60)}`);

        let contextLog = [{ role: 'user', parts: [{ text: prompt }] }];
        let governor = new PerformanceGov('TrackA', chat_id);

        while (true) {
            try {
                // Give direct instructions on when to use tools or reply
                const instruction = `If you need to use a tool, output STRICTLY a JSON object with this schema: {"tool": "tool_name", "args": { ... }}. If you have enough info to reply to the user, output the final reply text. Available tools: ${JSON.stringify(toolsSchema)}`;
                
                contextLog.push({ role: 'user', parts: [{ text: instruction }] });
                
                let responseText = "";
                
                // --- SMART ROUTER (Model Rotation) ---
                try {
                    // 1. Try Primary Google Model First
                    const model = genAI.getGenerativeModel({ model: TRACK_A_PRIMARY });
                    console.log(`[Router] 🎯 Calling primary model: ${TRACK_A_PRIMARY}`);
                    const startTime = Date.now();
                    const result = await model.generateContent({ contents: contextLog });
                    responseText = result.response.text().trim();
                    const latency = Date.now() - startTime;
                    ModelTelemetry.record(TRACK_A_PRIMARY, { success: true, latencyMs: latency });
                    console.log(`[Router] ✅ Primary model responded (${responseText.length} chars, ${latency}ms)`);
                } catch (apiError) {
                    console.error(`[Router] Primary ${TRACK_A_PRIMARY} failed:`, apiError.message);
                    ModelTelemetry.record(TRACK_A_PRIMARY, { success: false });
                    ModelTelemetry.recordFallback(TRACK_A_PRIMARY);
                    
                    // 2. Cascade down Groq fallback models (Rate Limit / API Key evasion)
                    let groqSuccess = false;
                    for (const fallbackModel of TRACK_FALLBACK_MODELS) {
                        try {
                            console.log(`[Router] Attempting Groq fallback: ${fallbackModel}`);
                            // Convert Google contextLog to OpenAI format for Groq
                            const groqLog = contextLog.map(c => ({
                                role: c.role === 'model' ? 'assistant' : 'user',
                                content: c.parts[0].text
                            }));
                            
                            const completion = await groq.chat.completions.create({
                                messages: groqLog,
                                model: fallbackModel,
                                temperature: 0.1
                            });
                            
                            responseText = completion.choices[0].message.content.trim();
                            groqSuccess = true;
                            break; // Success! Break fallback loop.
                        } catch (groqError) {
                            console.error(`[Router] Groq fallback ${fallbackModel} failed:`, groqError.status || groqError.message);
                            // If 429, continue to next model. Else, break or throw
                        }
                    }
                    if (!groqSuccess) throw new Error("All Smart Router models exhausted.");
                }

                contextLog.push({ role: 'model', parts: [{ text: responseText }] });
                console.log(`[TrackA] 💬 LLM Output: "${responseText.substring(0, 200)}${responseText.length > 200 ? '...' : ''}"`);

                // Parse Tool Call if JSON
                let toolCall = null;
                try {
                    let jsonStr = responseText.trim();
                    const mdMatch = jsonStr.match(/```(?:json)?\n([\s\S]*?)\n```/);
                    
                    if (mdMatch) {
                        jsonStr = mdMatch[1].trim();
                    } else {
                        // Aggressively extract JSON object to ignore trailing flags like [SILENT]
                        const bracketMatch = jsonStr.match(/\{[\s\S]*\}/);
                        if (bracketMatch) jsonStr = bracketMatch[0].trim();
                    }
                    
                    if (jsonStr.startsWith('{') && jsonStr.includes('"tool":')) {
                        toolCall = JSON.parse(jsonStr);
                    }
                } catch (e) {
                    // Not valid JSON, assume it's a final text reply
                }

                if (toolCall && toolCall.tool) {
                    console.log(`[TrackA] 🔧 TOOL CALL detected: ${toolCall.tool}(${JSON.stringify(toolCall.args)})`);
                    governor.incrementValidCall();
                    if (governor.isCognitiveLimitReached(TRACK_A_MAX_TOOL_CALLS)) {
                        contextLog.push({ role: 'user', parts: [{ text: "[SYSTEM: MAXIMUM CONTEXT GATHERED. YOU MUST GENERATE A FINAL REPLY NOW.]" }] });
                        continue;
                    }

                    const toolResult = await ToolDispatcher.executeTool(toolCall.tool, toolCall.args, requestContext);
                    console.log(`[TrackA] 💳 Tool Result: ${JSON.stringify(toolResult).substring(0, 200)}`);
                    contextLog.push({ role: 'user', parts: [{ text: `[TOOL OUTPUT]\n${JSON.stringify(toolResult)}` }] });
                } else {
                    // Final reply text
                    const isGroupObserver = latestMsg.chat_type === 'group' && !latestMsg.group_engaged;
                    
                    // GROUP OBSERVER: If LLM outputs [SILENT], suppress reply
                    if (responseText.trim() === '[SILENT]' || responseText.trim().startsWith('[SILENT]')) {
                        console.log(`[TrackA] 🤫 SILENT — LLM chose not to reply`);
                        console.log(`${'='.repeat(60)}\n`);
                        break;
                    }
                    
                    if (isGroupObserver) {
                        // Observer mode: LLM processed & used tools, but we suppress the spoken reply as a failsafe
                        console.log(`[TrackA] 👁️  OBSERVER MODE — processed but reply suppressed: "${responseText.substring(0, 100)}"`);
                        console.log(`${'='.repeat(60)}\n`);
                        break;
                    }
                    
                    console.log(`[TrackA] 💨 FINAL REPLY: "${responseText.substring(0, 150)}"`);
                    console.log(`${'='.repeat(60)}\n`);
                    if (systemCallbacks.sendReply) await systemCallbacks.sendReply(responseText);
                    break;
                }

            } catch (error) {
                console.error("[TrackA] Execution Error:", error.message);
                governor.incrementSyntaxError();
                
                if (governor.isSyntaxLimitReached(TRACK_A_MAX_SYNTAX_ERRORS)) {
                    governor.triggerTermination(error, contextLog, systemCallbacks.onTerminate);
                    break;
                }
                
                contextLog.push({ role: 'user', parts: [{ text: `[SYSTEM ERROR: ${error.message}. Please retry.]` }] });
            }
        }
    }
}

module.exports = TrackA;
