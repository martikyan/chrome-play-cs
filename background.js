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

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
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
