# Event Recording

Chrome extension that records a sequence of **clicks** and **paste text** steps, then plays them back automatically.

## Features

- **Add click** — pick a spot on the page
- **Add paste** — save a sentence and paste it during playback
- **Ordered sequence** — steps run in the order you add them
- **Select all before paste** — optional replace of existing field text
- **Loop count** — run the full sequence N times (`0` = until stopped)
- **Trusted input** — uses Chrome debugger API so click/type sites accept the events
- **Per-page memory** — sequences are stored per page URL path

## Install (developer mode)

1. Open Chrome → `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select this folder: `c:\projects\event_recording`
5. Click **Reload** if the extension was already loaded

## Example sequence

1. **Add click** on a text box
2. **Add paste step** with your sentence
3. **Add click** on a Submit / Send button
4. Set delay (e.g. `500` ms) and loop count
5. Click **Start**

## Notes

- Chrome shows a yellow “debugging this browser” bar while running — required for real clicks/typing
- If that bar shifts the layout, stop, re-pick click points, then start again
- Focus a field with a click step before a paste step
- `chrome://` pages cannot be automated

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
