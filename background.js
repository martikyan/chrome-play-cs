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

chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  if (request.command === 'set_display_filter') {
    if (!Number.isInteger(sender.tab?.id) || sender.tab.id < 0 ||
        !Number.isInteger(sender.frameId) || sender.frameId < 0 ||
        !isGameUrl(sender.url) || typeof request.enabled !== 'boolean') {
      sendResponse({ ok: false, error: 'Invalid display filter request' });
      return;
    }
    chrome.tabs.get(sender.tab.id, tab => {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }
      if (!isGameUrl(tab.url) || (tab.pendingUrl && !isGameUrl(tab.pendingUrl))) {
        sendResponse({ ok: false, error: 'Display controls are limited to game site tabs' });
        return;
      }
      const target = { tabId: sender.tab.id };
      if (sender.documentId) target.documentIds = [sender.documentId];
      else target.frameIds = [sender.frameId];
      const injection = { target, origin: 'USER', css: displayFilterCSS(sender.url) };
      const method = request.enabled ? 'insertCSS' : 'removeCSS';
      chrome.scripting[method](injection, () => {
        const error = chrome.runtime.lastError?.message;
        sendResponse(error ? { ok: false, error } : { ok: true });
      });
    });
    return true;
  }
  if (request.command === 'set_tab_muted') {
    if (!Number.isInteger(sender.tab?.id) || sender.tab.id < 0) {
      sendResponse({ ok: false, error: 'No tab ID available' });
      return;
    }

    if (!isGameUrl(sender.url)) {
      sendResponse({ ok: false, error: 'Tab audio control is limited to game pages' });
      return;
    }

    if (typeof request.muted !== 'boolean') {
      sendResponse({ ok: false, error: 'Invalid mute state' });
      return;
    }

    // Read the live tab rather than relying on a frame's cached mute state or
    // the tab snapshot supplied with the message.
    chrome.tabs.get(sender.tab.id, (tab) => {
      if (chrome.runtime.lastError) {
        sendResponse({ ok: false, error: chrome.runtime.lastError.message });
        return;
      }

      // Embedded game frames must never control unrelated top-level pages.
      if (!isGameUrl(tab.url) || (tab.pendingUrl && !isGameUrl(tab.pendingUrl))) {
        sendResponse({ ok: false, error: 'Tab audio control is limited to game pages' });
        return;
      }

      if (tab.mutedInfo?.muted === request.muted) {
        sendResponse({ ok: true });
        return;
      }

      chrome.tabs.update(sender.tab.id, { muted: request.muted }, () => {
        if (chrome.runtime.lastError) {
          sendResponse({ ok: false, error: chrome.runtime.lastError.message });
        } else {
          sendResponse({ ok: true });
        }
      });
    });

    return true; // Keep the message channel open for the async response
  }
});
