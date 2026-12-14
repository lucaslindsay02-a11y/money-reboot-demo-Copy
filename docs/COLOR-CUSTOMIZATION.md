# Money Reboot — Accent Color Customization

## Feature

The main dashboard has a compact **Colors** control in the top-right utility bar. On small phones the label is hidden to keep the interface uncluttered; the rainbow icon remains accessible.

The control opens a native modal with:

- A **rainbow hue wheel** supporting mouse, touch/drag and keyboard arrows, Page Up/Down, Home and End.
- A native color input for precise custom colors and a visible hexadecimal value.
- Seven quick presets: original Emerald, Ocean, Violet, Rose, Sunset, Gold and Sky.
- A one-click **Reset to green** action.
- A live preview. The picker ring stays rainbow regardless of the selected theme.

The chosen palette recolors **green accents** throughout the app: buttons, active navigation, logo lettering, highlights, borders, focus outlines, progress indicators, and chart accents. **The overall dark page, sidebar, card, and panel backgrounds do not change.** Dark or nearly white text stays neutral to preserve readability. Green-filled interactive controls change their color, but dark layout surfaces remain the same. A luminance adjustment helps blue and purple accents remain legible. Positive chart accents in the overview, Paycheck Planner, and Plus forecast also use the selected hue.

## Persistence and privacy

Theme choice is **device/browser-local** in `localStorage['mr-accent-color-v1']`. This is a display preference and is **not** stored in the Supabase account, tied to financial data, uploaded to the cloud, or synced between devices. If the browser blocks local storage, the change can be previewed but is not promised to persist.

The original green appearance is preserved exactly by restoring CSS declarations from their recorded originals. Resetting to green removes the local preference key.

The new script `accent-picker.js` only changes presentation, and `accent-picker.css` remains excluded from color rotation so the wheel's colors never change.

## Verification

- Source syntax and integration checks after commit.
- 15 initial simulated UI tests passed for presets, persistence, reset, and controls. A separate 22-point simulated stylesheet test verified **unchanged body/sidebar/card backgrounds** with recolored buttons, navigation, logo, borders, and charts.
- `tests/browser_smoke.py` contains `test_13_rainbow_color_picker_persists_and_resets`, now checking that backgrounds stay constant while logo and primary button colors change. Browser suite execution is a separate manual QA workflow; simulated checks do not substitute for a browser run.
- No financial account, subscription, billing, or Supabase schema changes are required.

## Future polish

- Test with keyboard-only, screen readers, and mobile Safari/Chrome.
- Audit accent contrast under every supported preset and extreme custom colors.
- Consider user-account preference syncing only after reviewing user privacy and cloud storage policies; do not silently move local preferences to an account.
