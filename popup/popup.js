const els = {
  statusBadge: document.getElementById("statusBadge"),
  btnPick: document.getElementById("btnPick"),
  btnClear: document.getElementById("btnClear"),
  btnStart: document.getElementById("btnStart"),
  btnStop: document.getElementById("btnStop"),
  pointList: document.getElementById("pointList"),
  emptyState: document.getElementById("emptyState"),
  intervalInput: document.getElementById("intervalInput"),
  repeatInput: document.getElementById("repeatInput"),
  cycleInput: document.getElementById("cycleInput"),
  runInfo: document.getElementById("runInfo"),
};

let state = {
  points: [],
  intervalMs: 1000,
  repeatCount: 0,
  cycle: true,
  picking: false,
  running: false,
  clicksDone: 0,
};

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

function renderPoints() {
  els.pointList.innerHTML = "";
  els.emptyState.classList.toggle("hidden", state.points.length > 0);
  els.btnStart.disabled = state.points.length === 0 || state.running;
  els.btnStop.disabled = !state.running;
  els.btnPick.disabled = state.running;
  els.btnClear.disabled = state.points.length === 0 || state.running;

  state.points.forEach((point, index) => {
    const li = document.createElement("li");
    li.className = "point-item";
    li.innerHTML = `
      <span class="point-dot" aria-hidden="true"></span>
      <div class="point-meta">
        <strong>Point ${index + 1}</strong>
        <span>x ${Math.round(point.x)}, y ${Math.round(point.y)}</span>
      </div>
      <button type="button" title="Remove" data-index="${index}" aria-label="Remove point">×</button>
    `;
    els.pointList.appendChild(li);
  });
}

async function persistSettings() {
  await chrome.storage.local.set({
    intervalMs: state.intervalMs,
    repeatCount: state.repeatCount,
    cycle: state.cycle,
  });
}

async function loadState() {
  const stored = await chrome.storage.local.get([
    "intervalMs",
    "repeatCount",
    "cycle",
  ]);
  state.intervalMs = stored.intervalMs ?? 1000;
  state.repeatCount = stored.repeatCount ?? 0;
  state.cycle = stored.cycle ?? true;
  els.intervalInput.value = String(state.intervalMs);
  els.repeatInput.value = String(state.repeatCount);
  els.cycleInput.checked = state.cycle;

  try {
    const res = await sendToTab({ type: "ER_GET_STATE" });
    if (res) {
      state.points = res.points || [];
      state.picking = !!res.picking;
      state.running = !!res.running;
      state.clicksDone = res.clicksDone || 0;
    }
  } catch {
    state.points = [];
    state.picking = false;
    state.running = false;
  }

  setBadge(state.running ? "running" : state.picking ? "picking" : "idle");
  els.runInfo.textContent = state.running
    ? `Auto-clicking… ${state.clicksDone} click(s)`
    : state.picking
      ? "Click anywhere on the page to add a point"
      : "Ready";
  renderPoints();
}

els.btnPick.addEventListener("click", async () => {
  try {
    await sendToTab({ type: "ER_START_PICK" });
    state.picking = true;
    setBadge("picking");
    els.runInfo.textContent = "Click anywhere on the page to add a point";
    window.close();
  } catch (err) {
    els.runInfo.textContent = err.message || "Cannot pick on this page";
  }
});

els.btnClear.addEventListener("click", async () => {
  await sendToTab({ type: "ER_CLEAR_POINTS" });
  state.points = [];
  renderPoints();
  els.runInfo.textContent = "All points cleared";
});

els.pointList.addEventListener("click", async (event) => {
  const btn = event.target.closest("button[data-index]");
  if (!btn || state.running) return;
  const index = Number(btn.dataset.index);
  const res = await sendToTab({ type: "ER_REMOVE_POINT", index });
  state.points = res?.points || [];
  renderPoints();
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

els.cycleInput.addEventListener("change", async () => {
  state.cycle = els.cycleInput.checked;
  await persistSettings();
});

els.btnStart.addEventListener("click", async () => {
  await persistSettings();
  const res = await sendToTab({
    type: "ER_START",
    intervalMs: state.intervalMs,
    repeatCount: state.repeatCount,
    cycle: state.cycle,
  });
  if (res?.ok) {
    state.running = true;
    state.picking = false;
    state.clicksDone = 0;
    setBadge("running");
    els.runInfo.textContent = "Auto-clicking…";
    renderPoints();
  } else {
    els.runInfo.textContent = res?.error || "Could not start";
  }
});

els.btnStop.addEventListener("click", async () => {
  await sendToTab({ type: "ER_STOP" });
  state.running = false;
  setBadge("idle");
  els.runInfo.textContent = `Stopped after ${state.clicksDone} click(s)`;
  renderPoints();
});

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "ER_POINTS_UPDATED") {
    state.points = message.points || [];
    renderPoints();
  }
  if (message?.type === "ER_STATUS") {
    state.running = !!message.running;
    state.picking = !!message.picking;
    state.clicksDone = message.clicksDone || 0;
    setBadge(state.running ? "running" : state.picking ? "picking" : "idle");
    els.runInfo.textContent = state.running
      ? `Auto-clicking… ${state.clicksDone} click(s)`
      : state.picking
        ? "Click anywhere on the page to add a point"
        : `Ready · ${state.clicksDone} click(s) last run`;
    renderPoints();
  }
});

loadState();
