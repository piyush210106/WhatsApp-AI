const { MAX_PAYLOAD_SIZE } = require('../../config/HardwareConfig');

/**
 * ContextExtractor - Internal Engine Module (NOT a plugin)
 * Sits between tool output and the LLM to prevent context overflow.
 * V1.0 Stub: Hard-slices or array-truncates oversized payloads.
 * V2.0 Future: Smart summarization / RAG extraction.
 */
class ContextExtractor {
    static extractContext(toolOutput) {
        if (!toolOutput) return toolOutput;

        try {
            let stringified = JSON.stringify(toolOutput);
            if (stringified.length <= MAX_PAYLOAD_SIZE) {
                return toolOutput;
            }

            console.log(`[ContextExtractor] ⚠️ Payload exceeds ${MAX_PAYLOAD_SIZE} chars (${stringified.length}). Truncating...`);

            if (Array.isArray(toolOutput)) {
                // Smart array truncation: keep removing items until it fits
                let truncatedArray = [...toolOutput];
                while (JSON.stringify(truncatedArray).length > MAX_PAYLOAD_SIZE && truncatedArray.length > 0) {
                    truncatedArray.pop();
                }
                truncatedArray.push({ system_warning: "DATA TRUNCATED DUE TO SIZE LIMITS" });
                return truncatedArray;
            } else if (typeof toolOutput === 'object') {
                return stringified.substring(0, MAX_PAYLOAD_SIZE) + "\n\n...[SYSTEM WARNING: DATA TRUNCATED DUE TO SIZE LIMITS]...";
            } else if (typeof toolOutput === 'string') {
                return toolOutput.substring(0, MAX_PAYLOAD_SIZE) + "\n\n...[SYSTEM WARNING: DATA TRUNCATED DUE TO SIZE LIMITS]...";
            }

            return toolOutput;
        } catch (e) {
            return toolOutput;
        }
    }
}

module.exports = ContextExtractor;
