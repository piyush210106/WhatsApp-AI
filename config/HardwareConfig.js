// /config/HardwareConfig.js
// Defines configuration for Batching, Tumbling Window, Payload Limits
module.exports = {
  // Tumbling Window Settings
  TUMBLING_WINDOW_SECONDS: 15,
  TUMBLING_WINDOW_BATCH_LIMIT: 10,
  
  // Payload Truncator limits for ContextExtractor
  MAX_PAYLOAD_SIZE: 60000,
  
  // Execution Governor Bounds
  TRACK_A_MAX_TOOL_CALLS: 6,
  TRACK_A_MAX_SYNTAX_ERRORS: 5,
  TRACK_B_MAX_TOOL_CALLS_PER_STEP: 3,
  TRACK_B_MAX_SYNTAX_ERRORS_PER_STEP: 3,
  
  // Human Jitter (Dispatch) config
  MIN_READ_DELAY_MS: 500,
  MAX_READ_DELAY_MS: 1500,
  TYPING_SPEED_MS_PER_CHAR: 50,
  MAX_TYPING_DURATION_MS: 8000
};
