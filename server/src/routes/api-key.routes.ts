import { asyncHandler } from "../utils/async-handler.js";

export const apiKeyRoutes = {
    validate: asyncHandler(async (req, res) => {
        const { provider, key } = req.body as { provider: string; key: string };

        if (!provider || !key) {
            res.status(400).json({ valid: false, message: "Provider and key are required" });
            return;
        }

        // Check for placeholder patterns
        const placeholderPattern = /^(your_|sk-proj-your|fc-your|tvly-|m0-your|rzp_test_your)/i;
        if (placeholderPattern.test(key)) {
            res.status(400).json({ valid: false, message: "Please enter a valid API key (not a placeholder)" });
            return;
        }

        // Validate based on provider
        let valid = false;
        let message = "";

        switch (provider) {
            case "groq": {
                const groqKeyPattern = /^gsk-[a-zA-Z0-9]/;
                if (groqKeyPattern.test(key)) {
                    valid = true;
                    message = "Groq API key appears valid";
                } else {
                    message = "Invalid Groq API key format";
                }
                break;
            }
            case "openai": {
                const openaiKeyPattern = /^sk-[a-zA-Z0-9]/;
                if (openaiKeyPattern.test(key)) {
                    valid = true;
                    message = "OpenAI API key appears valid";
                } else {
                    message = "Invalid OpenAI API key format";
                }
                break;
            }
            case "gemini": {
                const geminiKeyPattern = /^AIza/;
                if (geminiKeyPattern.test(key)) {
                    valid = true;
                    message = "Google Gemini API key appears valid";
                } else {
                    message = "Invalid Google Gemini API key format";
                }
                break;
            }
            case "ollama": {
                const ollamaUrlPattern = /^https?:\/\//i;
                if (ollamaUrlPattern.test(key)) {
                    valid = true;
                    message = "Ollama URL appears valid";
                } else {
                    message = "Invalid Ollama URL";
                }
                break;
            }
            default:
                message = "Unknown provider";
        }

        res.json({ valid, message });
    }),
};