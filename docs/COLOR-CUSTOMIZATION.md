# Money Reboot — Accent Color Customization

## Feature

The main dashboard has a compact **Colors** control in the top-right utility bar. On small phones the label is hidden to keep the interface uncluttered; the rainbow icon remains accessible.

The control opens a native modal with:

- A **rainbow hue wheel** supporting mouse, touch/drag and keyboard arrows, Page Up/Down, Home and End.
- A native color input for precise custom colors and a visible hexadecimal value.
- Seven quick presets: original Emerald, Ocean, Violet, Rose, Sunset, Gold and Sky.
- A one-click **Reset to green** action.
- A live preview. The picker ring stays rainbow regardless of the selected theme.

The chosen palette replaces **all original emerald, teal, and mint colors** across the app with shades of the selected hue: buttons, active navigation, logo lettering, muted green text, borders, focus outlines, progress, and charts, **including green-tinted dark card and page surfaces**. Dark elements stay dark because the transformation preserves tonal depth; they do not turn into large bright blocks. The original primary emerald maps to the exact selected hex color; lighter and darker green shades map to matching tones. Only the rainbow spectrum and choice swatches intentionally retain their multicolored values. The theme also tracks dynamic inline SVG stroke/fill and color style attributes.

## Persistence and privacy

Theme choice is **device/browser-local** in `localStorage['mr-accent-color-v1']`. This is a display preference and is **not** stored in the Supabase account, tied to financial data, uploaded to the cloud, or synced between devices. If the browser blocks local storage, the change can be previewed but is not promised to persist.

The original green appearance is preserved exactly by restoring CSS declarations from their recorded originals. Resetting to green removes the local preference key.

The new script `accent-picker.js` only changes presentation. It also recolors the **picker interface's own green accents**, but exempts the rainbow wheel gradient and preset swatches so users can still select any color.

## Verification

- Source syntax and integration checks after commit.
- The stylesheet mock audit found **732 green declarations recolored** across 12 CSS files and only **3 intentionally protected wheel-related color-spectrum declarations**. No other green style declarations in that audit remained unchanged.
- A separate **11-of-11** simulated dynamic-inline/SVG test passed (green fills, strokes, charts added after load, color reset, and width changes).
- `tests/browser_smoke.py` includes `test_13_rainbow_color_picker_persists_and_resets` with checks for recolored body/sidebar/card tints, brand text, buttons, and picker labels, while verifying the interface stays dark and the rainbow wheel remains intact. This actual-browser suite is still **not executed** in the current session.
- No financial account, subscription, billing, or Supabase schema changes are required.

## Future polish

- Test with keyboard-only, screen readers, and mobile Safari/Chrome.
- Audit accent contrast under every supported preset and extreme custom colors.
- Consider user-account preference syncing only after reviewing user privacy and cloud storage policies; do not silently move local preferences to an account.
