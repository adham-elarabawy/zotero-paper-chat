"use strict";

var ctx;

async function startup({ id, version, resourceURI, rootURI }, reason) {
  await Zotero.initializationPromise;

  // Fallback for older Zotero builds that lack rootURI
  if (!rootURI) rootURI = resourceURI.spec;

  // Load scripts into an isolated context so globals don't leak
  ctx = { rootURI };
  ctx._globalThis = ctx;

  Services.scriptloader.loadSubScript(rootURI + "content/llm.js", ctx);
  Services.scriptloader.loadSubScript(rootURI + "content/chatPanel.js", ctx);

  ctx.PaperChat.init(rootURI);
}

function shutdown({ id, version, resourceURI, rootURI }, reason) {
  if (reason === APP_SHUTDOWN) return;

  ctx?.PaperChat?.destroy();
  ctx = undefined;
}

function install() {}
function uninstall() {}
