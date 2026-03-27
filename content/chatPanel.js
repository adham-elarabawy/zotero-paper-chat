"use strict";

var PaperChat = {
  _rootURI: null,
  _notifierID: null,
  _injectedTabs: new Set(),

  // ─── Lifecycle ────────────────────────────────────────────────────────────

  init(rootURI) {
    this._rootURI = rootURI;
    this._setDefaultPrefs();

    // Expose on Zotero so prefs.xhtml can call back into us
    Zotero.__paperChat__ = this;

    // Register pref pane in Edit → Preferences
    Zotero.PreferencePanes.register({
      pluginID: "paper-chat@zotero-plugin",
      src: rootURI + "content/prefs.xhtml",
      label: "Paper Chat",
      defaultXUL: true,
    });

    // Watch tab events to inject panel into reader tabs
    const self = this;
    const observer = {
      notify(event, type, ids) {
        if (type === "tab" && (event === "select" || event === "add")) {
          for (const id of ids) self._onTabEvent(id);
        }
      },
    };
    this._notifierID = Zotero.Notifier.registerObserver(observer, ["tab"]);
    this._addMenuItem();

    const currentTabID = typeof Zotero_Tabs !== "undefined" ? Zotero_Tabs.selectedID : null;
    if (currentTabID) this._onTabEvent(currentTabID);
  },

  destroy() {
    if (this._notifierID) {
      Zotero.Notifier.unregisterObserver(this._notifierID);
      this._notifierID = null;
    }
    this._removeMenuItem();
    for (const tabID of this._injectedTabs) {
      const doc = Zotero.Reader.getByTabID(tabID)?._iframeWindow?.document;
      if (doc) {
        doc.getElementById("paper-chat-sidebar")?.remove();
        doc.getElementById("paper-chat-toggle-btn")?.remove();
        doc.getElementById("paper-chat-styles")?.remove();
      }
    }
    this._injectedTabs.clear();
    delete Zotero.__paperChat__;
  },

  // ─── Prefs ────────────────────────────────────────────────────────────────

  _setDefaultPrefs() {
    const defaults = {
      "paper-chat.provider": "claude",
      "paper-chat.claudeApiKey": "",
      "paper-chat.claudeModel": "claude-sonnet-4-6",
      "paper-chat.openaiApiKey": "",
      "paper-chat.openaiModel": "gpt-4o",
    };
    for (const [key, val] of Object.entries(defaults)) {
      try { if (Zotero.Prefs.get(key) === undefined) Zotero.Prefs.set(key, val); }
      catch (_) { Zotero.Prefs.set(key, val); }
    }
  },

  // ─── Reader injection ─────────────────────────────────────────────────────

  _onTabEvent(tabID) {
    if (this._injectedTabs.has(tabID)) return;
    const reader = Zotero.Reader.getByTabID(tabID);
    if (!reader) return;
    reader._initPromise.then(() => this._waitForIframe(reader, tabID));
  },

  _waitForIframe(reader, tabID, attempts = 0) {
    const doc = reader._iframeWindow?.document;
    if (!doc?.body) {
      if (attempts < 60)
        Zotero.getMainWindow().setTimeout(() => this._waitForIframe(reader, tabID, attempts + 1), 150);
      return;
    }
    this._inject(reader, tabID, doc);
  },

  _inject(reader, tabID, doc) {
    if (doc.getElementById("paper-chat-sidebar")) return;
    this._injectedTabs.add(tabID);

    const style = doc.createElement("style");
    style.id = "paper-chat-styles";
    style.textContent = CSS;
    doc.head.appendChild(style);

    const sidebar = doc.createElement("div");
    sidebar.id = "paper-chat-sidebar";
    sidebar.classList.add("pch-hidden");
    sidebar.innerHTML = SIDEBAR_HTML;
    doc.body.appendChild(sidebar);

    this._injectToggleButton(doc);
    this._bindEvents(reader, doc);
  },

  _injectToggleButton(doc) {
    const btn = doc.createElement("button");
    btn.id = "paper-chat-toggle-btn";
    btn.title = "Toggle Paper Chat";
    btn.textContent = "✦ Ask AI";
    btn.addEventListener("click", () => {
      doc.getElementById("paper-chat-sidebar")?.classList.toggle("pch-hidden");
    });

    const toolbar = doc.querySelector(".toolbar") || doc.querySelector('[class*="toolbar"]');
    if (toolbar) toolbar.appendChild(btn);
    else {
      btn.style.cssText = "position:fixed;top:10px;right:10px;z-index:9998;";
      doc.body.appendChild(btn);
    }
  },

  // ─── Events ───────────────────────────────────────────────────────────────

  _bindEvents(reader, doc) {
    // Close
    doc.getElementById("pch-close-btn").addEventListener("click", () => {
      doc.getElementById("paper-chat-sidebar").classList.add("pch-hidden");
    });

    // Clear
    doc.getElementById("pch-clear-btn").addEventListener("click", () => {
      doc.getElementById("pch-messages").innerHTML = "";
    });

    // Settings — open Zotero preferences
    doc.getElementById("pch-settings-btn").addEventListener("click", () => {
      const win = Zotero.getMainWindow();
      if (typeof win.openPreferences === "function") {
        win.openPreferences("paper-chat@zotero-plugin");
      } else if (typeof win.ZoteroPane?.openPreferences === "function") {
        win.ZoteroPane.openPreferences();
      } else {
        win.alert("Open Edit → Preferences → Paper Chat to configure API keys.");
      }
    });

    // Provider select → update model list
    const providerSel = doc.getElementById("pch-provider");
    providerSel.value = Zotero.Prefs.get("paper-chat.provider") || "claude";
    this._updateModelOptions(doc, providerSel.value);
    providerSel.addEventListener("change", (e) => {
      Zotero.Prefs.set("paper-chat.provider", e.target.value);
      this._updateModelOptions(doc, e.target.value);
    });

    // Model select → save to prefs
    doc.getElementById("pch-model").addEventListener("change", (e) => {
      const provider = doc.getElementById("pch-provider").value;
      Zotero.Prefs.set(`paper-chat.${provider}Model`, e.target.value);
    });

    // Send
    doc.getElementById("pch-send-btn").addEventListener("click", () => this._sendMessage(reader, doc));
    doc.getElementById("pch-input").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) this._sendMessage(reader, doc);
    });

    // Resize handle
    this._bindResizeHandle(doc);
  },

  _updateModelOptions(doc, provider) {
    const modelSel = doc.getElementById("pch-model");
    const models = provider === "claude"
      ? [
          { value: "claude-sonnet-4-6", label: "Sonnet 4.6" },
          { value: "claude-opus-4-6", label: "Opus 4.6" },
          { value: "claude-haiku-4-5-20251001", label: "Haiku 4.5" },
        ]
      : [
          { value: "gpt-4o", label: "GPT-4o" },
          { value: "gpt-4o-mini", label: "GPT-4o Mini" },
          { value: "o3-mini", label: "o3-mini" },
        ];

    modelSel.innerHTML = "";
    for (const { value, label } of models) {
      const opt = doc.createElement("option");
      opt.value = value;
      opt.textContent = label;
      modelSel.appendChild(opt);
    }
    const saved = Zotero.Prefs.get(`paper-chat.${provider}Model`) || models[0].value;
    modelSel.value = saved;
  },

  _bindResizeHandle(doc) {
    const handle = doc.getElementById("pch-resize-handle");
    const sidebar = doc.getElementById("paper-chat-sidebar");

    handle.addEventListener("mousedown", (startEvt) => {
      startEvt.preventDefault();
      const startX = startEvt.clientX;
      const startWidth = sidebar.offsetWidth;

      const onMove = (e) => {
        const newWidth = Math.max(280, Math.min(640, startWidth + (startX - e.clientX)));
        sidebar.style.width = newWidth + "px";
      };
      const onUp = () => {
        doc.removeEventListener("mousemove", onMove);
        doc.removeEventListener("mouseup", onUp);
      };
      doc.addEventListener("mousemove", onMove);
      doc.addEventListener("mouseup", onUp);
    });
  },

  // ─── Chat ─────────────────────────────────────────────────────────────────

  async _sendMessage(reader, doc) {
    const input = doc.getElementById("pch-input");
    const msgList = doc.getElementById("pch-messages");
    const question = input.value.trim();
    if (!question) return;

    input.value = "";
    input.disabled = true;
    doc.getElementById("pch-send-btn").disabled = true;

    this._appendMessage(doc, msgList, "user", question);
    const loadingEl = this._appendMessage(doc, msgList, "assistant loading", "Thinking…");

    try {
      const paperText = await this._getPaperText(reader);
      const provider = doc.getElementById("pch-provider").value;
      const model = doc.getElementById("pch-model").value;
      const answer = await _globalThis.PaperChatLLM.chat(question, paperText, provider, model);
      loadingEl.className = "pch-msg assistant";
      loadingEl.textContent = answer;
    } catch (err) {
      loadingEl.className = "pch-msg error";
      loadingEl.textContent = "Error: " + err.message;
      Zotero.logError(err);
    } finally {
      input.disabled = false;
      doc.getElementById("pch-send-btn").disabled = false;
      input.focus();
    }
    msgList.scrollTop = msgList.scrollHeight;
  },

  _appendMessage(doc, container, className, text) {
    const el = doc.createElement("div");
    el.className = "pch-msg " + className;
    el.textContent = text;
    container.appendChild(el);
    container.scrollTop = container.scrollHeight;
    return el;
  },

  // ─── PDF extraction ───────────────────────────────────────────────────────

  async _getPaperText(reader) {
    const attachment = reader._item;
    if (!attachment) throw new Error("No item associated with this reader.");

    try {
      const result = await Zotero.Fulltext.getIndexedContent(attachment.id);
      if (result?.content?.length > 100) return result.content;
    } catch (e) { Zotero.logError(e); }

    try {
      const result = await Zotero.PDFWorker.getTextContent(attachment.id, false, false);
      const text = typeof result === "string" ? result
        : result?.text || result?.pages?.map(p => p.text).join("\n") || "";
      if (text.length > 100) return text;
    } catch (e) { Zotero.logError(e); }

    throw new Error("Could not extract text. Try right-clicking the item → Index Item, then retry.");
  },

  // ─── Tools menu ───────────────────────────────────────────────────────────

  _addMenuItem() {
    const doc = Zotero.getMainWindow()?.document;
    const popup = doc?.getElementById("menu_ToolsPopup");
    if (!popup) return;
    const make = (tag) => doc.createXULElement ? doc.createXULElement(tag)
      : doc.createElementNS("http://www.mozilla.org/keymaster/gatekeeper/there.is.only.xul", tag);

    const sep = make("menuseparator");
    sep.id = "paper-chat-sep";
    popup.appendChild(sep);

    const item = make("menuitem");
    item.id = "paper-chat-menuitem";
    item.setAttribute("label", "Paper Chat");
    item.addEventListener("command", () => {
      const tabID = typeof Zotero_Tabs !== "undefined" ? Zotero_Tabs.selectedID : null;
      const sidebar = Zotero.Reader.getByTabID(tabID)?._iframeWindow?.document
        ?.getElementById("paper-chat-sidebar");
      sidebar?.classList.toggle("pch-hidden");
    });
    popup.appendChild(item);
  },

  _removeMenuItem() {
    const doc = Zotero.getMainWindow()?.document;
    doc?.getElementById("paper-chat-sep")?.remove();
    doc?.getElementById("paper-chat-menuitem")?.remove();
  },
};

// ─── HTML ─────────────────────────────────────────────────────────────────────

const SIDEBAR_HTML = `
  <div id="pch-resize-handle"></div>
  <div class="pch-header">
    <span class="pch-title">✦ Paper Chat</span>
    <div class="pch-header-actions">
      <button id="pch-clear-btn" title="Clear conversation">↺</button>
      <button id="pch-settings-btn" title="Settings">⚙</button>
      <button id="pch-close-btn" title="Close">✕</button>
    </div>
  </div>
  <div class="pch-messages" id="pch-messages"></div>
  <div class="pch-input-area">
    <textarea id="pch-input" placeholder="Ask about this paper… (Ctrl+Enter to send)" rows="3"></textarea>
    <div class="pch-controls-row">
      <select id="pch-provider" title="Provider">
        <option value="claude">Claude</option>
        <option value="openai">OpenAI</option>
      </select>
      <select id="pch-model" title="Model"></select>
      <button id="pch-send-btn">Send</button>
    </div>
  </div>
`;

// ─── CSS ──────────────────────────────────────────────────────────────────────

const CSS = `
.pch-hidden { display: none !important; }

#paper-chat-sidebar {
  position: fixed;
  top: 0;
  right: 0;
  width: 340px;
  height: 100vh;
  background: #f6f6f6;
  color: #1a1a1a;
  display: flex;
  flex-direction: column;
  z-index: 9999;
  box-shadow: -2px 0 8px rgba(0,0,0,0.12);
  border-left: 1px solid #d0d0d0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
  font-size: 13px;
  box-sizing: border-box;
}

/* Resize handle on left edge */
#pch-resize-handle {
  position: absolute;
  left: 0;
  top: 0;
  width: 5px;
  height: 100%;
  cursor: ew-resize;
  z-index: 1;
}
#pch-resize-handle:hover { background: rgba(91,155,213,0.25); }

/* Header */
.pch-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 8px 6px 14px;
  background: #ebebeb;
  border-bottom: 1px solid #d0d0d0;
  flex-shrink: 0;
}
.pch-title {
  font-weight: 600;
  font-size: 13px;
  color: #333;
}
.pch-header-actions {
  display: flex;
  align-items: center;
  gap: 1px;
}
.pch-header-actions button {
  background: none;
  border: none;
  color: #666;
  cursor: pointer;
  padding: 3px 6px;
  font-size: 13px;
  border-radius: 3px;
  line-height: 1;
}
.pch-header-actions button:hover { background: #d8d8d8; color: #111; }

/* Messages */
.pch-messages {
  flex: 1;
  overflow-y: auto;
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: #fff;
}
.pch-msg {
  padding: 8px 10px;
  border-radius: 6px;
  line-height: 1.5;
  white-space: pre-wrap;
  word-break: break-word;
  font-size: 13px;
}
.pch-msg.user {
  background: #dce9f8;
  border: 1px solid #b8d0ef;
  align-self: flex-end;
  max-width: 88%;
}
.pch-msg.assistant {
  background: #f0f0f0;
  border: 1px solid #ddd;
  align-self: flex-start;
  max-width: 95%;
}
.pch-msg.loading {
  color: #999;
  font-style: italic;
  border-style: dashed;
  background: transparent;
}
.pch-msg.error {
  background: #fde8e8;
  border: 1px solid #f5a0a0;
  color: #c0392b;
}

/* Input area */
.pch-input-area {
  padding: 8px;
  border-top: 1px solid #d0d0d0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  flex-shrink: 0;
  background: #f6f6f6;
}
.pch-input-area textarea {
  background: #fff;
  color: #1a1a1a;
  border: 1px solid #c8c8c8;
  border-radius: 4px;
  padding: 7px 9px;
  font-size: 13px;
  font-family: inherit;
  resize: vertical;
  min-height: 56px;
  width: 100%;
  box-sizing: border-box;
}
.pch-input-area textarea:focus {
  outline: none;
  border-color: #5b9bd5;
  box-shadow: 0 0 0 2px rgba(91,155,213,0.18);
}
.pch-input-area textarea:disabled { opacity: 0.5; }

/* Controls row: provider + model + send */
.pch-controls-row {
  display: flex;
  gap: 5px;
  align-items: center;
}
.pch-controls-row select {
  background: #fff;
  color: #333;
  border: 1px solid #c8c8c8;
  border-radius: 4px;
  padding: 5px 4px;
  font-size: 11px;
  font-family: inherit;
  cursor: pointer;
  min-width: 0;
  flex: 1;
}
.pch-controls-row select:focus { outline: none; border-color: #5b9bd5; }
.pch-controls-row button {
  background: #5b9bd5;
  color: #fff;
  border: none;
  border-radius: 4px;
  padding: 6px 14px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  font-family: inherit;
  flex-shrink: 0;
}
.pch-controls-row button:hover  { background: #4a8bc4; }
.pch-controls-row button:active { background: #3a7ab3; }
.pch-controls-row button:disabled { background: #aaa; cursor: not-allowed; }

/* Toolbar toggle button */
#paper-chat-toggle-btn {
  background: #5b9bd5;
  color: #fff;
  border: none;
  border-radius: 3px;
  padding: 3px 9px;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  margin-left: 6px;
}
#paper-chat-toggle-btn:hover { background: #4a8bc4; }
`;
