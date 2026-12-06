"use client";

import { useState } from "react";

export default function ApiKeyPage() {
  const [step, setStep] = useState<"providers" | "config" | "success">("providers");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [keys, setKeys] = useState<Record<string, string>>({
    groq: "",
    ollama: "",
  });

  const placeholderPattern = /^(your_|sk-proj-your|fc-your|tvly-|m0-your|rzp_test_your)/i;

  const chatProviders = [
    { value: "groq", label: "Groq (Chat & LLM)", required: true, description: "Required for chat, summarization, and AI generation" },
    { value: "openai", label: "OpenAI (Chat & Embeddings)", required: false, description: "Alternative to Groq for chat and embeddings" },
    { value: "gemini", label: "Google Gemini (Chat & Embeddings)", required: false, description: "Alternative to Groq/Gemini for chat and embeddings" },
  ];

  const embeddingProviders = [
    { value: "ollama", label: "Ollama (Local Embeddings)", required: true, description: "Local Ollama instance for embeddings (no cloud API key needed)" },
    { value: "gemini", label: "Google Gemini (Cloud Embeddings)", required: false, description: "Alternative to Ollama for embeddings" },
    { value: "openai", label: "OpenAI (Embeddings)", required: false, description: "Alternative to Ollama for embeddings" },
  ];

  const validateKey = async (provider: string, key: string) => {
    setErrors({});

    if (placeholderPattern.test(key)) {
      setErrors({
        ...errors,
        [provider]: `Please enter a valid ${provider} API key (not a placeholder)`,
      });
      return false;
    }

    try {
      const response = await fetch(`/api/api-key`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ provider, key }),
      });

      if (!response.ok) {
        const errorData = await response.json();
        setErrors({
          ...errors,
          [provider]: errorData.message || `Invalid ${provider} API key`,
        });
        return false;
      }

      const data = await response.json();
      if (data.valid) {
        setKeys(prev => ({ ...prev, [provider]: key }));
        return true;
      } else {
        setErrors({
          ...errors,
          [provider]: data.message || `Invalid ${provider} API key`,
        });
        return false;
      }
    } catch {
      setErrors({
        ...errors,
        [provider]: "Could not validate API key. Please try again.",
      });
      return false;
    }
  };

  const handleSave = async () => {
    const groqValid = await validateKey("groq", keys.groq);
    if (groqValid) {
      setStep("config");
    }
  };

  if (step === "providers") {
    return (
      <div className="min-h-screen bg-background p-6 sm:p-8">
        <div className="max-w-3xl mx-auto">
          <h1 className="text-3xl font-bold text-foreground mb-6">
            Configure AI Features
          </h1>

          <p className="text-text-muted-foreground mb-8">
            To use AI features, you&apos;ll need to configure API keys for the required providers.
          </p>

          <div className="space-y-6">
            {/* Chat Provider Section */}
            <div className="rounded-xl border-border bg-card p-6">
              <h2 className="text-xl font-semibold text-foreground mb-4">
                Chat Provider
              </h2>

              <p className="text-text-muted-foreground mb-4">
                {chatProviders[0].description}
              </p>

              <div className="space-y-3">
                <label className="block text-sm font-medium text-foreground-secondary">
                  {chatProviders[0].label}
                </label>
                <input
                  type="password"
                  value={keys.groq}
                  onChange={(e) => setKeys(prev => ({ ...prev, groq: e.target.value }))}
                  placeholder="sk-..."
                  className="w-full rounded-xl border-border px-4 py-3 bg-surface focus:border-primary/50 focus:outline-none transition-colors"
                  aria-label="Groq API key"
                />
                {errors.groq && (
                  <p className="text-xs text-error mt-1">{errors.groq}</p>
                )}
              </div>
            </div>

            {/* Embedding Provider Section */}
            <div className="rounded-xl border-border bg-card p-6">
              <h2 className="text-xl font-semibold text-foreground mb-4">
                Embedding Provider
              </h2>

              <p className="text-text-muted-foreground mb-4">
                {embeddingProviders[0].description}
              </p>

              <div className="space-y-3">
                <label className="block text-sm font-medium text-foreground-secondary">
                  {embeddingProviders[0].label}
                </label>
                <input
                  type="password"
                  value={keys.ollama}
                  onChange={(e) => setKeys(prev => ({ ...prev, ollama: e.target.value }))}
                  placeholder="http://localhost:11434"
                  className="w-full rounded-xl border-border px-4 py-3 bg-surface focus:border-primary/50 focus:outline-none transition-colors"
                  aria-label="Ollama base URL"
                />
                {errors.ollama && (
                  <p className="text-xs text-error mt-1">{errors.ollama}</p>
                )}
              </div>
            </div>
          </div>

          <div className="mt-8">
            <button
              onClick={() => setStep("success")}
              className="kairos-button kairos-button-primary w-full"
            >
              Skip for now
            </button>
            <button
              onClick={handleSave}
              disabled={
                !keys.groq || placeholderPattern.test(keys.groq)
              }
              className="kairos-button kairos-button-primary w-full my-3"
            >
              Save and Continue
            </button>
          </div>
        </div>
      </div>
    );
  }

  return <div>Api Key Config</div>;
}