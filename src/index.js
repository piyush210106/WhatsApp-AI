require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });
const db = require('./kernel/Database');
const TrackB = require('./execution/TrackB_Planner');
const DashboardServer = require('./dashboard/DashboardServer');

console.log("[Bootloader] Initializing WhatsApp AI Kernel...");

// 0. Start Dashboard Server FIRST (so it captures all boot logs)
DashboardServer.start(3000);

// 1. Crash Recovery Sweep (Spec 05)
function runCrashRecoverySweep() {
    console.log("[Bootloader] Running Crash Recovery Sweep...");
    try {
        const jobs = db.prepare(`SELECT * FROM active_jobs WHERE status = 'in_progress'`).all();
        if (jobs.length > 0) {
            console.log(`[Bootloader] Found ${jobs.length} interrupted Track B DAG jobs. Resuming in background...`);
            
            // Queue jobs for continuation. 
            // In a production environment with immediate sending, wait until Client is 'ready' before dispatching messages.
            jobs.forEach(job => {
                const mockCallbacks = {
                    sendReply: (t) => console.log(`[Recovery] Send: ${t}`),
                    onTerminate: (e) => console.error(`[Recovery] Terminate:`, e)
                };
                TrackB.resumeJob(job.id, mockCallbacks);
            });
        } else {
            console.log("[Bootloader] No active jobs. Clean state.");
        }
    } catch(e) {
        console.error("[Bootloader] Sweep failed:", e.message);
    }
}

runCrashRecoverySweep();

// 2. Boot up Daemon (Spec 07)
const WhatsAppDaemon = require('./io/WhatsAppDaemon');
WhatsAppDaemon.start();

console.log("[Bootloader] Central Engine executing.");
