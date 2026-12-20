# chrome-play-cs

A Chrome browser extension, that adds features to the game in at play-cs.com

## Features
- Better pointer with customization
- Kill sound. For that, you'll need to log in.
- Shortcuts to buy weapons quickly
- Display settings
- Cmd+1 through Cmd+8 switch to numbered tabs while the game has the mouse locked. Cmd+9 switches to the last tab.

---

## How to Install

Since this extension is currently not on the Chrome Web Store, you will need to install it manually using developer mode:

1. **Download the latest release:**
   Go to the [Releases page](https://github.com/martikyan/chrome-play-cs/releases) and download the latest version (usually as a `.zip` file).
2. **Extract the files:**
   Unzip the downloaded folder somewhere safe on your computer.
3. **Open Chrome Extensions:**
   In your Chrome browser, navigate to `chrome://extensions/`.
4. **Enable Developer Mode:**
   Toggle the **Developer mode** switch in the top-right corner of the page to **ON**.
5. **Load the extension:**
   Click the **Load unpacked** button in the top-left corner, select the extracted folder (the folder containing the `manifest.json` file), and click **Open**.
6. **Install the native helper:**
   From the extracted folder, run `scripts/install-native-host.sh`. The installer asks for the extension ID, builds the helper once, and registers it with Chrome. The ID is shown on the extension’s card at `chrome://extensions` when Developer mode is enabled.

The helper is required for key bindings. Its log is written to `~/Library/Logs/CSPlayNativeHost/service.log`. If physical keystrokes are blocked, grant the helper the accessibility/automation permission requested by the system, then reload the extension.

## Capture Cmd+number diagnostics in Chrome

1. Reload the unpacked extension at `chrome://extensions`, then click **service worker** on its card. In the worker's DevTools Console, filter for `[CS Tab Shortcuts]` and keep it open.
2. Put the game in tab 1 and open two more tabs in the same window. Refresh the game tab so the diagnostics load.
3. Click into the game until the mouse is locked. Try Cmd+2 and Cmd+3. If a shortcut switches away, return to the game and click back in before trying the next one. To test Cmd+1 from the game, move the game tab to position 2, then click back into it to lock the mouse.
4. Press Esc to release the mouse and repeat as a baseline. Copy the filtered worker console output and include which shortcuts switched tabs.

---

## How to Update

To get the latest features and bug fixes, you will need to update the extension manually:

1. **Download the new version:**
   Check the [Releases page](https://github.com/martikyan/chrome-play-cs/releases) and download the latest release `.zip`.
2. **Replace the files:**
   Extract the new files, replacing the contents of your old extension folder.
3. **Reload the extension:**
   Go to `chrome://extensions/` and click the **Update** button at the top, or click the **Reload** (circular arrow) icon on the **chrome-play-cs** card to apply the changes.
4. **Verify the update:**
   Check the version number shown on your `chrome://extensions/` page for **chrome-play-cs**. 
   > ⚠️ **Note:** Always make sure the version displayed in Chrome matches the version of the release you just downloaded from the [Releases page](https://github.com/martikyan/chrome-play-cs/releases) to confirm the update applied successfully.
