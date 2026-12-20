const sizeInput = document.getElementById('popup-size');
const sizeVal = document.getElementById('size-val');
const thicknessInput = document.getElementById('popup-thickness');
const thicknessVal = document.getElementById('thickness-val');
const colorInput = document.getElementById('popup-color');
const bindingsContainer = document.getElementById('bindings-container');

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

const customNameInput = document.getElementById('custom-name');
const customSequenceInput = document.getElementById('custom-sequence');
const customTriggerInput = document.getElementById('custom-trigger');
const addBindingBtn = document.getElementById('add-binding-btn');
const helperStatus = document.getElementById('helper-status');

function updateHelperStatus() {
  chrome.runtime.sendMessage({ command: 'status' }, (response) => {
    if (chrome.runtime.lastError || !response?.ok) {
      helperStatus.className = 'helper-status error';
      helperStatus.textContent = 'Native helper unavailable. Run scripts/install-native-host.sh, then reload the extension.';
      return;
    }
    helperStatus.className = 'helper-status ok';
    helperStatus.textContent = 'Native helper connected.';
  });
}

async function renderBindings() {
  bindingsContainer.innerHTML = '';
  const settings = await loadSettings();

  settings.templates.forEach((template, index) => {
    const group = document.createElement('div');
    group.className = 'control-group';

    const labelRow = document.createElement('div');
    labelRow.className = 'control-label';
    const label = document.createElement('label');
    label.textContent = template.name;
    label.htmlFor = `binding-trigger-${index}`;

    const help = document.createElement('p');
    help.id = `binding-help-${index}`;
    help.className = 'feature-help';
    help.hidden = true;
    help.textContent = `Runs ${template.sequence} when you press its assigned key.`;

    const infoButton = document.createElement('button');
    infoButton.className = 'info-button';
    infoButton.type = 'button';
    infoButton.setAttribute('aria-label', `About ${template.name}`);
    infoButton.setAttribute('aria-controls', help.id);
    infoButton.setAttribute('aria-expanded', 'false');
    const icon = document.createElement('span');
    icon.textContent = 'i';
    icon.setAttribute('aria-hidden', 'true');
    infoButton.append(icon);
    labelRow.append(label, infoButton);

    // Row wrapper for input and delete button
    const row = document.createElement('div');
    row.className = 'binding-row';

    const input = document.createElement('input');
    input.type = 'text';
    input.id = label.htmlFor;
    input.setAttribute('aria-describedby', help.id);
    input.value = settings.bindings[template.id] || '';
    input.placeholder = 'No binding...';
    
    // Save key trigger updates on typing
    input.addEventListener('input', async (e) => {
      const currentSettings = await loadSettings();
      currentSettings.bindings[template.id] = e.target.value;
      await saveSettings(currentSettings);
    });

    // Delete Button
    const delBtn = document.createElement('button');
    delBtn.className = 'del-btn';
    delBtn.textContent = 'X';
    delBtn.title = 'Delete this binding';
    
    delBtn.addEventListener('click', async () => {
      const currentSettings = await loadSettings();
      // Remove from the templates array
      currentSettings.templates = currentSettings.templates.filter(t => t.id !== template.id);
      // Remove from bindings dictionary
      delete currentSettings.bindings[template.id];
      await saveSettings(currentSettings);
      await renderBindings();
    });

    row.appendChild(input);
    row.appendChild(delBtn);
    group.append(labelRow, row, help);
    bindingsContainer.appendChild(group);
  });
}

async function initPopup() {
  updateHelperStatus();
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

  await renderBindings();

  addBindingBtn.addEventListener('click', async () => {
    const name = customNameInput.value.trim();
    const sequence = customSequenceInput.value.trim();
    const trigger = customTriggerInput.value.trim();

    if (!name || !sequence) {
      alert('Please fill out both Name and Sequence.');
      return;
    }

    const currentSettings = await loadSettings();
    const uniqueId = 'custom_' + Date.now();

    currentSettings.templates.push({
      id: uniqueId,
      name: name,
      sequence: sequence
    });

    currentSettings.bindings[uniqueId] = trigger;

    await saveSettings(currentSettings);

    customNameInput.value = '';
    customSequenceInput.value = '';
    customTriggerInput.value = '';

    await renderBindings();
  });
}

document.addEventListener('click', event => {
  const button = event.target.closest('.info-button');
  if (!button) return;

  const help = document.getElementById(button.getAttribute('aria-controls'));
  help.hidden = !help.hidden;
  button.setAttribute('aria-expanded', String(!help.hidden));
});

document.addEventListener('DOMContentLoaded', initPopup);
