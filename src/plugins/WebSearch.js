module.exports = {
    schema: {
        name: "web_search",
        description: "Search the web for real-time information like weather, news, sports scores, general knowledge, or anything the user asks about that you don't know.",
        parameters: {
            type: "object",
            properties: {
                query: { type: "string", description: "The search query (e.g. 'weather in Delhi', 'IPL score today', 'latest news India')" }
            },
            required: ["query"]
        }
    },

    execute: async (args, requestContext, kernel) => {
        if (!args.query) throw new Error("Missing required argument: query");

        try {
            // DuckDuckGo Lite Web Scraper (No API key needed, handles complex queries better than Instant API)
            const response = await fetch('https://lite.duckduckgo.com/lite/', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/x-www-form-urlencoded',
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                },
                body: new URLSearchParams({ q: args.query })
            });
            
            if (!response.ok) {
                throw new Error(`Search API returned ${response.status}`);
            }

            const html = await response.text();
            
            // Extract snippets using regex since we don't have cheerio
            const results = [];
            const snippetRegex = /<td class='result-snippet'>([\s\S]*?)<\/td>/g;
            let match;
            
            while ((match = snippetRegex.exec(html)) !== null && results.length < 5) {
                let text = match[1]
                    .replace(/<\/?[^>]+(>|$)/g, "") // Strip HTML tags
                    .replace(/\s+/g, " ")           // Normalize whitespace
                    .trim();
                
                if (text && text.length > 20) {
                    results.push(text);
                }
            }

            if (results.length === 0) {
                return { 
                    note: `No results found for "${args.query}".`,
                    suggestion: "Try simplifying the search query."
                };
            }

            return { snippets: results };

        } catch (error) {
            return { 
                error: `Web search failed: ${error.message}`,
                suggestion: "The search service might be temporarily unavailable. Please try again."
            };
        }
    }
};
