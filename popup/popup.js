const els = {
  statusBadge: document.getElementById("statusBadge"),
  btnPick: document.getElementById("btnPick"),
  btnEnter: document.getElementById("btnEnter"),
  btnClear: document.getElementById("btnClear"),
  btnAddText: document.getElementById("btnAddText"),
  btnStart: document.getElementById("btnStart"),
  btnStop: document.getElementById("btnStop"),
  stepList: document.getElementById("stepList"),
  emptyState: document.getElementById("emptyState"),
  textInput: document.getElementById("textInput"),
  replaceInput: document.getElementById("replaceInput"),
  intervalInput: document.getElementById("intervalInput"),
  repeatInput: document.getElementById("repeatInput"),
  runInfo: document.getElementById("runInfo"),
};

let state = {
  steps: [],
  intervalMs: 1000,
  repeatCount: 1,
  picking: false,
  running: false,
  stepsDone: 0,
};

function truncate(text, max = 48) {
  const value = String(text || "").replace(/\s+/g, " ").trim();
  if (value.length <= max) return value;
  return `${value.slice(0, max - 1)}…`;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function sendToTab(message) {
  const tab = await getActiveTab();
  if (!tab?.id) throw new Error("No active tab");
  try {
    return await chrome.tabs.sendMessage(tab.id, message);
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      files: ["content/content.js"],
    });
    await chrome.scripting.insertCSS({
      target: { tabId: tab.id },
      files: ["content/content.css"],
    });
    return chrome.tabs.sendMessage(tab.id, message);
  }
}

function setBadge(mode) {
  els.statusBadge.classList.remove("running", "picking");
  if (mode === "running") {
    els.statusBadge.textContent = "Running";
    els.statusBadge.classList.add("running");
  } else if (mode === "picking") {
    els.statusBadge.textContent = "Picking";
    els.statusBadge.classList.add("picking");
  } else {
    els.statusBadge.textContent = "Idle";
  }
}

function renderSteps() {
  els.stepList.innerHTML = "";
  els.emptyState.classList.toggle("hidden", state.steps.length > 0);
  els.btnStart.disabled = state.steps.length === 0 || state.running;
  els.btnStop.disabled = !state.running;
  els.btnPick.disabled = state.running;
  els.btnEnter.disabled = state.running;
  els.btnAddText.disabled = state.running;
  els.btnClear.disabled = state.steps.length === 0 || state.running;
  els.textInput.disabled = state.running;
  els.replaceInput.disabled = state.running;

  state.steps.forEach((step, index) => {
    const li = document.createElement("li");
    li.className = `step-item ${step.type}`;
    let title = "Step";
    let detail = "";
    if (step.type === "click") {
      title = "Click";
      detail = `x ${Math.round(step.x)}, y ${Math.round(step.y)}`;
    } else if (step.type === "type") {
      title = "Paste text";
      detail = truncate(step.text);
    } else if (step.type === "key") {
      title = "Press key";
      detail = step.key || "Enter";
    }
    li.innerHTML = `
      <span class="step-num" aria-hidden="true">${index + 1}</span>
      <div class="step-meta">
        <strong>${title}</strong>
        <span>${detail}</span>
      </div>
      <button type="button" title="Remove" data-index="${index}" aria-label="Remove step">×</button>
    `;
    els.stepList.appendChild(li);
  });
}

async function persistSettings() {
  await chrome.storage.local.set({
    intervalMs: state.intervalMs,
    repeatCount: state.repeatCount,
  });
}

async function loadState() {
  const stored = await chrome.storage.local.get(["intervalMs", "repeatCount"]);
  state.intervalMs = stored.intervalMs ?? 1000;
  state.repeatCount = stored.repeatCount ?? 1;
  els.intervalInput.value = String(state.intervalMs);
  els.repeatInput.value = String(state.repeatCount);

  try {
    const res = await sendToTab({ type: "ER_GET_STATE" });
    if (res) {
      state.steps = res.steps || [];
      state.picking = !!res.picking;
      state.running = !!res.running;
      state.stepsDone = res.stepsDone || 0;
    }
  } catch {
    state.steps = [];
    state.picking = false;
    state.running = false;
  }

  setBadge(state.running ? "running" : state.picking ? "picking" : "idle");
  els.runInfo.textContent = state.running
    ? `Running… ${state.stepsDone} step(s)`
    : state.picking
      ? "Click on the page to add a click step"
      : "Ready";
  renderSteps();
}

els.btnPick.addEventListener("click", async () => {
  try {
    await sendToTab({ type: "ER_START_PICK" });
    state.picking = true;
    setBadge("picking");
    els.runInfo.textContent = "Click on the page to add a click step";
    window.close();
  } catch (err) {
    els.runInfo.textContent = err.message || "Cannot pick on this page";
  }
});

els.btnEnter.addEventListener("click", async () => {
  try {
    const res = await sendToTab({ type: "ER_ADD_KEY", key: "Enter" });
    state.steps = res?.steps || [];
    renderSteps();
    els.runInfo.textContent = "Enter key step added";
  } catch (err) {
    els.runInfo.textContent = err.message || "Could not add Enter step";
  }
});

els.btnAddText.addEventListener("click", async () => {
  const text = els.textInput.value;
  if (!String(text || "").length) {
    els.runInfo.textContent = "Enter a sentence first";
    els.textInput.focus();
    return;
  }
  try {
    const res = await sendToTab({
      type: "ER_ADD_TYPE",
      text,
      replace: els.replaceInput.checked,
    });
    state.steps = res?.steps || [];
    els.textInput.value = "";
    renderSteps();
    els.runInfo.textContent = "Paste step added";
  } catch (err) {
    els.runInfo.textContent = err.message || "Could not add text step";
  }
});

els.btnClear.addEventListener("click", async () => {
  await sendToTab({ type: "ER_CLEAR_STEPS" });
  state.steps = [];
  renderSteps();
  els.runInfo.textContent = "Sequence cleared";
});

els.stepList.addEventListener("click", async (event) => {
  const btn = event.target.closest("button[data-index]");
  if (!btn || state.running) return;
  const index = Number(btn.dataset.index);
  const res = await sendToTab({ type: "ER_REMOVE_STEP", index });
  state.steps = res?.steps || [];
  renderSteps();
});

els.intervalInput.addEventListener("change", async () => {
  const value = Math.max(100, Number(els.intervalInput.value) || 1000);
  state.intervalMs = value;
  els.intervalInput.value = String(value);
  await persistSettings();
});

els.repeatInput.addEventListener("change", async () => {
  const value = Math.max(0, Number(els.repeatInput.value) || 0);
  state.repeatCount = value;
  els.repeatInput.value = String(value);
  await persistSettings();
});

els.btnStart.addEventListener("click", async () => {
  await persistSettings();
  const res = await sendToTab({
    type: "ER_START",
    intervalMs: state.intervalMs,
    repeatCount: state.repeatCount,
  });
  if (res?.ok) {
    state.running = true;
    state.picking = false;
    state.stepsDone = 0;
    setBadge("running");
    els.runInfo.textContent = "Running sequence…";
    renderSteps();
  } else {
    els.runInfo.textContent = res?.error || "Could not start";
  }
});

els.btnStop.addEventListener("click", async () => {
  await sendToTab({ type: "ER_STOP" });
  state.running = false;
  setBadge("idle");
  els.runInfo.textContent = `Stopped after ${state.stepsDone} step(s)`;
  renderSteps();
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "ER_STEPS_UPDATED") {
    state.steps = message.steps || [];
    renderSteps();
  }
  if (message?.type === "ER_STATUS") {
    state.running = !!message.running;
    state.picking = !!message.picking;
    state.stepsDone = message.stepsDone || 0;
    if (message.steps) state.steps = message.steps;
    setBadge(state.running ? "running" : state.picking ? "picking" : "idle");
    els.runInfo.textContent = state.running
      ? `Running… ${state.stepsDone} step(s)`
      : state.picking
        ? "Click on the page to add a click step"
        : `Ready · ${state.stepsDone} step(s) last run`;
    renderSteps();
  }
});

loadState();
