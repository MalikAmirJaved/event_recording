(() => {
  if (window.__eventRecordingLoaded) return;
  window.__eventRecordingLoaded = true;

  const HOST_KEY = location.origin + location.pathname;

  const state = {
    points: [],
    picking: false,
    running: false,
    intervalMs: 1000,
    repeatCount: 0,
    cycle: true,
    clicksDone: 0,
    timerId: null,
    pointIndex: 0,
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
    // Hide markers while running so trusted CDP clicks hit the real page.
    if (state.running) return;
    state.points.forEach((point, index) => {
      const marker = document.createElement("div");
      marker.className = "er-marker";
      marker.dataset.index = String(index);
      marker.style.left = `${point.x}px`;
      marker.style.top = `${point.y}px`;
      marker.textContent = String(index + 1);
      root.appendChild(marker);
    });
  }

  function flashMarker(index) {
    const marker = state.overlay?.querySelector(`.er-marker[data-index="${index}"]`);
    if (!marker) return;
    marker.classList.remove("er-flash");
    void marker.offsetWidth;
    marker.classList.add("er-flash");
  }

  async function savePoints() {
    const data = await chrome.storage.local.get("pointsByHost");
    const pointsByHost = data.pointsByHost || {};
    pointsByHost[HOST_KEY] = state.points;
    await chrome.storage.local.set({ pointsByHost });
  }

  async function loadPoints() {
    const data = await chrome.storage.local.get("pointsByHost");
    const pointsByHost = data.pointsByHost || {};
    state.points = Array.isArray(pointsByHost[HOST_KEY])
      ? pointsByHost[HOST_KEY]
      : [];
    renderMarkers();
  }

  function broadcastStatus() {
    chrome.runtime.sendMessage({
      type: "ER_STATUS",
      running: state.running,
      picking: state.picking,
      clicksDone: state.clicksDone,
      points: state.points,
    }).catch(() => {});
  }

  function broadcastPoints() {
    chrome.runtime.sendMessage({
      type: "ER_POINTS_UPDATED",
      points: state.points,
    }).catch(() => {});
  }

  function stopPicking() {
    state.picking = false;
    ensureOverlay().classList.remove("er-picking");
    setBanner("");
    broadcastStatus();
  }

  function startPicking() {
    if (state.running) stopAutoClick();
    ensureOverlay();
    state.picking = true;
    state.overlay.classList.add("er-picking");
    setBanner("Click to add a point · Esc to cancel");
    broadcastStatus();
  }

  function addPoint(x, y) {
    state.points.push({ x, y });
    renderMarkers();
    savePoints();
    broadcastPoints();
  }

  function removePoint(index) {
    if (index < 0 || index >= state.points.length) return state.points;
    state.points.splice(index, 1);
    renderMarkers();
    savePoints();
    broadcastPoints();
    return state.points;
  }

  function clearPoints() {
    state.points = [];
    renderMarkers();
    savePoints();
    broadcastPoints();
  }

  function stopAutoClick() {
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

  async function performNextClick() {
    if (!state.running) return;
    if (!state.points.length) {
      stopAutoClick();
      return;
    }

    const index = state.cycle
      ? state.pointIndex % state.points.length
      : 0;
    const point = state.points[index];
    if (!point) {
      stopAutoClick();
      return;
    }

    try {
      const res = await chrome.runtime.sendMessage({
        type: "ER_CDP_CLICK",
        x: point.x,
        y: point.y,
      });
      if (!res?.ok) {
        setBanner(res?.error || "Click failed — reload extension and retry");
        stopAutoClick();
        return;
      }
    } catch (err) {
      setBanner(String(err?.message || err));
      stopAutoClick();
      return;
    }

    if (!state.running) return;

    state.clicksDone += 1;
    state.pointIndex += 1;
    setBanner(`Auto-clicking · ${state.clicksDone} click(s)`);
    broadcastStatus();

    if (state.repeatCount > 0 && state.clicksDone >= state.repeatCount) {
      stopAutoClick();
    }
  }

  function scheduleNextClick() {
    if (!state.running) return;
    state.timerId = setTimeout(async () => {
      await performNextClick();
      scheduleNextClick();
    }, state.intervalMs);
  }

  async function startAutoClick({ intervalMs, repeatCount, cycle }) {
    if (!state.points.length) {
      return { ok: false, error: "Add at least one click point first" };
    }
    stopPicking();
    stopAutoClick();

    try {
      const attached = await chrome.runtime.sendMessage({ type: "ER_CDP_ATTACH" });
      if (!attached?.ok) {
        return {
          ok: false,
          error: attached?.error || "Could not attach click engine",
        };
      }
    } catch (err) {
      return { ok: false, error: String(err?.message || err) };
    }

    state.intervalMs = Math.max(100, Number(intervalMs) || 1000);
    state.repeatCount = Math.max(0, Number(repeatCount) || 0);
    state.cycle = cycle !== false;
    state.clicksDone = 0;
    state.pointIndex = 0;
    state.running = true;
    renderMarkers();
    setBanner("Auto-clicking…");
    broadcastStatus();

    // Short delay so the debugger banner can settle before the first click.
    await new Promise((resolve) => setTimeout(resolve, 200));
    if (!state.running) return { ok: false, error: "Stopped before start" };
    await performNextClick();
    scheduleNextClick();
    return { ok: true };
  }

  function onOverlayClick(event) {
    if (!state.picking) return;
    event.preventDefault();
    event.stopPropagation();
    addPoint(event.clientX, event.clientY);
    setBanner(`Point ${state.points.length} added · click for more · Esc to finish`);
  }

  function onKeyDown(event) {
    if (event.key === "Escape") {
      if (state.picking) {
        stopPicking();
        event.preventDefault();
      } else if (state.running) {
        stopAutoClick();
        event.preventDefault();
      }
    }
  }

  chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
    if (!message?.type) return;

    switch (message.type) {
      case "ER_GET_STATE":
        sendResponse({
          points: state.points,
          picking: state.picking,
          running: state.running,
          clicksDone: state.clicksDone,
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
      case "ER_CLEAR_POINTS":
        clearPoints();
        sendResponse({ ok: true, points: state.points });
        break;
      case "ER_REMOVE_POINT":
        sendResponse({ ok: true, points: removePoint(message.index) });
        break;
      case "ER_START":
        startAutoClick({
          intervalMs: message.intervalMs,
          repeatCount: message.repeatCount,
          cycle: message.cycle,
        }).then(sendResponse);
        return true;
      case "ER_STOP":
        stopAutoClick();
        sendResponse({ ok: true });
        break;
      default:
        break;
    }
    return true;
  });

  ensureOverlay().addEventListener("click", onOverlayClick, true);
  window.addEventListener("keydown", onKeyDown, true);
  loadPoints();
})();
