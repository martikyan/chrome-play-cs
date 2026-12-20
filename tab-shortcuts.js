(() => {
  let enabled;
  let lastLockedCanvas = null;
  let pointerLockFallback;
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes[SETTINGS_STORAGE_KEY]) {
      enabled = mergeSettings(changes[SETTINGS_STORAGE_KEY].newValue).tabShortcutsEnabled;
    }
  });
  loadSettings().then(settings => {
    enabled ??= settings.tabShortcutsEnabled;
  }).catch(() => {
    // Leave shortcuts inactive until settings are available.
  });

  async function switchTab(number) {
    try {
      await chrome.runtime.sendMessage({ command: 'switch_game_tab', number });
    } catch {
      // The extension may have been reloaded while this game tab was open.
    }
  }

  function onKey(event) {
    if (!event.isTrusted) return;
    if (event.key === 'Escape' && event.type === 'keydown') clearTimeout(pointerLockFallback);
    const digit = /^Digit([1-9])$/.exec(event.code)?.[1];
    if (!enabled || !digit || !event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;

    // Keep the game from treating Cmd+number as a weapon selection.
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === 'keydown' && !event.repeat) void switchTab(Number(digit));
  }

  function onPrimaryClick(event) {
    if (!event.isTrusted || event.button !== 0) return;
    if (event.type === 'pointerdown') {
      clearTimeout(pointerLockFallback);
      return;
    }
    if (event.detail !== 0 && !document.pointerLockElement) {
      schedulePointerLockFallback(event);
    }
  }

  function canvasCoversPoint(canvas, x, y) {
    if (!canvas?.isConnected || !canvas.checkVisibility({ visibilityProperty: true, opacityProperty: true })) {
      return false;
    }
    if (document.fullscreenElement && !document.fullscreenElement.contains(canvas)) return false;
    const bounds = canvas.getBoundingClientRect();
    return x >= bounds.left && x < bounds.right && y >= bounds.top && y < bounds.bottom;
  }

  function schedulePointerLockFallback(event) {
    clearTimeout(pointerLockFallback);
    if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey ||
        event.target?.closest?.('a, button, input, textarea, select, label, [contenteditable], [role="button"], [role="dialog"]')) {
      return;
    }
    const { clientX, clientY } = event;
    const coversClick = canvas => canvasCoversPoint(canvas, clientX, clientY);
    let canvas = lastLockedCanvas;
    if (!coversClick(canvas)) {
      if (!document.querySelector('.hud-container')) return;
      canvas = event.composedPath().find(element => element.tagName === 'CANVAS' && coversClick(element));
      if (!canvas) {
        const candidates = [...document.querySelectorAll('canvas')].filter(coversClick);
        if (candidates.length !== 1) return;
        [canvas] = candidates;
      }
    }

    // Let the game's click handler acquire the lock first.
    pointerLockFallback = setTimeout(async () => {
      if (document.pointerLockElement || !document.hasFocus() || document.visibilityState !== 'visible' ||
          !navigator.userActivation?.isActive || !coversClick(canvas)) return;
      try {
        await canvas.requestPointerLock();
      } catch {
        // Chrome can decline the request. The next click can try again.
      }
    }, 120);
  }

  window.addEventListener('keydown', onKey, { capture: true });
  window.addEventListener('keyup', onKey, { capture: true });
  for (const event of ['pointerdown', 'click']) {
    window.addEventListener(event, onPrimaryClick, { capture: true, passive: true });
  }
  document.addEventListener('pointerlockchange', () => {
    clearTimeout(pointerLockFallback);
    if (document.pointerLockElement?.tagName === 'CANVAS') {
      lastLockedCanvas = document.pointerLockElement;
    }
  });
  window.addEventListener('blur', () => clearTimeout(pointerLockFallback));
})();
