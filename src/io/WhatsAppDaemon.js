const { Client, LocalAuth } = require('whatsapp-web.js');
const MediaPipeline = require('./MediaPipeline');
const ReminderDaemon = require('./ReminderDaemon');
const DashboardServer = require('../dashboard/DashboardServer');
const TumblingWindow = require('../ingestion/TumblingWindow');
const TrackA = require('../execution/TrackA_ReAct');
const TrackB = require('../execution/TrackB_Planner');
const { MIN_READ_DELAY_MS, TYPING_SPEED_MS_PER_CHAR, MAX_TYPING_DURATION_MS } = require('../../config/HardwareConfig');
const fs = require('fs');
const path = require('path');

class WhatsAppDaemon {
    constructor() {
        this.client = new Client({
            authStrategy: new LocalAuth({ dataPath: path.join(__dirname, '../../data/whatsapp_auth') }),
            puppeteer: {
                headless: false, // Set to false to debug sync issues
                args: [
                    '--no-sandbox', 
                    '--disable-setuid-sandbox', 
                    '--disable-dev-shm-usage',
                    '--disable-blink-features=AutomationControlled'
                ]
            }
        });

        // The ingestion batcher callback
        this.tw = new TumblingWindow(async (chat_id, messagesArray, routingDecision) => {
            const { requires_reasoning, is_directed_at_bot } = routingDecision;
            console.log(`[WhatsAppDaemon] Window flushed for ${chat_id}. Reasoning required: ${requires_reasoning} | Directed at Bot: ${is_directed_at_bot}`);
            
            // Reapply deterministic engagement logic
            const latestMsg = messagesArray[messagesArray.length - 1];
            if (latestMsg.chat_type === 'group' && !latestMsg.group_engaged) {
                latestMsg.group_engaged = is_directed_at_bot;
                if (latestMsg.group_engaged) console.log(`[WhatsAppDaemon] 🎯 Local LLM forced Engagement in ${chat_id.substring(0,8)}...`);
            }
            
            // Prepare dispatch callbacks for the Execution Engine
            const systemCallbacks = {
                sendReply: async (text) => await this.stealthReply(chat_id, text),
                onTerminate: async (err) => {
                    const isGroup = chat_id.includes('@g.us');
                    // Silent abort for groups to prevent spam on errors
                    if (!isGroup) await this.client.sendMessage(chat_id, `I ran into a technical snag while trying to process that. I've logged the error for ${process.env.MASTER_ADMIN_NAME || 'the Admin'} to look at later.`);
                }
            };

            if (requires_reasoning) {
                await TrackB.execute(chat_id, messagesArray, systemCallbacks);
            } else {
                await TrackA.execute(chat_id, messagesArray, systemCallbacks);
            }
        });

        this.initListeners();
    }

    initListeners() {
        const qrcode = require('qrcode-terminal');
        this.client.on('qr', (qr) => {
            console.log('\n[WhatsAppDaemon] CRITICAL EVENT: QR Scanner Requested:');
            qrcode.generate(qr, {small: true});
            console.log('Please scan the QR code to log in.\n');
            DashboardServer.emitQR(qr);
            DashboardServer.emitStatus('whatsapp', 'auth_required');
        });

        this.client.on('ready', () => {
            console.log('[WhatsAppDaemon] Client Object Ready & Authenticated!');
            DashboardServer.emitStatus('whatsapp', 'connected');
            ReminderDaemon.start(this.client);
        });

        this.client.on('message', async msg => {
            // Ignore status
            if (msg.isStatus) return;

            // Route to media pipeline
            let processedMsg = await MediaPipeline.intercept(msg);

            // Construct standardized payload
            const payload = {
                chat_id: msg.from,
                sender_id: msg.author || msg.from, // author is present in groups
                chat_type: msg.from.includes('@g.us') ? 'group' : 'personal',
                text: processedMsg.body || "[Media Attachment]",
                media_path: processedMsg.media_path,
                timestamp: msg.timestamp * 1000,
                fromMe: msg.fromMe
            };

            // ═══ GROUP OBSERVER DOCTRINE (ChatWithGemini.txt Lines 1789-1800) ═══
            // ALL messages go through TumblingWindow → EdgeRouter → LLM.
            // The LLM processes everything (can use tools, save notes, etc.)
            // But REPLY is only sent if directly engaged.
            if (payload.chat_type === 'group') {
                // Ignore own messages in groups
                if (msg.fromMe) return;

                const { MASTER_ADMIN_NUMBER } = process.env;
                const textLower = (payload.text || '').toLowerCase();
                const mentionedIds = msg.mentionedIds || [];
                const botNumber = this.client.info?.wid?._serialized || '';

                // Check engagement triggers
                const isMentioned = mentionedIds.some(id => 
                    id === botNumber || 
                    id.includes(MASTER_ADMIN_NUMBER?.replace('+', ''))
                );
                let isReplyToBot = false;
                if (msg.hasQuotedMsg) {
                    try { isReplyToBot = (await msg.getQuotedMessage()).fromMe; } catch(e) {}
                }

                // Tag the payload with mechanical engagement mode
                // If false, the LLM will use semantic understanding to decide whether to reply or remain [SILENT].
                payload.group_engaged = isMentioned || isReplyToBot;

                if (payload.group_engaged) {
                    console.log(`[GroupObserver] 🎯 ENGAGED in ${payload.chat_id.substring(0,12)}... | Trigger: ${isMentioned ? '@mention' : 'reply-to-bot'}`);
                    DashboardServer.emitNotification('INFO', `Group engagement: ${isMentioned ? '@mentioned' : 'reply to bot'}`, { chat_id: payload.chat_id });
                } else {
                    console.log(`[GroupObserver] 👁️  Observing in ${payload.chat_id.substring(0,12)}... | "${(payload.text || '').substring(0, 60)}"`);
                }
            }

            // ═══ ALL messages go to TumblingWindow (groups AND personal) ═══
            this.tw.addMessage(payload);
            if (payload.chat_type === 'personal') {
                DashboardServer.emitNotification('INFO', `DM from ${payload.sender_id.substring(0,10)}...`, { chat_id: payload.chat_id });
            }
        });

        this.client.on('disconnected', (reason) => {
            console.log('\n[WhatsAppDaemon] CRITICAL: Session Disconnected.', reason);
            // Session Monitor Recovery - Wipe auth
            const authPath = path.join(__dirname, '../../data/whatsapp_auth');
            if (fs.existsSync(authPath)) {
                fs.rmSync(authPath, { recursive: true, force: true });
            }
            console.log('[WhatsAppDaemon] Auth wiped. Terminating process to restart device linking.\n');
            DashboardServer.emitStatus('whatsapp', 'disconnected');
            DashboardServer.emitNotification('CRITICAL', 'WhatsApp session disconnected. Process terminating for re-auth.');
            process.exit(1);
        });
    }

    async stealthReply(chatId, textReply) {
        if (!textReply) return;

        try {
            const chat = await this.client.getChatById(chatId);
            await chat.sendSeen();
            console.log(`[StealthReply] 👁️  Marked as Seen`);

            // 1. Artificial human delay for reading
            await new Promise(r => setTimeout(r, MIN_READ_DELAY_MS + Math.random() * 500));
            
            // 2. Trigger typing indicator
            await chat.sendStateTyping();

            // 3. Simulated typing speed constraint limit
            const typingDuration = Math.min(textReply.length * TYPING_SPEED_MS_PER_CHAR, MAX_TYPING_DURATION_MS);
            console.log(`[StealthReply] ⌨️  Typing for ${typingDuration}ms (${textReply.length} chars)`);
            await new Promise(r => setTimeout(r, typingDuration));

            await chat.sendMessage(textReply);
            await chat.clearState();
            console.log(`[StealthReply] ✅ Message dispatched to ${chatId.substring(0,12)}...`);
        } catch (e) {
            console.error("[WhatsAppDaemon] Failed to dispatch stealth reply", e.message);
        }
    }

    start() {
        this.client.initialize();
    }
}

module.exports = new WhatsAppDaemon();
