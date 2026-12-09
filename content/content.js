(() => {
  if (window.__eventRecordingLoaded) return;
  window.__eventRecordingLoaded = true;

  const HOST_KEY = location.origin + location.pathname;

  const state = {
    steps: [],
    picking: false,
    running: false,
    intervalMs: 1000,
    repeatCount: 1,
    stepsDone: 0,
    timerId: null,
    stepIndex: 0,
    loopsDone: 0,
    overlay: null,
    banner: null,
  };

  function ensureOverlay() {
    if (state.overlay) return state.overlay;
    const root = document.createElement("div");
    root.id = "er-overlay-root";
    const banner = document.createElement("div");
    banner.className = "er-banner";
    banner.hidden = true;
    root.appendChild(banner);
    document.documentElement.appendChild(root);
    state.overlay = root;
    state.banner = banner;
    return root;
  }

  function setBanner(text) {
    ensureOverlay();
    if (!text) {
      state.banner.hidden = true;
      state.banner.textContent = "";
      return;
    }
    state.banner.hidden = false;
    state.banner.textContent = text;
  }

  function renderMarkers() {
    const root = ensureOverlay();
    root.querySelectorAll(".er-marker").forEach((node) => node.remove());
    if (state.running) return;

    state.steps.forEach((step, index) => {
      if (step.type !== "click") return;
      const marker = document.createElement("div");
      marker.className = "er-marker";
      marker.dataset.index = String(index);
      marker.style.left = `${step.x}px`;
      marker.style.top = `${step.y}px`;
      marker.textContent = String(index + 1);
      root.appendChild(marker);
    });
  }

  function normalizeSteps(raw) {
    if (!Array.isArray(raw)) return [];
    return raw
      .map((item) => {
        if (!item || typeof item !== "object") return null;
        if (item.type === "type") {
          return {
            type: "type",
            text: String(item.text ?? ""),
            replace: item.replace !== false,
          };
        }
        if (item.type === "key") {
          return {
            type: "key",
            key: String(item.key || "Enter"),
          };
        }
        if (item.type === "click" || (item.x != null && item.y != null)) {
          return {
            type: "click",
            x: Number(item.x),
            y: Number(item.y),
          };
        }
        return null;
      })
      .filter(Boolean);
  }

  async function saveSteps() {
    const data = await chrome.storage.local.get("stepsByHost");
    const stepsByHost = data.stepsByHost || {};
    stepsByHost[HOST_KEY] = state.steps;
    await chrome.storage.local.set({ stepsByHost });
  }

  async function loadSteps() {
    const data = await chrome.storage.local.get(["stepsByHost", "pointsByHost"]);
    const stepsByHost = data.stepsByHost || {};
    if (Array.isArray(stepsByHost[HOST_KEY]) && stepsByHost[HOST_KEY].length) {
      state.steps = normalizeSteps(stepsByHost[HOST_KEY]);
    } else {
      // Migrate old click-only points if present.
      const pointsByHost = data.pointsByHost || {};
      const oldPoints = pointsByHost[HOST_KEY];
      if (Array.isArray(oldPoints) && oldPoints.length) {
        state.steps = normalizeSteps(
          oldPoints.map((p) => ({ type: "click", x: p.x, y: p.y }))
        );
        await saveSteps();
      } else {
        state.steps = [];
      }
    }
    renderMarkers();
  }

  function broadcastStatus() {
    chrome.runtime
      .sendMessage({
        type: "ER_STATUS",
        running: state.running,
        picking: state.picking,
        stepsDone: state.stepsDone,
        steps: state.steps,
      })
      .catch(() => {});
  }

  function broadcastSteps() {
    chrome.runtime
      .sendMessage({
        type: "ER_STEPS_UPDATED",
        steps: state.steps,
      })
      .catch(() => {});
  }

  function stopPicking() {
    state.picking = false;
    ensureOverlay().classList.remove("er-picking");
    setBanner("");
    broadcastStatus();
  }

  function startPicking() {
    if (state.running) stopPlayback();
    ensureOverlay();
    state.picking = true;
    state.overlay.classList.add("er-picking");
    setBanner("Click to add a click step · Esc to cancel");
    broadcastStatus();
  }

  function addClickStep(x, y) {
    state.steps.push({ type: "click", x, y });
    renderMarkers();
    saveSteps();
    broadcastSteps();
  }

  function addTypeStep(text, replace) {
    state.steps.push({
      type: "type",
      text: String(text ?? ""),
      replace: replace !== false,
    });
    renderMarkers();
    saveSteps();
    broadcastSteps();
    return state.steps;
  }

  function addKeyStep(key) {
    state.steps.push({
      type: "key",
      key: String(key || "Enter"),
    });
    renderMarkers();
    saveSteps();
    broadcastSteps();
    return state.steps;
  }

  function removeStep(index) {
    if (index < 0 || index >= state.steps.length) return state.steps;
    state.steps.splice(index, 1);
    renderMarkers();
    saveSteps();
    broadcastSteps();
    return state.steps;
  }

  function clearSteps() {
    state.steps = [];
    renderMarkers();
    saveSteps();
    broadcastSteps();
  }

  function stopPlayback() {
    if (state.timerId) {
      clearTimeout(state.timerId);
      state.timerId = null;
    }
    const wasRunning = state.running;
    state.running = false;
    setBanner("");
    renderMarkers();
    if (wasRunning) {
      chrome.runtime.sendMessage({ type: "ER_CDP_DETACH" }).catch(() => {});
    }
    broadcastStatus();
  }

  async function runStep(step) {
    if (step.type === "click") {
      return chrome.runtime.sendMessage({
        type: "ER_CDP_CLICK",
        x: step.x,
        y: step.y,
      });
    }
    if (step.type === "type") {
      return chrome.runtime.sendMessage({
        type: "ER_CDP_TYPE",
        text: step.text,
        replace: step.replace !== false,
      });
    }
    if (step.type === "key") {
      return chrome.runtime.sendMessage({
        type: "ER_CDP_KEY",
        key: step.key || "Enter",
      });
    }
    return { ok: false, error: "Unknown step type" };
  }

  async function performNextStep() {
    if (!state.running) return;
    if (!state.steps.length) {
      stopPlayback();
      return;
    }

    if (state.stepIndex >= state.steps.length) {
      state.loopsDone += 1;
      if (state.repeatCount > 0 && state.loopsDone >= state.repeatCount) {
        stopPlayback();
        return;
      }
      state.stepIndex = 0;
    }

    const step = state.steps[state.stepIndex];
    if (!step) {
      stopPlayback();
      return;
    }

    const label =
      step.type === "click"
        ? `Click ${state.stepIndex + 1}`
        : step.type === "key"
          ? `Key ${step.key || "Enter"}`
          : `Paste step ${state.stepIndex + 1}`;
    setBanner(`Running · ${label}`);

    try {
      const res = await runStep(step);
      if (!res?.ok) {
        setBanner(res?.error || "Step failed — reload extension and retry");
        stopPlayback();
        return;
      }
    } catch (err) {
      setBanner(String(err?.message || err));
      stopPlayback();
      return;
    }

    if (!state.running) return;

    state.stepsDone += 1;
    state.stepIndex += 1;
    setBanner(`Running · ${state.stepsDone} step(s)`);
    broadcastStatus();
  }

  function scheduleNextStep() {
    if (!state.running) return;
    state.timerId = setTimeout(async () => {
      await performNextStep();
      scheduleNextStep();
    }, state.intervalMs);
  }

  async function startPlayback({ intervalMs, repeatCount }) {
    if (!state.steps.length) {
      return { ok: false, error: "Add at least one step first" };
    }
    stopPicking();
    stopPlayback();

    try {
      const attached = await chrome.runtime.sendMessage({ type: "ER_CDP_ATTACH" });
      if (!attached?.ok) {
        return {
          ok: false,
          error: attached?.error || "Could not attach input engine",
        };
      }
    } catch (err) {
      return { ok: false, error: String(err?.message || err) };
    }

    state.intervalMs = Math.max(100, Number(intervalMs) || 1000);
    state.repeatCount = Math.max(0, Number(repeatCount) || 0);
    state.stepsDone = 0;
    state.stepIndex = 0;
    state.loopsDone = 0;
    state.running = true;
    renderMarkers();
    setBanner("Running sequence…");
    broadcastStatus();

    await new Promise((resolve) => setTimeout(resolve, 200));
    if (!state.running) return { ok: false, error: "Stopped before start" };
    await performNextStep();
    scheduleNextStep();
    return { ok: true };
  }

  function onOverlayClick(event) {
    if (!state.picking) return;
    event.preventDefault();
    event.stopPropagation();
    addClickStep(event.clientX, event.clientY);
    setBanner(
      `Step ${state.steps.length} (click) added · Esc to finish`
    );
  }

  function onKeyDown(event) {
    if (event.key === "Escape") {
      if (state.picking) {
        stopPicking();
        event.preventDefault();
      } else if (state.running) {
        stopPlayback();
        event.preventDefault();
      }
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message?.type) return;

    switch (message.type) {
      case "ER_GET_STATE":
        sendResponse({
          steps: state.steps,
          picking: state.picking,
          running: state.running,
          stepsDone: state.stepsDone,
        });
        break;
      case "ER_START_PICK":
        startPicking();
        sendResponse({ ok: true });
        break;
      case "ER_STOP_PICK":
        stopPicking();
        sendResponse({ ok: true });
        break;
      case "ER_ADD_TYPE":
        sendResponse({
          ok: true,
          steps: addTypeStep(message.text, message.replace),
        });
        break;
      case "ER_ADD_KEY":
        sendResponse({
          ok: true,
          steps: addKeyStep(message.key || "Enter"),
        });
        break;
      case "ER_CLEAR_STEPS":
        clearSteps();
        sendResponse({ ok: true, steps: state.steps });
        break;
      case "ER_REMOVE_STEP":
        sendResponse({ ok: true, steps: removeStep(message.index) });
        break;
      case "ER_START":
        startPlayback({
          intervalMs: message.intervalMs,
          repeatCount: message.repeatCount,
        }).then(sendResponse);
        return true;
      case "ER_STOP":
        stopPlayback();
        sendResponse({ ok: true });
        break;
      default:
        break;
    }
    return true;
  });

  ensureOverlay().addEventListener("click", onOverlayClick, true);
  window.addEventListener("keydown", onKeyDown, true);
  loadSteps();
})();
