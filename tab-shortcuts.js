(() => {
  let enabled;
  chrome.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes[SETTINGS_STORAGE_KEY]) {
      enabled = mergeSettings(changes[SETTINGS_STORAGE_KEY].newValue).tabShortcutsEnabled;
    }
  });
  loadSettings().then(settings => {
    enabled ??= settings.tabShortcutsEnabled;
  }).catch(error => console.warn('[CS Tab Shortcuts] Could not load settings', error.message));

  function log(event, details = {}) {
    const entry = {
      time: new Date().toISOString(),
      event,
      pointerLock: document.pointerLockElement?.tagName ?? null,
      fullscreen: document.fullscreenElement?.tagName ?? null,
      focused: document.hasFocus(),
      visibility: document.visibilityState,
      ...details,
    };
    console.log('[CS Tab Shortcuts]', JSON.stringify(entry));
    chrome.runtime.sendMessage({ command: 'log_tab_shortcut', entry }).catch(error => {
      console.warn('[CS Tab Shortcuts] Could not forward diagnostic', error.message);
    });
  }

  async function switchTab(number) {
    try {
      const response = await chrome.runtime.sendMessage({ command: 'switch_game_tab', number });
      log('tab-switch-result', { number, ...response });
    } catch (error) {
      console.warn('[CS Tab Shortcuts] Tab switch failed', error.message);
    }
  }

  function onKey(event) {
    if (!event.isTrusted) return;
    const digit = /^Digit([1-9])$/.exec(event.code)?.[1];
    if (event.key !== 'Meta' && !(event.metaKey && digit)) return;
    if (!event.repeat) {
      log(event.type, {
        key: event.key,
        code: event.code,
        metaKey: event.metaKey,
        altKey: event.altKey,
        ctrlKey: event.ctrlKey,
        shiftKey: event.shiftKey,
        cancelable: event.cancelable,
        defaultPreventedAtCapture: event.defaultPrevented,
        target: event.target?.tagName ?? null,
      });
    }
    if (!enabled || !digit || !document.pointerLockElement || event.altKey || event.ctrlKey || event.shiftKey) return;

    // Keep the game from treating Cmd+number as a weapon selection.
    event.preventDefault();
    event.stopImmediatePropagation();
    if (event.type === 'keydown' && !event.repeat) void switchTab(Number(digit));
  }

  window.addEventListener('keydown', onKey, { capture: true });
  window.addEventListener('keyup', onKey, { capture: true });
  for (const event of ['pointerlockchange', 'pointerlockerror', 'fullscreenchange', 'visibilitychange']) {
    document.addEventListener(event, () => log(event));
  }
  for (const event of ['focus', 'blur']) {
    window.addEventListener(event, () => log(event));
  }

  log('frame-ready', {
    requestPointerLock: typeof Element.prototype.requestPointerLock === 'function',
    exitPointerLock: typeof document.exitPointerLock === 'function',
    keyboardLock: typeof navigator.keyboard?.lock === 'function',
  });
})();
