const { Groq } = require('groq-sdk');
const ContextBuilder = require('../kernel/ContextBuilder');
const { TRACK_FALLBACK_MODELS, TRACK_B_PLANNER_PROMPT } = require('../../config/RouterPolicy');
const db = require('../kernel/Database');
const TrackA = require('./TrackA_ReAct'); 
const ToolDispatcher = require('./ToolDispatcher');

class TrackB {
    static async execute(chat_id, messagesArray, systemCallbacks) {
        const { GROQ_API_KEY } = process.env;
        const groq = new Groq({ apiKey: GROQ_API_KEY });
        
        const latestMsg = messagesArray[messagesArray.length - 1];
        const requestContext = ContextBuilder.buildRequestContext(latestMsg.sender_id, chat_id, latestMsg.chat_type);
        const userPrompt = ContextBuilder.formatPrompt(messagesArray, requestContext.is_admin);

        const toolsSchema = ToolDispatcher.getAvailableToolsSchema();
        
        const plannerInstruction = `${TRACK_B_PLANNER_PROMPT}
You must respond with a STRICT JSON Execution Graph (DAG).
Available Tools:
${JSON.stringify(toolsSchema, null, 2)}
Format:
{
  "plan": [
    {
      "step": 1,
      "task": "Extract text from schedule.",
      "requires_reasoning": false
    }
  ]
}

User Context:
${userPrompt}`;

        try {
            // Generate DAG with Smart Router Fallback
            let dagResult = null;

            // 1. Attempt Primary Model (Gemini)
            try {
                const { TRACK_A_PRIMARY } = require('../../config/RouterPolicy');
                const { GoogleGenerativeAI } = require('@google/generative-ai');
                const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
                
                // Using thinking mode or straight standard flash depending on global model config
                const model = genAI.getGenerativeModel({ model: TRACK_A_PRIMARY });
                
                console.log(`[TrackB Router] Attempting Primary Planner: ${TRACK_A_PRIMARY}`);
                const result = await model.generateContent({
                    contents: [{ role: 'user', parts: [{ text: plannerInstruction }] }],
                    generationConfig: {
                        responseMimeType: "application/json",
                        temperature: 0.2
                    }
                });
                
                dagResult = JSON.parse(result.response.text());
                if (!dagResult.plan || !Array.isArray(dagResult.plan)) {
                    dagResult = null;
                    throw new Error("Invalid DAG 'plan' array from Primary.");
                }
                console.log(`[TrackB Router] ✅ Primary model generated plan.`);
            } catch (primaryError) {
                console.warn(`[TrackB Router] Primary model failed (${primaryError.message}). Cascading to fallbacks...`);
            }

            // 2. Cascade to Groq Fallbacks if Primary fails
            if (!dagResult) {
                let chatCompletion;
                for (const fallbackModel of TRACK_FALLBACK_MODELS) {
                    try {
                        console.log(`[TrackB Router] Attempting Groq Planner: ${fallbackModel}`);
                        chatCompletion = await groq.chat.completions.create({
                            messages: [{ role: "system", content: plannerInstruction }],
                            model: fallbackModel,
                            temperature: 0.2,
                            response_format: { type: "json_object" }
                        });
                        break;
                    } catch (apiError) {
                        console.error(`[TrackB Router] ${fallbackModel} failed:`, apiError.status || apiError.message);
                    }
                }
                if (!chatCompletion) throw new Error("All Heavy Reasoner models exhausted in Track B.");

                dagResult = JSON.parse(chatCompletion.choices[0]?.message?.content || "{}");
                if (!dagResult.plan || !Array.isArray(dagResult.plan)) {
                    throw new Error("Planner failed to generate valid DAG 'plan' array.");
                }
            }

            // Create job in DB for crash recovery
            const jobId = Date.now().toString() + "_" + chat_id;
            db.prepare(`
                INSERT INTO active_jobs (id, chat_id, plan_json, current_step, status) 
                VALUES (?, ?, ?, ?, ?)
            `).run(jobId, chat_id, JSON.stringify(dagResult.plan), 0, 'in_progress');

            // Execute Linear Steps
            await this.resumeJob(jobId, systemCallbacks);

        } catch (error) {
            console.error("[TrackB Planner] Error:", error);
            if (systemCallbacks.onTerminate) systemCallbacks.onTerminate(error);
        }
    }

    static async resumeJob(jobId, systemCallbacks) {
        const jobRow = db.prepare(`SELECT * FROM active_jobs WHERE id = ?`).get(jobId);
        if (!jobRow || jobRow.status !== 'in_progress') return;

        const plan = JSON.parse(jobRow.plan_json);
        const chat_id = jobRow.chat_id;
        let current_step = jobRow.current_step;

        for (let i = current_step; i < plan.length; i++) {
            const step = plan[i];
            
            try {
                console.log(`[TrackB] Executing Step ${i + 1}/${plan.length}: ${step.task} (Thinking: ${step.requires_reasoning})`);
                
                // Wait for step completion
                if (step.requires_reasoning) {
                    // Send to Heavy Reasoner (Re-invoke TrackB fallback models as an isolated prompt)
                    const { TRACK_FALLBACK_MODELS } = require('../../config/RouterPolicy');
                    const { Groq } = require('groq-sdk');
                    const groq = new Groq({ apiKey: process.env.GROQ_API_KEY });
                    
                    let success = false;
                    for (const model of TRACK_FALLBACK_MODELS) {
                        try {
                            const res = await groq.chat.completions.create({
                                messages: [{ role: 'system', content: `Execute the following step using tool formatting: ${step.task}` }],
                                model: model
                            });
                            
                            const outputText = res.choices[0]?.message?.content || "";
                            console.log("[TrackB Heavy-Step Output]", outputText);
                            if (i === plan.length - 1 && systemCallbacks.sendReply) {
                                await systemCallbacks.sendReply(outputText);
                            }
                            
                            success = true; break;
                        } catch(e) {}
                    }
                } else {
                    // Send to standard fast Gemini TrackA
                    const TrackA = require('./TrackA_ReAct');
                    // Mock message to trigger the specific step
                    const mockedPayload = [{ sender_id: chat_id, text: `[SYSTEM DAG TASK]: ${step.task}` }];
                    
                    // Execute using fast React track
                    await TrackA.execute(chat_id, mockedPayload, {
                        sendReply: async (t) => {
                            console.log("[TrackB Fast-Step Output]", t);
                            if (i === plan.length - 1 && systemCallbacks.sendReply) {
                                await systemCallbacks.sendReply(t);
                            }
                        },
                        onTerminate: (e) => { throw e; }
                    });
                }

                // Update DB state
                db.prepare(`UPDATE active_jobs SET current_step = ? WHERE id = ?`).run(i + 1, jobId);
                
            } catch (stepError) {
                db.prepare(`UPDATE active_jobs SET status = 'failed' WHERE id = ?`).run(jobId);
                if (systemCallbacks.onTerminate) systemCallbacks.onTerminate(stepError);
                return;
            }
        }

        // Job complete
        db.prepare(`UPDATE active_jobs SET status = 'completed' WHERE id = ?`).run(jobId);
    }
}

module.exports = TrackB;
