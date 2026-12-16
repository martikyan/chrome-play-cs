function sendNativeCommand(command, payload = {}) {
  return new Promise((resolve) => {
    return; // todo: temporarily disable native commands
  });
}

function BindKeys(triggerKey, sequenceStr) {
  const handler = (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA') return;

    if (e.isTrusted && e.key === triggerKey) {
      e.preventDefault();
      void sendNativeCommand('type', { text: sequenceStr });
    }
  };

  document.addEventListener('keydown', handler);
  return handler;
}

const USERNAME_STORAGE_KEY = 'play-cs-extension-username';

let playerUsername = null;
const activeBindingHandlers = [];
let crosshairContainer = null;
let startupCommandText = null;
let pendingStartupCommands = null;
let deadGameVolume = DEFAULT_DEAD_GAME_VOLUME;
let killSoundEnabled = true;
let stopSoundAfterVipMessage = false;
let gameAudioAvailableSince = null;
let notPlayingSince = null;
let appliedDeadVolume = null;
let normalGameVolume = null;
let gameVolumePending = false;
let retryGameVolumeAfter = 0;

const GAME_AUDIO_READY_DELAY_MS = 1000;
const SOUND_LOWER_DELAY_MS = 2000;
const DEFAULT_PLAYING_GAME_VOLUME = 0.7;

function clearBindings() {
  for (const handler of activeBindingHandlers) {
    document.removeEventListener('keydown', handler);
  }
  activeBindingHandlers.length = 0;
}

function applyBindings(settings) {
  clearBindings();

  const templates = settings.templates || [];

  for (const template of templates) {
    const keys = splitCharacters(settings.bindings[template.id]);
    for (const key of keys) {
      if (key) {
        activeBindingHandlers.push(BindKeys(key, template.sequence));
      }
    }
  }

  console.log(`[CS Macro] Applied ${activeBindingHandlers.length} key binding(s).`);
}

function applyPointerStyle(settings) {
  if (!crosshairContainer) return;

  const hLine = crosshairContainer.querySelector('[data-crosshair="h"]');
  const vLine = crosshairContainer.querySelector('[data-crosshair="v"]');
  if (!hLine || !vLine) return;

  // Set the main size (length of lines)
  hLine.style.width = `${settings.pointerSize}px`;
  vLine.style.height = `${settings.pointerSize}px`;

  // Set the thickness (opposite dimension)
  hLine.style.height = `${settings.pointerThickness}px`;
  vLine.style.width = `${settings.pointerThickness}px`;

  // Set the color
  hLine.style.backgroundColor = settings.pointerColor;
  vLine.style.backgroundColor = settings.pointerColor;
}

function applySettings(settings) {
  applyBindings(settings);
  applyPointerStyle(settings);
  applyDisplayFilters(settings);
  startupCommandText = settings.startupCommands;
  deadGameVolume = settings.deadGameVolume;
  killSoundEnabled = settings.killSoundEnabled;
  stopSoundAfterVipMessage = settings.stopSoundAfterVipMessage;
  killSound.volume = settings.killSoundVolume / 100;
  updateGameState();
}

function createCenterPointer() {
  crosshairContainer = document.createElement('div');

  // Paint above the document and fullscreen filters to preserve the chosen color.
  crosshairContainer.popover = 'manual';
  crosshairContainer.setAttribute('aria-hidden', 'true');
  crosshairContainer.style.position = 'fixed';
  crosshairContainer.style.inset = 'auto';
  crosshairContainer.style.top = '50%';
  crosshairContainer.style.left = '50%';
  crosshairContainer.style.width = '0';
  crosshairContainer.style.height = '0';
  crosshairContainer.style.margin = '0';
  crosshairContainer.style.padding = '0';
  crosshairContainer.style.border = '0';
  crosshairContainer.style.background = 'transparent';
  crosshairContainer.style.overflow = 'visible';
  crosshairContainer.style.pointerEvents = 'none';
  crosshairContainer.style.opacity = '0.9';

  const hLine = document.createElement('div');
  hLine.dataset.crosshair = 'h';
  hLine.style.position = 'absolute';
  hLine.style.top = '50%';
  hLine.style.left = '50%';
  hLine.style.transform = 'translate(-50%, -50%)';

  const vLine = document.createElement('div');
  vLine.dataset.crosshair = 'v';
  vLine.style.position = 'absolute';
  vLine.style.top = '50%';
  vLine.style.left = '50%';
  vLine.style.transform = 'translate(-50%, -50%)';

  crosshairContainer.appendChild(hLine);
  crosshairContainer.appendChild(vLine);
  document.body.appendChild(crosshairContainer);

  document.addEventListener('fullscreenchange', () => {
    // Reopen the pointer above the new fullscreen element in the top layer.
    crosshairContainer.hidePopover();
    updateCrosshairVisibility(isGameAvailable());
  });

  console.log('[CS Macro] Center pointer injected.');
}

function parseUsernameFromTopbarButton(button) {
  const clone = button.cloneNode(true);
  clone.querySelectorAll('i').forEach((icon) => icon.remove());
  return clone.textContent.trim();
}

function setPlayerUsername(username) {
  if (!username || username === playerUsername) return;
  playerUsername = username;
  chrome.storage.local.set({ [USERNAME_STORAGE_KEY]: username });
  console.log(`[CS Macro] Player username set to: "${username}"`);
}

function detectPlayerUsername() {
  const button = document.querySelector('#topbar-user > button');
  if (!button) return false;

  const username = parseUsernameFromTopbarButton(button);
  if (username) {
    setPlayerUsername(username);
    return true;
  }
  return false;
}

function loadStoredUsername() {
  return new Promise((resolve) => {
    chrome.storage.local.get(USERNAME_STORAGE_KEY, (result) => {
      const username = result[USERNAME_STORAGE_KEY];
      if (username) {
        playerUsername = username;
        console.log(`[CS Macro] Restored player username from storage: "${username}"`);
      }
      resolve(username ?? null);
    });
  });
}

console.log('CS Macro Extension Loaded');

async function initExtension() {
  await loadStoredUsername();
  createCenterPointer();
  const settings = await loadSettings();
  applySettings(settings);
  // Open the native port before a player presses a macro key. This keeps the
  // first physical dispatch off the cold-start path.
  void sendNativeCommand('status');
}

initExtension().catch(error => console.error('[CS Macro] Could not initialize extension:', error));

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName !== 'local' || !changes[SETTINGS_STORAGE_KEY]) return;
  applySettings(mergeSettings(changes[SETTINGS_STORAGE_KEY].newValue));
});

const soundUrl = chrome.runtime.getURL('nintendo_switch.mp3');
console.log('[CS Macro] Sound URL resolved to:', soundUrl);
const killSound = new Audio(soundUrl);

function isPlaying() {
  const healthElements = document.querySelectorAll(
    '.hud-health, #hud-health, .player-health, #player-health'
  );

  return [...healthElements].some((element) => {
    const style = getComputedStyle(element);
    const isVisible = style.display !== 'none' &&
      style.visibility !== 'hidden' &&
      Number(style.opacity) !== 0 &&
      element.getClientRects().length > 0;
    const healthMatch = element.textContent.match(/-?\d+/);

    return isVisible && healthMatch !== null && Number(healthMatch[0]) > 0;
  });
}

function isGameAvailable() {
  const hudContainer = document.querySelector('.hud-container');
  const healthElement = document.querySelector(
    '.hud-health, #hud-health, .player-health, #player-health'
  );

  if (!hudContainer || !healthElement) return false;

  const style = getComputedStyle(hudContainer);
  return style.display !== 'none' &&
    style.visibility !== 'hidden' &&
    Number(style.opacity) !== 0 &&
    hudContainer.getClientRects().length > 0;
}

function updateCrosshairVisibility(gameAvailable) {
  if (!crosshairContainer) return;

  if (gameAvailable && document.fullscreenElement?.tagName !== 'IFRAME') {
    crosshairContainer.showPopover();
  } else {
    crosshairContainer.hidePopover();
  }
}

function updateGameState() {
  const gameAvailable = isGameAvailable();
  updateCrosshairVisibility(gameAvailable);
  const gameStillLoaded = gameAudioAvailableSince !== null &&
    document.querySelector('.hud-container, .hud-message-input, canvas');
  if (!gameAvailable && !gameStillLoaded) {
    gameAudioAvailableSince = null;
    notPlayingSince = null;
    return;
  }

  const now = Date.now();
  gameAudioAvailableSince ??= now;
  if (startupCommandText === null || now - gameAudioAvailableSince < GAME_AUDIO_READY_DELAY_MS) return;

  pendingStartupCommands ??= splitStartupCommands(startupCommandText);
  while (pendingStartupCommands.length > 0) {
    if (!submitGameCommand(pendingStartupCommands[0])) break;
    pendingStartupCommands.shift();
  }

  const restoreVolume = gameAvailable && isPlaying();
  if (restoreVolume) {
    notPlayingSince = null;
    if (appliedDeadVolume === null) return;
  } else {
    notPlayingSince ??= now;
    if (now - notPlayingSince < SOUND_LOWER_DELAY_MS || appliedDeadVolume === deadGameVolume / 100) return;
  }

  if (!gameVolumePending && now >= retryGameVolumeAfter) {
    const volume = restoreVolume ? normalGameVolume : deadGameVolume / 100;
    void setGameVolume(volume, restoreVolume);
  }
}

async function setGameVolume(volume, restoring) {
  gameVolumePending = true;
  try {
    const previousVolume = !restoring && normalGameVolume === null
      ? (await requestClientVolume(volume, true))?.configuredVolume
      : normalGameVolume;
    const chatHandled = submitGameCommand('volume ' + volume, true);
    const response = chatHandled ? null : await requestClientVolume(volume, false);
    if (!chatHandled && response?.applied !== true) {
      retryGameVolumeAfter = Date.now() + GAME_AUDIO_READY_DELAY_MS;
      return;
    }

    if (restoring) {
      appliedDeadVolume = null;
      normalGameVolume = null;
    } else {
      normalGameVolume ??= previousVolume ?? response?.configuredVolume ?? DEFAULT_PLAYING_GAME_VOLUME;
      appliedDeadVolume = volume;
    }
  } finally {
    gameVolumePending = false;
  }
}

async function requestClientVolume(volume, readOnly) {
  try {
    return await chrome.runtime.sendMessage({ command: 'set_game_volume', volume, readOnly });
  } catch {
    return null;
  }
}

function splitStartupCommands(text) {
  const commands = [];
  let start = 0;
  let quoted = false;

  for (let index = 0; index < text.length; index++) {
    const character = text[index];
    if (character === '\\' && quoted) {
      index++;
    } else if (character === '"') {
      quoted = !quoted;
    } else if (!quoted && character === ';') {
      commands.push(text.slice(start, index).trim());
      start = index + 1;
    }
  }

  commands.push(text.slice(start).trim());
  return commands.filter(Boolean);
}

function submitGameCommand(command, requireHandled = false) {
  const input = document.querySelector('.hud-message-input input');
  const form = input?.form;
  if (!form || input.value !== '' || document.activeElement === input) return false;

  // Play-CS handles semicolon-prefixed commands in its HUD chat submit listener.
  const value = ';' + command;
  input.value = value;
  try {
    const handled = !form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    return handled || !requireHandled;
  } finally {
    if (input.value === value) input.value = '';
  }
}

const gameStateInterval = setInterval(() => {
  if (chrome.runtime?.id) updateGameState();
  else clearInterval(gameStateInterval);
}, 250);

async function requestStopSound() {
  try {
    await chrome.runtime.sendMessage({ command: 'stop_game_sound' });
  } catch (error) {
    console.warn('[CS Macro] Could not send stopsound:', error);
  }
}

function observeHudAudio() {
  const deathSelector = '.hud-deaths .hud-death';
  const chatSelector = '.hud-chat-messages .hud-chat-message';
  const rowSelector = `${deathSelector}, ${chatSelector}`;
  const checkedKillers = new WeakSet(document.querySelectorAll(deathSelector));
  const checkedMessages = new WeakSet([...document.querySelectorAll(chatSelector)]
    .filter(row => row.querySelector('.hud-chat-message-text')?.textContent.trim()));

  const observer = new MutationObserver(mutations => {
    const rows = new Set();
    for (const mutation of mutations) {
      const target = mutation.target.nodeType === Node.ELEMENT_NODE
        ? mutation.target
        : mutation.target.parentElement;
      const targetRow = target?.closest(rowSelector);
      if (targetRow) rows.add(targetRow);
      for (const node of mutation.addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        if (node.matches(rowSelector)) rows.add(node);
        for (const row of node.querySelectorAll(rowSelector)) rows.add(row);
      }
    }

    for (const row of rows) {
      if (row.matches(deathSelector)) {
        const killer = row.querySelector('.hud-death-killer')?.textContent.trim();
        if (killer && !checkedKillers.has(row)) {
          checkedKillers.add(row);
          if (killSoundEnabled && playerUsername && killer.toLowerCase().includes(playerUsername.toLowerCase())) {
            killSound.play().catch(error => console.error('[CS Macro] Kill sound playback failed:', error));
          }
        }
      } else if (row.matches(chatSelector) && !checkedMessages.has(row)) {
        const message = row.querySelector('.hud-chat-message-text')?.textContent
          .trim().replace(/^:\s*/, '').replace(/;$/, '').trimEnd();
        if (!message) continue;
        checkedMessages.add(row);
        if (stopSoundAfterVipMessage && STOP_SOUND_CHAT_MESSAGES.has(message) && !submitGameCommand('stopsound', true)) {
          void requestStopSound();
        }
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

observeHudAudio();

console.log('[CS Macro] Initializing player username detection...');

if (!detectPlayerUsername()) {
  let usernameAttempts = 0;
  const waitForTopbarUser = setInterval(() => {
    usernameAttempts++;
    if (detectPlayerUsername()) {
      console.log(`[CS Macro] Found topbar username after ${usernameAttempts} attempt(s).`);
      clearInterval(waitForTopbarUser);
      return;
    }

    if (usernameAttempts % 5 === 0) {
      console.log(`[CS Macro] Still looking for #topbar-user > button... (Attempt ${usernameAttempts})`);
    }

    if (usernameAttempts > 60) {
      console.warn('[CS Macro] Timed out waiting for topbar username. Kill sound will not match until detected.');
      clearInterval(waitForTopbarUser);
    }
  }, 1000);
}
