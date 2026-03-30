// /plugins/_PluginInterface.js
// Base template for Loadable Kernel Modules

module.exports = {
    // 1. The LLM Definition
    schema: {
        name: "example_tool",
        description: "Standard interface template. Do not load this directly.",
        parameters: {
            type: "object",
            properties: {
                arg1: { type: "string" }
            },
            required: ["arg1"]
        }
    },

    // 2. Execution Engine
    execute: async (args, requestContext, kernel) => {
        throw new Error("Not implemented");
    }
};
