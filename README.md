# Event Recording

Chrome extension that lets you pick click areas on a page and auto-click them on an interval.

## Features

- **Pick area** — click anywhere on the page to save a click point
- **Multiple points** — cycle through points or always hit the first one
- **Interval control** — set delay between clicks (ms)
- **Repeat count** — stop after N clicks, or run until you stop
- **Visual markers** — numbered dots show saved points
- **Per-page memory** — points are stored per page URL path

## Install (developer mode)

1. Open Chrome and go to `chrome://extensions`
2. Turn on **Developer mode** (top right)
3. Click **Load unpacked**
4. Select this folder: `c:\projects\event_recording`
5. Pin **Event Recording** from the extensions menu

## How to use

1. Open the page you want to auto-click
2. Click the extension icon
3. Click **Pick area**, then click on the page where clicks should happen
4. Press **Esc** when finished picking
5. Set **Interval** (e.g. `1000` = every 1 second)
6. Optionally set **Repeat count** (`0` = until stopped)
7. Click **Start** — press **Esc** or open the popup and click **Stop** to end

## Notes

- Auto-click uses the Chrome debugger API so clicks are **trusted** (sites that ignore fake `dispatchEvent` clicks still work)
- Chrome shows a yellow “debugging this browser” bar while auto-click runs — that is expected
- If the bar shifts the page, stop, re-pick the area, then start again
- Chrome pages like `chrome://` cannot be scripted
- Coordinates are viewport-based; scrolling after picking can miss the target — pick again after layout changes

## Project layout

```
event_recording/
  manifest.json
  background/service-worker.js
  content/content.js
  content/content.css
  popup/popup.html
  popup/popup.css
  popup/popup.js
  icons/
```
