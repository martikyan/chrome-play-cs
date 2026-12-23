const SETTINGS_STORAGE_KEY = 'play-cs-extension-settings';

const DEFAULT_POINTER_SIZE = 6;
const DEFAULT_POINTER_THICKNESS = 1;
const DEFAULT_POINTER_COLOR = '#8b0000';
const DISPLAY_DEFAULTS = Object.freeze({
  shadowDetail: 0,
  highlightDetail: 0,
  darkColorSeparation: 0,
  midtoneMuting: 0,
});
const DISPLAY_VISIBILITY_PRESET = Object.freeze({
  shadowDetail: 75,
  highlightDetail: 75,
  darkColorSeparation: 65,
  midtoneMuting: 15,
});

function normalizeDisplaySettings(settings = {}) {
  return Object.fromEntries(Object.entries(DISPLAY_DEFAULTS).map(([key, fallback]) => [
    key, Number.isFinite(settings?.[key]) ? Math.max(0, Math.min(100, settings[key])) : fallback,
  ]));
}
const DEFAULT_PLAYING_GAME_VOLUME = 70;
const DEFAULT_DEAD_GAME_VOLUME = 10;
const DEFAULT_KILL_SOUND_VOLUME = 100;
const DEFAULT_KILL_SOUND_ENABLED = true;
const DEFAULT_STOP_SOUND_AFTER_VIP_MESSAGE = true;

function normalizeVolume(value, fallback) {
  return Number.isFinite(value) ? Math.round(Math.max(0, Math.min(100, value))) : fallback;
}

function normalizeChatDenylist(entries) {
  if (!Array.isArray(entries)) return [];

  const names = new Map();
  for (const entry of entries) {
    if (typeof entry !== 'string') continue;
    const name = entry.trim();
    const key = name.toLowerCase();
    if (name && !names.has(key)) names.set(key, name);
  }
  return [...names.values()];
}

// These serve as the baseline templates for first-time loads
const BINDING_TEMPLATES = [
  { id: 'b43b62b64', name: 'Counter Terrorist Standard', sequence: 'b43b62b64', defaultKeys: '9' },
  { id: 'b42b62b64', name: 'Terrorist Standard', sequence: 'b42b62b64', defaultKeys: '0' },
  { id: 'b14b62b64', name: 'Deagle template', sequence: 'b14b62b64', defaultKeys: '=' },
  { id: 'b32b62b64b65', name: 'Quick template', sequence: 'b32b62b64b65', defaultKeys: '-' },
  { id: 'b64\\\\4', name: 'Grenade only', sequence: 'b64\\\\4', defaultKeys: '>' },
  { id: 'b7b8', name: 'Protection only', sequence: 'b7b8', defaultKeys: ']' },
];

function getDefaultSettings() {
  const bindings = {};
  for (const template of BINDING_TEMPLATES) {
    bindings[template.id] = template.defaultKeys;
  }
  return {
    pointerSize: DEFAULT_POINTER_SIZE,
    pointerThickness: DEFAULT_POINTER_THICKNESS,
    pointerColor: DEFAULT_POINTER_COLOR,
    ...DISPLAY_DEFAULTS,
    startupCommands: '',
    tabShortcutsEnabled: true,
    chatDenylist: [],
    playingGameVolume: DEFAULT_PLAYING_GAME_VOLUME,
    deadGameVolume: DEFAULT_DEAD_GAME_VOLUME,
    killSoundEnabled: DEFAULT_KILL_SOUND_ENABLED,
    stopSoundAfterVipMessage: DEFAULT_STOP_SOUND_AFTER_VIP_MESSAGE,
    killSoundVolume: DEFAULT_KILL_SOUND_VOLUME,
    bindings,
    templates: [...BINDING_TEMPLATES] 
  };
}

function splitCharacters(str) {
  return [...(str || '')];
}

function mergeSettings(stored) {
  const defaults = getDefaultSettings();
  if (!stored) return defaults;

  // Migration & Fallback: Ensure templates is always an array
  let templates = stored.templates;
  if (!Array.isArray(templates)) {
    const legacyCustom = Array.isArray(stored.customTemplates) ? stored.customTemplates : [];
    templates = [...BINDING_TEMPLATES, ...legacyCustom];
  }

  const bindings = {};
  if (stored.bindings) {
    for (const template of templates) {
      if (typeof stored.bindings[template.id] === 'string') {
        bindings[template.id] = stored.bindings[template.id];
      } else {
        bindings[template.id] = ''; 
      }
    }
  }

  const pointerSize = typeof stored.pointerSize === 'number' && stored.pointerSize >= 1 && stored.pointerSize <= 50
      ? stored.pointerSize
      : defaults.pointerSize;

  const pointerThickness = typeof stored.pointerThickness === 'number' && stored.pointerThickness >= 1 && stored.pointerThickness <= 10
      ? stored.pointerThickness
      : defaults.pointerThickness;
      
  const pointerColor = typeof stored.pointerColor === 'string'
      ? stored.pointerColor
      : defaults.pointerColor;

  const killSoundEnabled = typeof stored.killSoundEnabled === 'boolean'
      ? stored.killSoundEnabled
      : defaults.killSoundEnabled;

  return {
    pointerSize,
    pointerThickness,
    pointerColor,
    ...normalizeDisplaySettings(stored),
    startupCommands: typeof stored.startupCommands === 'string' ? stored.startupCommands : defaults.startupCommands,
    tabShortcutsEnabled: typeof stored.tabShortcutsEnabled === 'boolean'
      ? stored.tabShortcutsEnabled
      : defaults.tabShortcutsEnabled,
    chatDenylist: normalizeChatDenylist(stored.chatDenylist),
    playingGameVolume: normalizeVolume(stored.playingGameVolume, defaults.playingGameVolume),
    deadGameVolume: normalizeVolume(stored.deadGameVolume, defaults.deadGameVolume),
    killSoundEnabled,
    stopSoundAfterVipMessage: typeof stored.stopSoundAfterVipMessage === 'boolean'
      ? stored.stopSoundAfterVipMessage
      : defaults.stopSoundAfterVipMessage,
    killSoundVolume: normalizeVolume(stored.killSoundVolume, defaults.killSoundVolume),
    bindings,
    templates
  };
}

function loadSettings() {
  return new Promise((resolve, reject) => {
    chrome.storage.local.get(SETTINGS_STORAGE_KEY, (result) => {
      if (chrome.runtime.lastError) {
        reject(new Error(chrome.runtime.lastError.message));
        return;
      }
      resolve(mergeSettings(result[SETTINGS_STORAGE_KEY]));
    });
  });
}

function saveSettings(settings) {
  return new Promise((resolve, reject) => {
    chrome.storage.local.set({ [SETTINGS_STORAGE_KEY]: settings }, () => {
      if (chrome.runtime.lastError) reject(new Error(chrome.runtime.lastError.message));
      else resolve();
    });
  });
}
