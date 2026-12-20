function isGameUrl(value) {
  try {
    const url = new URL(value);
    return ['http:', 'https:'].includes(url.protocol) &&
      ['play-cs.com', 'cs-online.club'].some((host) =>
        url.hostname === host || url.hostname.endsWith(`.${host}`)
      );
  } catch {
    return false;
  }
}

function displayFilterCSS(documentUrl) {
  const url = new URL(documentUrl);
  url.hash = 'cs-play-visibility-v2';
  const filter = `url(${JSON.stringify(url.href)})`;
  return `
    :root { filter: ${filter} !important; }
    :root:has(:fullscreen),
    :root:has(iframe[src*="play-cs.com/"], iframe[src*="cs-online.club/"]) {
      filter: none !important;
    }
    :fullscreen:not(iframe) { filter: ${filter} !important; }
  `;
}

function applyClientVolume(volume, readOnly) {
  const configured = typeof CS_ENV === 'undefined' ? null : CS_ENV?.my_cvars?.volume;
  const parsed = typeof configured === 'string' && configured.trim() ? Number(configured) : configured;
  const configuredVolume = Number.isFinite(parsed) && parsed >= 0 && parsed <= 1 ? parsed : null;
  if (readOnly) return { configuredVolume, applied: false };
  const client = typeof Module === 'undefined' ? null : Module;
  if (typeof client?.pfnClientCmd !== 'function') return { configuredVolume, applied: false };
  try {
    client.pfnClientCmd('volume ' + volume);
    return { configuredVolume, applied: true };
  } catch {
    return { configuredVolume, applied: false };
  }
}

function stopClientSound() {
  const client = typeof Module === 'undefined' ? null : Module;
  if (typeof client?.pfnClientCmd !== 'function') return { applied: false };
  try {
    client.pfnClientCmd('stopsound');
    return { applied: true };
  } catch {
    return { applied: false };
  }
}

function logTabShortcut(entry) {
  console.log('[CS Tab Shortcuts]', JSON.stringify(entry));
}

logTabShortcut({
  time: new Date().toISOString(),
  event: 'worker-ready',
  tabsQuery: typeof chrome.tabs.query === 'function',
  tabsUpdate: typeof chrome.tabs.update === 'function',
  commands: typeof chrome.commands?.onCommand?.addListener === 'function',
});

chrome.tabs.onActivated.addListener(({ tabId, windowId }) => {
  const time = new Date().toISOString();
  chrome.tabs.get(tabId, tab => {
    const error = chrome.runtime.lastError?.message;
    logTabShortcut({
      time,
      event: 'tab-activated',
      tabId,
      windowId,
      tabPosition: tab ? tab.index + 1 : null,
      gameTab: tab?.url ? isGameUrl(tab.url) : null,
      ...(error ? { error } : {}),
    });
  });
});

async function switchGameTab(number, sender) {
  const { id, windowId } = sender.tab ?? {};
  if (!Number.isInteger(number) || number < 1 || number > 9 ||
      !Number.isInteger(id) || id < 0 || !Number.isInteger(windowId) || windowId < 0 ||
      !isGameUrl(sender.url)) {
    return { ok: false, error: 'Invalid game tab switch request' };
  }

  const tabs = await chrome.tabs.query({ windowId });
  const gameTab = tabs.find(tab => tab.active);
  if (gameTab?.id !== id || !isGameUrl(gameTab.url) ||
      (gameTab.pendingUrl && !isGameUrl(gameTab.pendingUrl))) {
    return { ok: false, error: 'The game tab is no longer active' };
  }

  // Chrome uses Cmd+9 for the last tab, even when the window has fewer than nine tabs.
  const lastIndex = tabs.length - 1;
  const target = tabs.find(tab => tab.index === (number === 9 ? lastIndex : number - 1));
  if (!target || target.id === id) return { ok: true, switched: false };

  await chrome.tabs.update(target.id, { active: true });
  return { ok: true, switched: true, targetTabId: target.id, tabPosition: target.index + 1 };
}

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.command === 'switch_game_tab') {
    switchGameTab(request.number, sender).then(sendResponse, error => {
      sendResponse({ ok: false, error: error.message });
    });
    return true;
  }
  if (request.command === 'log_tab_shortcut') {
    if (sender.tab && isGameUrl(sender.url)) {
      logTabShortcut({
        ...request.entry,
        tabId: sender.tab.id,
        windowId: sender.tab.windowId,
        frameId: sender.frameId,
        documentId: sender.documentId,
      });
    }
    sendResponse();
    return;
  }
  const changeVolume = request.command === 'set_game_volume';
  const stopSound = request.command === 'stop_game_sound';
  if (!changeVolume && !stopSound && request.command !== 'set_display_filter') return;
  const validValue = changeVolume
    ? Number.isFinite(request.volume) && request.volume >= 0 && request.volume <= 1 &&
      (request.readOnly === undefined || typeof request.readOnly === 'boolean')
    : stopSound || typeof request.enabled === 'boolean';
  if (!Number.isInteger(sender.tab?.id) || sender.tab.id < 0 ||
      !Number.isInteger(sender.frameId) || sender.frameId < 0 ||
      !isGameUrl(sender.url) || !validValue) {
    sendResponse({ ok: false, error: 'Invalid game control request' });
    return;
  }
  chrome.tabs.get(sender.tab.id, tab => {
    if (chrome.runtime.lastError) {
      sendResponse({ ok: false, error: chrome.runtime.lastError.message });
      return;
    }
    if (!isGameUrl(tab.url) || (tab.pendingUrl && !isGameUrl(tab.pendingUrl))) {
      sendResponse({ ok: false, error: 'Game controls are limited to game site tabs' });
      return;
    }
    const target = { tabId: sender.tab.id };
    if (sender.documentId) target.documentIds = [sender.documentId];
    else target.frameIds = [sender.frameId];
    if (changeVolume || stopSound) {
      chrome.scripting.executeScript({
        target,
        world: 'MAIN',
        func: stopSound ? stopClientSound : applyClientVolume,
        args: stopSound ? [] : [request.volume, request.readOnly === true],
      }, results => {
        const error = chrome.runtime.lastError?.message;
        sendResponse(error ? { ok: false, error } : results?.[0]?.result);
      });
      return;
    }
    const injection = { target, origin: 'USER', css: displayFilterCSS(sender.url) };
    const method = request.enabled ? 'insertCSS' : 'removeCSS';
    chrome.scripting[method](injection, () => {
      const error = chrome.runtime.lastError?.message;
      sendResponse(error ? { ok: false, error } : { ok: true });
    });
  });
  return true;
});
