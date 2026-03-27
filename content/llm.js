"use strict";

var PaperChatLLM = {
  async chat(question, paperText, provider, model) {
    provider = provider || Zotero.Prefs.get("paper-chat.provider") || "claude";

    const system = [
      "You are a helpful research assistant. The user is reading an academic paper.",
      "Answer questions accurately and concisely using the paper content provided.",
      "If the answer is not clearly in the paper, say so.",
    ].join(" ");

    // Truncate to ~60k chars to stay within context limits
    const context =
      paperText.length > 60000
        ? paperText.substring(0, 60000) + "\n\n[Paper truncated for length]"
        : paperText;

    const userMessage = `Paper content:\n\n${context}\n\n---\n\nQuestion: ${question}`;

    return provider === "openai"
      ? this._callOpenAI(system, userMessage, model)
      : this._callClaude(system, userMessage, model);
  },

  async _callClaude(system, userMessage, model) {
    const apiKey = Zotero.Prefs.get("paper-chat.claudeApiKey") || "";
    model = model || Zotero.Prefs.get("paper-chat.claudeModel") || "claude-sonnet-4-6";

    if (!apiKey) {
      throw new Error(
        "Claude API key not configured. Open Tools > Paper Chat Settings."
      );
    }

    const resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        system,
        messages: [{ role: "user", content: userMessage }],
      }),
    });

    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data.error?.message || `Claude error ${resp.status}`);
    }
    return data.content[0].text;
  },

  async _callOpenAI(system, userMessage, model) {
    const apiKey = Zotero.Prefs.get("paper-chat.openaiApiKey") || "";
    model = model || Zotero.Prefs.get("paper-chat.openaiModel") || "gpt-4o";

    if (!apiKey) {
      throw new Error(
        "OpenAI API key not configured. Open Tools > Paper Chat Settings."
      );
    }

    const resp = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
        messages: [
          { role: "system", content: system },
          { role: "user", content: userMessage },
        ],
      }),
    });

    const data = await resp.json();
    if (!resp.ok) {
      throw new Error(data.error?.message || `OpenAI error ${resp.status}`);
    }
    return data.choices[0].message.content;
  },
};
