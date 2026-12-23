const sizeInput = document.getElementById('popup-size');
const sizeVal = document.getElementById('size-val');
const thicknessInput = document.getElementById('popup-thickness');
const thicknessVal = document.getElementById('thickness-val');
const colorInput = document.getElementById('popup-color');

const displayControls = Object.keys(DISPLAY_DEFAULTS).map(key => ({
  key,
  input: document.getElementById(`popup-${key}`),
  value: document.getElementById(`${key}-val`),
}));
const startupCommandsInput = document.getElementById('popup-startup-commands');
const tabShortcutsInput = document.getElementById('popup-tab-shortcuts');
const chatDenylistForm = document.getElementById('chat-denylist-form');
const chatDenylistInput = document.getElementById('popup-chat-denylist-name');
const chatDenylistList = document.getElementById('chat-denylist');
const chatDenylistError = document.getElementById('chat-denylist-error');
const killSoundInput = document.getElementById('popup-kill-sound');
const stopSoundAfterVipMessageInput = document.getElementById('popup-stop-sound-after-vip-message');
const volumeControls = [
  { key: 'playingGameVolume', id: 'playing-game-volume' },
  { key: 'deadGameVolume', id: 'dead-game-volume' },
  { key: 'killSoundVolume', id: 'kill-sound-volume' },
].map(({ key, id }) => ({
  key,
  input: document.getElementById(`popup-${id}`),
  value: document.getElementById(`${id}-val`),
}));

async function initPopup() {
  const settings = await loadSettings();

  sizeInput.value = settings.pointerSize;
  sizeVal.textContent = settings.pointerSize;

  thicknessInput.value = settings.pointerThickness;
  thicknessVal.textContent = settings.pointerThickness;

  colorInput.value = settings.pointerColor;

  const renderDisplayControls = (values) => {
    for (const control of displayControls) {
      control.input.value = values[control.key];
      control.value.textContent = values[control.key];
    }
  };
  renderDisplayControls(settings);

  startupCommandsInput.value = settings.startupCommands;
  tabShortcutsInput.checked = settings.tabShortcutsEnabled;
  killSoundInput.checked = settings.killSoundEnabled;
  stopSoundAfterVipMessageInput.checked = settings.stopSoundAfterVipMessage;
  for (const control of volumeControls) {
    control.input.value = settings[control.key];
    control.value.textContent = settings[control.key];
  }

  // Serialize writes so each change is applied to the latest saved settings.
  let pendingSave = Promise.resolve();
  const queueSettingsUpdate = (update) => {
    const save = pendingSave.then(async () => {
      const currentSettings = await loadSettings();
      const updatedSettings = { ...currentSettings, ...update(currentSettings) };
      await saveSettings(updatedSettings);
      return updatedSettings;
    });
    pendingSave = save.catch(error => console.error('[CS Macro] Could not save settings:', error));
    return save;
  };

  const updateChatDenylist = async (update) => {
    chatDenylistError.hidden = true;
    try {
      const updated = await queueSettingsUpdate(current => ({
        chatDenylist: update(current.chatDenylist),
      }));
      renderChatDenylist(updated.chatDenylist);
      return true;
    } catch {
      chatDenylistError.hidden = false;
      return false;
    }
  };

  function renderChatDenylist(entries) {
    chatDenylistList.replaceChildren();
    for (const name of entries) {
      const item = document.createElement('li');
      item.className = 'chat-denylist-item';
      const label = document.createElement('span');
      label.textContent = name;
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'add-btn';
      remove.textContent = 'Remove';
      remove.setAttribute('aria-label', `Remove ${name} from the chat denylist`);
      remove.addEventListener('click', () => {
        void updateChatDenylist(current => current.filter(entry => entry !== name));
      });
      item.append(label, remove);
      chatDenylistList.append(item);
    }
  }

  renderChatDenylist(settings.chatDenylist);
  chatDenylistForm.addEventListener('submit', async event => {
    event.preventDefault();
    const value = chatDenylistInput.value;
    const name = value.trim();
    if (!name) return;

    const saved = await updateChatDenylist(current => normalizeChatDenylist([...current, name]));
    if (saved && chatDenylistInput.value === value) chatDenylistInput.value = '';
  });

  const updateSettings = () => {
    const changes = {
      pointerSize: Number(sizeInput.value),
      pointerThickness: Number(thicknessInput.value),
      pointerColor: colorInput.value,
      startupCommands: startupCommandsInput.value,
      tabShortcutsEnabled: tabShortcutsInput.checked,
      killSoundEnabled: killSoundInput.checked,
      stopSoundAfterVipMessage: stopSoundAfterVipMessageInput.checked,
      ...Object.fromEntries(volumeControls.map(({ key, input }) => [key, Number(input.value)])),
      ...Object.fromEntries(displayControls.map(({ key, input }) => [key, Number(input.value)])),
    };
    sizeVal.textContent = changes.pointerSize;
    thicknessVal.textContent = changes.pointerThickness;
    for (const control of displayControls) control.value.textContent = changes[control.key];
    for (const control of volumeControls) control.value.textContent = changes[control.key];
    void queueSettingsUpdate(() => changes);
  };

  sizeInput.addEventListener('input', updateSettings);
  thicknessInput.addEventListener('input', updateSettings);
  colorInput.addEventListener('input', updateSettings);
  
  for (const control of displayControls) control.input.addEventListener('input', updateSettings);
  document.getElementById('visibility-preset').addEventListener('click', () => {
    renderDisplayControls(DISPLAY_VISIBILITY_PRESET);
    void updateSettings();
  });
  document.getElementById('reset-display').addEventListener('click', () => {
    renderDisplayControls(DISPLAY_DEFAULTS);
    void updateSettings();
  });
  startupCommandsInput.addEventListener('input', updateSettings);
  tabShortcutsInput.addEventListener('change', updateSettings);
  for (const control of volumeControls) control.input.addEventListener('input', updateSettings);
  killSoundInput.addEventListener('change', updateSettings);
  stopSoundAfterVipMessageInput.addEventListener('change', updateSettings);

}

document.addEventListener('click', event => {
  const button = event.target.closest('.info-button');
  if (!button) return;

  const help = document.getElementById(button.getAttribute('aria-controls'));
  help.hidden = !help.hidden;
  button.setAttribute('aria-expanded', String(!help.hidden));
});

document.addEventListener('DOMContentLoaded', initPopup);
