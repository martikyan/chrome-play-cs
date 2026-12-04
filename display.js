// Keep this ID in sync with displayFilterCSS() in background.js.
const DISPLAY_FILTER_ID = 'cs-play-visibility-v2';
const DISPLAY_SVG_NS = 'http://www.w3.org/2000/svg';

function visibilityToneTable(settings) {
  const { shadowDetail, highlightDetail } = normalizeDisplaySettings(settings);
  return Array.from({ length: 257 }, (_, i) => {
    const x = i / 256;
    // End slopes increase while the middle gives up contrast. Even at 100%,
    // the slope stays positive: no reversed shades or clipped endpoints.
    return x <= 0.5
      ? x + 2 * shadowDetail / 100 * x * (1 - 2 * x) ** 2
      : x - 2 * highlightDetail / 100 * (1 - x) * (2 * x - 1) ** 2;
  });
}

function darkColorMatrix(amount) {
  const a = normalizeDisplaySettings({ darkColorSeparation: amount }).darkColorSeparation / 100;
  // Preserve neutral grays. Deep blues gain some green for visibility, while
  // greens gain a little red and lose blue, separating navy from dark green.
  return [
    1 - 0.15 * a, 0.15 * a, 0, 0, 0,
    -0.35 * a, 1 + 0.10 * a, 0.25 * a, 0, 0,
    0, -0.25 * a, 1 + 0.25 * a, 0, 0,
    0, 0, 0, 1, 0,
  ];
}

function visibilityMaskTable(kind, amount = 100) {
  return Array.from({ length: 257 }, (_, i) => {
    const x = i / 256;
    if (kind === 'shadows') {
      const t = Math.max(0, Math.min(1, (x - 0.12) / 0.28));
      return 1 - t * t * (3 - 2 * t);
    }
    const middle = Math.max(0, 1 - ((x - 0.5) / 0.35) ** 2);
    return amount / 100 * middle ** 2;
  });
}

function visibilityElement(name, attributes = {}, children = []) {
  const element = document.createElementNS(DISPLAY_SVG_NS, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  element.append(...children);
  return element;
}

function visibilityMask(name, table) {
  return [
    visibilityElement('feColorMatrix', {
      in: 'SourceGraphic', type: 'matrix', result: `${name}-luma`,
      values: '0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0.2126 0.7152 0.0722 0 0',
    }),
    visibilityElement('feComponentTransfer', { in: `${name}-luma`, result: name }, [
      visibilityElement('feFuncA', { type: 'table', tableValues: table.join(' ') }),
    ]),
  ];
}

function visibilityBlend(original, adjusted, mask, result) {
  // Complementary masks sum to the original alpha, including translucent pixels.
  return [
    visibilityElement('feComposite', { in: adjusted, in2: mask, operator: 'in', result: `${result}-adjusted` }),
    visibilityElement('feComposite', { in: original, in2: mask, operator: 'out', result: `${result}-original` }),
    visibilityElement('feComposite', { in: `${result}-adjusted`, in2: `${result}-original`,
      operator: 'arithmetic', k2: '1', k3: '1', result }),
  ];
}

function visibilityPrimitives(settings) {
  const values = normalizeDisplaySettings(settings);
  const tableValues = visibilityToneTable(values).join(' ');
  const primitives = [visibilityElement('feComponentTransfer', { in: 'SourceGraphic', result: 'tones' },
    ['R', 'G', 'B'].map(channel => visibilityElement(`feFunc${channel}`, { type: 'table', tableValues })))];
  let result = 'tones';
  if (values.darkColorSeparation > 0) {
    primitives.push(
      visibilityElement('feColorMatrix', { in: result, type: 'matrix',
        values: darkColorMatrix(values.darkColorSeparation).join(' '), result: 'separated' }),
      ...visibilityMask('shadows', visibilityMaskTable('shadows')),
      ...visibilityBlend(result, 'separated', 'shadows', 'shadow-colors'),
    );
    result = 'shadow-colors';
  }
  if (values.midtoneMuting > 0) {
    primitives.push(
      visibilityElement('feColorMatrix', { in: result, type: 'saturate', values: '0', result: 'gray' }),
      ...visibilityMask('middle', visibilityMaskTable('middle', values.midtoneMuting)),
      ...visibilityBlend(result, 'gray', 'middle', 'muted'),
    );
  }
  return primitives;
}

let visibilitySvg = null;
let visibilityFilter = null;
let visibilityDesired = false;
let visibilityCSSActive = false;
let visibilityUpdate = Promise.resolve();
let visibilitySignature = '';

function applyDisplayFilters(settings) {
  const values = normalizeDisplaySettings(settings);
  const signature = JSON.stringify(values);
  if (signature === visibilitySignature && visibilityDesired === visibilityCSSActive) return visibilityUpdate;
  visibilitySignature = signature;
  visibilityDesired = Object.values(values).some(value => value > 0);

  if (visibilityDesired) {
    if (!visibilitySvg) {
      visibilitySvg = visibilityElement('svg', { width: '0', height: '0', 'aria-hidden': 'true' });
      visibilityFilter = visibilityElement('filter', {
        id: DISPLAY_FILTER_ID, 'color-interpolation-filters': 'sRGB',
        x: '0%', y: '0%', width: '100%', height: '100%',
      });
      visibilitySvg.append(visibilityElement('defs', {}, [visibilityFilter]));
      document.documentElement.append(visibilitySvg);
    }
    // Keep the referenced filter node stable so Chrome invalidates its output.
    visibilityFilter.replaceChildren(...visibilityPrimitives(values));
  }

  // Insert/remove one USER stylesheet through the background script. The game
  // cannot override it with inline `filter: none !important`. No style watcher,
  // frame capture, polling, or repeated CSS injection is needed.
  visibilityUpdate = visibilityUpdate.then(async () => {
    const enabled = visibilityDesired;
    if (enabled !== visibilityCSSActive) {
      await new Promise((resolve, reject) => {
        chrome.runtime.sendMessage({ command: 'set_display_filter', enabled }, response => {
          const error = chrome.runtime.lastError?.message || (!response?.ok && response?.error) ||
            (!response?.ok && 'No response from the extension background script');
          if (error) reject(new Error(error));
          else resolve();
        });
      });
      visibilityCSSActive = enabled;
      console.log('[CS Display v2] Document/fullscreen filter', enabled ? 'enabled' : 'disabled', { url: document.URL });
    }
    if (!enabled && !visibilityDesired) {
      visibilitySvg?.remove();
      visibilitySvg = null;
      visibilityFilter = null;
    }
  }).catch(error => {
    // Allow the next update to retry after an extension reload/permission fix.
    console.error('[CS Display v2] Could not apply display controls. Reload the extension and refresh this tab.', error);
  });
  return visibilityUpdate;
}
