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
  if (tabId == null) throw new Error("No tab for action");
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
  const px = Math.round(x);
  const py = Math.round(y);
  const base = {
    x: px,
    y: py,
    button: "left",
    clickCount: 1,
    pointerType: "mouse",
  };

  // Move first so hover/target state updates (important for WhatsApp buttons).
  await chrome.debugger.sendCommand(target, "Input.dispatchMouseEvent", {
    ...base,
    type: "mouseMoved",
    buttons: 0,
  });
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

async function cdpKey(tabId, key) {
  await ensureAttached(tabId);
  const target = debuggerTarget(tabId);
  const presets = {
    Enter: {
      key: "Enter",
      code: "Enter",
      text: "\r",
      windowsVirtualKeyCode: 13,
      nativeVirtualKeyCode: 13,
    },
    Tab: {
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
      nativeVirtualKeyCode: 9,
    },
    Escape: {
      key: "Escape",
      code: "Escape",
      windowsVirtualKeyCode: 27,
      nativeVirtualKeyCode: 27,
    },
  };
  const preset = presets[key] || {
    key,
    code: key,
    windowsVirtualKeyCode: 0,
    nativeVirtualKeyCode: 0,
  };

  await chrome.debugger.sendCommand(target, "Input.dispatchKeyEvent", {
    type: "keyDown",
    ...preset,
  });
  if (preset.text) {
    await chrome.debugger.sendCommand(target, "Input.dispatchKeyEvent", {
      type: "char",
      ...preset,
    });
  }
  await chrome.debugger.sendCommand(target, "Input.dispatchKeyEvent", {
    type: "keyUp",
    ...preset,
  });
}

async function cdpSelectAll(tabId) {
  await ensureAttached(tabId);
  const target = debuggerTarget(tabId);
  const mods = 2; // Ctrl
  for (const type of ["keyDown", "keyUp"]) {
    await chrome.debugger.sendCommand(target, "Input.dispatchKeyEvent", {
      type,
      modifiers: mods,
      key: "a",
      code: "KeyA",
      windowsVirtualKeyCode: 65,
      nativeVirtualKeyCode: 65,
    });
  }
}

async function cdpInsertText(tabId, text) {
  await ensureAttached(tabId);
  await chrome.debugger.sendCommand(debuggerTarget(tabId), "Input.insertText", {
    text: String(text ?? ""),
  });
}

async function cdpType(tabId, text, replace) {
  if (replace) {
    await cdpSelectAll(tabId);
  }
  await cdpInsertText(tabId, text);
}

chrome.runtime.onInstalled.addListener(() => {
  chrome.storage.local.get(
    ["intervalMs", "repeatCount", "stepsByHost", "pointsByHost"],
    (data) => {
      const defaults = {};
      if (data.intervalMs == null) defaults.intervalMs = 1000;
      if (data.repeatCount == null) defaults.repeatCount = 1;
      if (data.stepsByHost == null) defaults.stepsByHost = {};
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

  if (message.type === "ER_CDP_TYPE") {
    const tabId = sender.tab?.id ?? message.tabId;
    cdpType(tabId, message.text, !!message.replace)
      .then(() => sendResponse({ ok: true }))
      .catch((err) =>
        sendResponse({ ok: false, error: String(err?.message || err) })
      );
    return true;
  }

  if (message.type === "ER_CDP_KEY") {
    const tabId = sender.tab?.id ?? message.tabId;
    cdpKey(tabId, message.key || "Enter")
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
