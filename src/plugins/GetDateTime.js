module.exports = {
    schema: {
        name: "get_datetime",
        description: "Get the current date, time, day of the week, and timezone. Use this BEFORE any calendar or scheduling query, since you do not inherently know the current date.",
        parameters: {
            type: "object",
            properties: {},
            required: []
        }
    },

    execute: async (args, requestContext, kernel) => {
        const now = new Date();
        const options = { timeZone: 'Asia/Kolkata' };
        
        return {
            date: now.toLocaleDateString('en-IN', { ...options, year: 'numeric', month: 'long', day: 'numeric' }),
            time: now.toLocaleTimeString('en-IN', { ...options, hour: '2-digit', minute: '2-digit', hour12: true }),
            day_of_week: now.toLocaleDateString('en-IN', { ...options, weekday: 'long' }),
            iso: now.toISOString(),
            unix: Math.floor(now.getTime() / 1000),
            timezone: "Asia/Kolkata (IST)"
        };
    }
};
