const fs = require('fs');
const path = require('path');

class MediaPipeline {
    /**
     * Intercepts and downloads media from a WhatsApp message, replacing the buffer with a local path
     * @param {Object} msg - The incoming raw WhatsApp message object
     * @returns {Object} msg - The mutated message object
     */
    static async intercept(msg) {
        if (!msg.hasMedia) return msg;

        try {
            const media = await msg.downloadMedia();
            if (!media) return msg;

            // Determine directory based on chat type
            const chat = await msg.getChat();
            const isGroup = chat.isGroup;
            const subDir = isGroup ? 'groups' : 'personal';

            // Determine extension from mimetype
            const ext = media.mimetype ? media.mimetype.split('/')[1].split(';')[0] : 'bin';
            const filename = `${Date.now()}_${msg.from.replace('@c.us', '').replace('@g.us', '')}.${ext}`;

            const savePath = path.join(__dirname, `../../data/media/${subDir}`, filename);

            // Decode base64 and save to disk to prevent RAM bloat
            fs.writeFileSync(savePath, Buffer.from(media.data, 'base64'));

            // Replace the payload for the LLM
            msg.media_path = savePath;
            msg.media_type = media.mimetype;

            console.log(`[MediaPipeline] Saved media to ${savePath}`);
            return msg;
            
        } catch (error) {
            console.error("[MediaPipeline] Failed to download media:", error.message);
            return msg;
        }
    }
}

module.exports = MediaPipeline;
