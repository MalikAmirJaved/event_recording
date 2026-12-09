let attachedTabId = null;

function debuggerTarget(tabId) {
  return { tabId };
}

async function detachDebugger(tabId = attachedTabId) {
  if (tabId == null) return;
  try {
    await chrome.debugger.detach(debuggerTarget(tabId));
  } catch {
    // Already detached or tab closed.
  }
  if (attachedTabId === tabId) attachedTabId = null;
}

async function ensureAttached(tabId) {
  if (tabId == null) throw new Error("No tab for click");
  if (attachedTabId === tabId) return;

  if (attachedTabId != null) {
    await detachDebugger(attachedTabId);
  }

  try {
    await chrome.debugger.attach(debuggerTarget(tabId), "1.3");
  } catch (err) {
    const message = String(err?.message || err);
    if (message.includes("Already attached")) {
      attachedTabId = tabId;
      return;
    }
    throw err;
  }
  attachedTabId = tabId;
}

async function cdpClick(tabId, x, y) {
  await ensureAttached(tabId);
  const target = debuggerTarget(tabId);
  const base = {
    x: Math.round(x),
    y: Math.round(y),
    button: "left",
    clickCount: 1,
    pointerType: "mouse",
  };

  await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
    ...base,
    type: "mousePressed",
    buttons: 1,
  });
  await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
    ...base,
    type: "mouseReleased",
    buttons: 0,
  });
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(
    ["intervalMs", "repeatCount", "cycle", "pointsByHost"],
    (data) => {
      const defaults = {};
      if (data.intervalMs == null) defaults.intervalMs = 1000;
      if (data.repeatCount == null) defaults.repeatCount = 0;
      if (data.cycle == null) defaults.cycle = true;
      if (data.pointsByHost == null) defaults.pointsByHost = {};
      if (Object.keys(defaults).length) {
        chrome.storage.local.set(defaults);
      }
    }
  );
});

chrome.debugger.onDetach.addListener((source) => {
  if (source.tabId === attachedTabId) {
    attachedTabId = null;
  }
});

chrome.tabs.onRemoved.addListener((tabId) => {
  if (tabId === attachedTabId) attachedTabId = null;
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message?.type) return false;

  if (message.type === "ER_CDP_CLICK") {
    const tabId = sender.tab?.id ?? message.tabId;
    cdpClick(tabId, message.x, message.y)
      .then(() => sendResponse({ ok: true }))
      .catch((err) =>
        sendResponse({ ok: false, error: String(err?.message || err) })
      );
    return true;
  }

  if (message.type === "ER_CDP_ATTACH") {
    const tabId = sender.tab?.id ?? message.tabId;
    ensureAttached(tabId)
      .then(() => sendResponse({ ok: true }))
      .catch((err) =>
        sendResponse({ ok: false, error: String(err?.message || err) })
      );
    return true;
  }

  if (message.type === "ER_CDP_DETACH") {
    const tabId = sender.tab?.id ?? message.tabId ?? attachedTabId;
    detachDebugger(tabId)
      .then(() => sendResponse({ ok: true }))
      .catch(() => sendResponse({ ok: true }));
    return true;
  }

  return false;
});
