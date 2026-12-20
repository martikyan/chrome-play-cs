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

  // Serialize writes so a slow storage callback cannot restore older slider values.
  let pendingSave = Promise.resolve();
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
    pendingSave = pendingSave.then(async () => {
      const currentSettings = await loadSettings();
      await saveSettings({ ...currentSettings, ...changes });
    }).catch(error => console.error('[CS Display] Could not save settings:', error));
    return pendingSave;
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
