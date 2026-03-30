const FILLER_WORDS = new Set(["ok", "k", "hmm", "lol", "yes", "👍", "cool", "nice"]);

class HeuristicGate {
    /**
     * Assigns a signal weight (0 or 1) to a message based on simple heuristics.
     * @param {string} text - The message text
     * @returns {number} 0 for noise, 1 for signal
     */
    static evaluate(text) {
        if (!text || typeof text !== 'string') return 0;
        
        const cleanText = text.trim().toLowerCase();
        
        // Rule 1: purely emojis (basic regex check) or empty
        if (cleanText.length === 0) return 0;
        
        // Rule 2: exact match filler words
        if (FILLER_WORDS.has(cleanText)) return 0;
        
        // Rule 3: < 3 words
        const wordCount = cleanText.split(/\s+/).length;
        if (wordCount < 3) return 0;

        // Otherwise, it's signal
        return 1;
    }
}

module.exports = HeuristicGate;
