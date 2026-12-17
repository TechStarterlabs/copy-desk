# TSL Design System — "Clay" UI for The Starter Labs tools

> **For Claude Code (or any developer) working in another project.**
> This file describes the look and feel of The Starter Labs' internal tools, taken exactly from the
> CRO Audit dashboard. Your job is to restyle the project you are in so it looks and behaves like this,
> **without changing what the app does**. Read the whole file before editing anything.
>
> The `brand/` folder next to this file holds the logo assets. Copy it into the project's public/static folder.

---

## 0. How a person uses this file

Copy the whole `tsl-ui-kit/` folder into the target project, then tell Claude Code:

```
Read tsl-ui-kit/TSL-DESIGN-SYSTEM.md and restyle this app to match it. Keep every feature,
route, text and behaviour exactly as it is. Do it in the order the file describes and show me
screenshots of the main screens in light and dark mode when you're done.
```

---

## 1. Instructions for Claude Code — the migration procedure

Follow these steps in order. Do not skip the inventory or the verification.

### 1.1 Rules that override everything else
1. **Restyle only.** Do not change business logic, API calls, data flow, routes, permissions, validation rules, text content, or the order/number of fields and actions. If a visual change seems to need a behaviour change, stop and ask the user.
2. **Keep accessibility at least as good as before**: labels, `aria-*`, focus order, keyboard use. Never remove a visible focus style without replacing it with the TSL focus ring.
3. **Never hard-code colours, radii or shadows in components.** Everything goes through the tokens in §3. If a colour is missing, add a token in both themes rather than an inline value.
4. **Both themes must work.** Every screen must be checked in light *and* dark mode.
5. **Do not add new UI libraries** to achieve this look. It's plain CSS. If the project already uses one (Tailwind, MUI, shadcn/ui, Chakra, Bootstrap…), adapt it via its theming layer (see §1.3) instead of fighting it.
6. Don't commit secrets, don't touch `.env` files, and don't run destructive commands while doing this.

### 1.2 Steps
1. **Inventory.** Identify the stack (framework, CSS approach, component library), the global stylesheet / theme entry point, and list every screen and shared component (buttons, inputs, selects, checkboxes, tables, tabs, modals/menus, toasts/alerts, cards, nav/header/sidebar, empty/loading/error states). Write this list down before editing.
2. **Foundation.**
   - Install the two fonts (§4) and the theme bootstrap script (§9) so there's no theme flash.
   - Add the tokens (§3) and base styles (§5) to the global stylesheet.
   - Copy `brand/` into the public/static assets folder and set the favicon (`brand/favicon.png`) and `theme-color` metas (§9).
3. **App shell.** Apply the header, sidebar (if the app has navigation/history), and main-column layout (§7). Put the logo tile + product name in the header (§8) and add the theme toggle (§9) to the header's right side.
4. **Components.** Restyle shared components one at a time using §6. Map each existing component to the closest TSL component; keep its props/API unchanged.
5. **Screens.** Go through each screen: one `card` per logical block, page title in the display font, one primary button per view, status shown with tone pills.
6. **States.** Loading (animated logo, §8), empty states, errors (`banner error` / error toast), disabled states.
7. **Verify** with §12 — screenshots of every main screen in both themes, at desktop (≈1440px) and mobile (≈390px) widths.

### 1.3 Adapting to the project's styling approach
- **Plain CSS / CSS modules / SCSS:** paste §3 and §5 into the global stylesheet; port the component classes from §6 (rename to match existing class names if that's less disruptive, but keep the values).
- **Tailwind:** keep the CSS variables in a global CSS file, then map them in `tailwind.config` (`colors: { bg: 'var(--bg)', surface: 'var(--surface)', ink: 'var(--ink)', brand: 'var(--brand)', … }`, `boxShadow: { clay: 'var(--clay)', 'clay-sm': 'var(--clay-sm)', 'clay-xs': 'var(--clay-xs)', pressed: 'var(--pressed)', 'pressed-sm': 'var(--pressed-sm)' }`, `borderRadius` from the `--r-*` tokens, `fontFamily: { sans: 'var(--font)', display: 'var(--display)' }`). Use `darkMode: ['selector', '[data-theme="dark"]']`.
- **MUI / Chakra / Mantine / Ant:** set the theme's palette, typography, shape and component overrides from the tokens (pill radius `999px` for buttons/inputs, clay shadows, no borders). Keep the library's components; only restyle them.
- **shadcn/ui:** point its CSS variables (`--background`, `--card`, `--primary`, `--muted`, `--ring`, `--radius`…) at the TSL tokens and adjust the component classes to use clay shadows instead of borders.
- **Server-rendered templates:** same as plain CSS; put the theme script in the base layout's `<head>`.

---

## 2. Design principles

- **Claymorphism, quietly.** Surfaces are soft, raised "clay" (outer shadow + inner highlight). Inputs, tracks and wells are *pressed in*. Almost nothing has a border; depth comes from shadows.
- **Warm cream + deep navy, one accent.** Light mode is warm cream with navy ink; dark mode is deep navy. **TSL orange is the only accent**: primary actions, progress, active states, focus. Don't introduce other accent colours.
- **Status uses tones, not accents.** Green / red / amber / slate pills for status (met, failed, warning, neutral).
- **Restraint.** One primary (orange) button per view. Glows and shadows are soft — the team asked for *less* glow, not more. No gradients on backgrounds other than the two faint corner blobs.
- **Rounded and friendly.** Pills (`999px`) for buttons, inputs, chips and toggles; 18–32px radii for cards and wells. Nunito for text, Quicksand for headings.
- **Calm motion.** Short eased transitions (≈0.15–0.35s), a gentle 1px lift on hover, pressed-in on click. Everything respects `prefers-reduced-motion`.
- **Plain language.** Labels and messages say what's happening in normal words, sentence case ("Download Excel", "Couldn't load history: …").

---

## 3. Tokens (copy verbatim)

```css
@property --p { syntax: '<number>'; inherits: false; initial-value: 0; } /* used by the progress ring */

:root {
  /* Brand (from the TSL logo) */
  --brand: #ff6b04;
  --brand-600: #e85d00;
  --brand-300: #ff9a55;
  --navy: #152169;

  --font: 'Nunito Variable', 'Nunito', ui-rounded, system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif;
  --display: 'Quicksand Variable', 'Quicksand', 'Nunito Variable', ui-rounded, system-ui, sans-serif;
  --mono: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;

  --r-xl: 32px;
  --r-lg: 24px;
  --r-md: 18px;
  --r-sm: 12px;
  --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
}

/* ---------- Light theme (default) ---------- */
:root,
html[data-theme='light'] {
  color-scheme: light;
  --bg: #f3ece3;
  --bg-blob-1: rgba(255, 107, 4, 0.04);
  --bg-blob-2: rgba(21, 33, 105, 0.035);
  --surface: #faf6f0;
  --surface-raised: #fdfaf6;
  --well: #efe7dc;
  --ink: #141b4d;
  --ink-2: #474e7a;
  --muted: #62678a;
  --brand-text: #e05500;   /* orange that passes contrast as text on cream */
  --line: rgba(21, 33, 105, 0.08);
  --brand-ink: #c24c00;
  --brand-soft: #ffe7d4;
  --focus: rgba(255, 107, 4, 0.45);

  --shadow-dark: rgba(87, 66, 40, 0.144);
  --shadow-light: rgba(255, 255, 255, 0.62);
  --hl-in: rgba(255, 255, 255, 0.77);
  --sh-in: rgba(87, 66, 40, 0.072);

  --green: #17804f;  --green-bg: #d9f2e5;
  --red: #c4401f;    --red-bg: #fde2d8;
  --amber: #a05f00;  --amber-bg: #ffecc9;
  --slate: #59608a;  --slate-bg: #e6e8f4;
  --ink-chip: #141b4d; --ink-chip-bg: #e3e5f3;
  --scroll-thumb: rgba(20, 27, 77, 0.16);
  --scroll-thumb-hover: rgba(20, 27, 77, 0.3);
}

/* ---------- Dark theme ---------- */
html[data-theme='dark'] {
  color-scheme: dark;
  --bg: #0d1230;
  --bg-blob-1: rgba(255, 107, 4, 0.035);
  --bg-blob-2: rgba(91, 110, 230, 0.05);
  --surface: #161d45;
  --surface-raised: #1b2352;
  --well: #10163a;
  --ink: #eef0fb;
  --ink-2: #b9bfe3;
  --muted: #8890bb;
  --brand-text: #ff7a1f;
  --line: rgba(180, 190, 255, 0.08);
  --brand-ink: #ff9a55;
  --brand-soft: rgba(255, 107, 4, 0.16);
  --focus: rgba(255, 140, 60, 0.55);

  --shadow-dark: rgba(0, 0, 0, 0.45);
  --shadow-light: rgba(92, 108, 210, 0.05);
  --hl-in: rgba(255, 255, 255, 0.063);
  --sh-in: rgba(0, 0, 0, 0.27);

  --green: #4fdca0;  --green-bg: rgba(79, 220, 160, 0.13);
  --red: #ff8a70;    --red-bg: rgba(255, 120, 90, 0.14);
  --amber: #ffc163;  --amber-bg: rgba(255, 190, 90, 0.14);
  --slate: #aeb5dc;  --slate-bg: rgba(170, 180, 230, 0.12);
  --ink-chip: #dfe3ff; --ink-chip-bg: rgba(200, 210, 255, 0.12);
  --scroll-thumb: rgba(200, 210, 255, 0.16);
  --scroll-thumb-hover: rgba(200, 210, 255, 0.3);
}

/* Clay recipes (recomputed per theme because they reference theme colours) */
:root,
html[data-theme] {
  --clay:    14px 14px 31px var(--shadow-dark), -8px -8px 20px var(--shadow-light), inset 3px 3px 5px var(--hl-in), inset -4px -4px 9px var(--sh-in);
  --clay-sm:  6px 6px 14px var(--shadow-dark), -4px -4px 10px var(--shadow-light), inset 2px 2px 4px var(--hl-in), inset -3px -3px 5px var(--sh-in);
  --clay-xs:  4px 4px 8px var(--shadow-dark), -2px -2px 6px var(--shadow-light), inset 1px 1px 2px var(--hl-in), inset -2px -2px 4px var(--sh-in);
  --pressed:    inset 4px 4px 10px var(--shadow-dark), inset -4px -4px 10px var(--shadow-light);
  --pressed-sm: inset 3px 3px 5px var(--shadow-dark), inset -3px -3px 5px var(--shadow-light);
}
```

### Which token for what
| Need | Use |
|---|---|
| Page background | `--bg` (+ the two blobs, §5) |
| Big containers (cards, sidebar) | `--surface` + `--clay` / `--clay-sm` |
| Things sitting on a card (stat tiles, buttons, menus, active tab) | `--surface-raised` + `--clay-sm` / `--clay-xs` |
| Inputs, tracks, tab bars, expanded details, counters | `--well` + `--pressed-sm` |
| Main text / secondary text / hints | `--ink` / `--ink-2` / `--muted` |
| Orange as text or links on a surface | `--brand-text` (headings accent) or `--brand-ink` (links, active labels) — never raw `--brand` for small text |
| Orange fills (buttons, bars, ticked checkbox, active step) | `--brand` gradients (§6) |
| Dividers | `1px solid var(--line)` |
| Status | `tone-green` / `tone-red` / `tone-amber` / `tone-slate` / `tone-ink` |

### Elevation ladder
`--clay` (cards, toast, popovers) → `--clay-sm` (sidebar, stat tiles, big inputs) → `--clay-xs` (buttons, pills, chips, small tiles) → flat → `--pressed-sm` (wells, inputs, tracks) → `--pressed` (deep wells; rarely).

---

## 4. Typography

- Fonts: **Nunito** (body/UI) and **Quicksand** (display: page titles, product name, card titles, section titles).
  - npm: `@fontsource-variable/nunito` and `@fontsource-variable/quicksand`, imported once at the app entry (`import '@fontsource-variable/nunito'; import '@fontsource-variable/quicksand';`).
  - Without a bundler: Google Fonts `Nunito:wght@400..900` and `Quicksand:wght@400..700`.
- Base: `14.5px / 1.55`, `-webkit-font-smoothing: antialiased`.
- Weights do the hierarchy work: body 400–600, labels/buttons 700, numbers and emphasis 800.

| Role | Font | Size | Weight | Extra |
|---|---|---|---|---|
| Product name (header) | display | 21px | 700 | `letter-spacing: -0.01em`; second word in `--brand-text` (`CRO <em>Audit</em>`) |
| Page / record title | display | 30px | 700 | `letter-spacing: -0.01em` |
| Card / progress title | display | 24px | 700 | |
| Tab or group heading | display | 18px | 700 | |
| Section title | display | 15.5px | 700 | |
| Body | font | 14.5px | 400–600 | |
| Button | font | 14px (13px small, 16px large) | 700 (800 large) | |
| Overline / table header / stat label | font | 11.5–12px | 800 | `uppercase; letter-spacing: 0.08em; color: var(--muted)` |
| Big number (stat) | font | 44px | 800 | `line-height: 1; letter-spacing: -0.02em; tabular-nums` |
| Small / meta | font | 12–12.5px | 600–700 | `--muted` |

Use `font-variant-numeric: tabular-nums` (class `.num`) for any column or counter of numbers.

---

## 5. Base styles (copy)

```css
* { box-sizing: border-box; }
html, body { margin: 0; min-height: 100%; }
body {
  background:
    radial-gradient(900px 520px at 8% -6%, var(--bg-blob-1), transparent 60%),
    radial-gradient(800px 600px at 100% 10%, var(--bg-blob-2), transparent 60%),
    var(--bg);
  background-attachment: fixed;
  color: var(--ink);
  font-family: var(--font);
  font-size: 14.5px;
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
  transition: background-color 0.35s var(--ease), color 0.35s var(--ease);
}
a { color: inherit; text-underline-offset: 3px; text-decoration-color: color-mix(in srgb, currentColor 35%, transparent); }
a:hover { text-decoration-color: var(--brand); color: var(--brand-ink); }
button { font: inherit; color: inherit; }
:focus-visible { outline: 3px solid var(--focus); outline-offset: 3px; border-radius: 10px; }
::selection { background: var(--brand-soft); }
input, textarea { caret-color: var(--brand); }

/* Thin, trackless scrollbars tinted from the ink colour */
html, * { scrollbar-width: thin; scrollbar-color: var(--scroll-thumb) transparent; }
::-webkit-scrollbar { width: 10px; height: 10px; }
::-webkit-scrollbar-track, ::-webkit-scrollbar-corner { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--scroll-thumb); border-radius: 999px; border: 3px solid transparent; background-clip: padding-box; }
::-webkit-scrollbar-thumb:hover { background: var(--scroll-thumb-hover); background-clip: padding-box; }

.num { font-variant-numeric: tabular-nums; }
.muted { color: var(--muted); }
.small { font-size: 12.5px; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { transition: none !important; animation: none !important; }
}

/* Shared keyframes */
@keyframes spin { to { transform: rotate(360deg); } }
@keyframes pop-in { from { opacity: 0; transform: scale(0.95); } }
@keyframes toast-in { from { opacity: 0; transform: translate(-50%, 14px) scale(0.96); } }
@keyframes pulse { 50% { box-shadow: 0 0 0 5px rgba(255, 107, 4, 0.12); } }
@keyframes blink { 50% { opacity: 0.3; } }
```

---

## 6. Components

Copy the CSS; adapt the markup to the project's framework. Class names are the canonical names — reuse them if the project has no strong naming convention of its own.

### 6.1 Card
The main container for any logical block of a page.
```css
.card {
  background: var(--surface);
  border-radius: var(--r-xl);
  box-shadow: var(--clay);
  padding: 28px 30px;
  transition: background-color 0.35s var(--ease), box-shadow 0.35s var(--ease);
}
@media (max-width: 680px) { .card { padding: 22px 18px; border-radius: var(--r-lg); } }
```
Cards stack in a column with a `28px` gap (`20px` on mobile). Don't nest cards; inside a card use raised tiles (`--surface-raised` + `--clay-sm`) or wells.

### 6.2 Buttons
```css
.btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 8px;
  height: 42px; padding: 0 20px; border-radius: 999px; border: 0;
  background: var(--surface-raised); color: var(--ink);
  font-weight: 700; font-size: 14px; cursor: pointer; white-space: nowrap;
  box-shadow: var(--clay-xs);
  transition: transform 0.18s var(--ease), box-shadow 0.18s var(--ease), background-color 0.2s;
}
.btn:hover:not(:disabled) { transform: translateY(-1px); }
.btn:active:not(:disabled) { transform: translateY(1px); box-shadow: var(--pressed-sm); }
.btn:disabled { opacity: 0.5; cursor: not-allowed; }

.btn-primary {
  color: #fff;
  background: linear-gradient(150deg, #ff9045 0%, var(--brand) 48%, var(--brand-600) 100%);
  box-shadow:
    4px 6px 12px rgba(200, 80, 0, 0.18),
    -3px -3px 8px var(--shadow-light),
    inset 2px 2px 5px rgba(255, 255, 255, 0.36),
    inset -3px -3px 7px rgba(140, 45, 0, 0.25);
}
.btn-primary:active:not(:disabled) {
  box-shadow: inset 4px 4px 9px rgba(140, 45, 0, 0.4), inset -3px -3px 7px rgba(255, 255, 255, 0.25);
}
.btn-ghost { background: transparent; box-shadow: none; color: var(--ink-2); }
.btn-ghost:hover:not(:disabled) { background: var(--well); box-shadow: var(--pressed-sm); transform: none; }
.btn-lg { height: 58px; padding: 0 32px; font-size: 16px; font-weight: 800; }
.btn-sm { height: 34px; padding: 0 15px; font-size: 13px; }

/* Spinner inside a button while it's working (label changes to e.g. "Preparing…") */
.btn .spinner { width: 16px; height: 16px; border-radius: 50%; border: 2.5px solid rgba(255,255,255,.45); border-top-color: #fff; animation: spin 0.9s linear infinite; }

/* Text-style button */
.linklike { border: 0; background: none; padding: 0; cursor: pointer; color: var(--brand-ink); font-weight: 700; }
.linklike:hover { text-decoration: underline; }
```
Rules: one `.btn-primary` per view (the main action); everything else is `.btn` (secondary) or `.btn-ghost` (tertiary, e.g. "Close", "Cancel"). Primary goes last (rightmost) in a button group. Destructive confirmations use a small solid red button (`background: var(--red); color: #fff`) and always need a second click ("Delete" → "Delete / Keep").

### 6.3 Icon button
Square-ish clay button for icons (menu, collapse, download, delete). Always give it `aria-label` and `title`.
```css
.icon-btn {
  display: inline-grid; place-items: center; width: 40px; height: 40px; flex: none;
  border: 0; border-radius: 14px;
  background: var(--surface-raised); color: var(--ink-2); box-shadow: var(--clay-xs);
  cursor: pointer;
  transition: transform 0.18s var(--ease), box-shadow 0.18s var(--ease), color 0.2s;
}
.icon-btn:hover:not(:disabled) { color: var(--ink); transform: translateY(-1px); }
.icon-btn:active:not(:disabled) { box-shadow: var(--pressed-sm); transform: none; }
.icon-btn:disabled { opacity: 0.45; cursor: not-allowed; }
.icon-btn.sm { width: 30px; height: 30px; border-radius: 10px; }
```
Icons: inline SVG, `stroke="currentColor"`, stroke width 1.8–2.2, round caps/joins, 16–18px. No icon fonts.

### 6.4 Pills (status), chips (tags) and counters
```css
.pill {
  display: inline-flex; align-items: center; gap: 6px;
  padding: 6px 14px; border-radius: 999px; border: 0;
  font-size: 13px; font-weight: 700; white-space: nowrap;
  box-shadow: var(--clay-xs);
}
.pill-sm { padding: 4px 11px; font-size: 12px; }
.pill-button { cursor: pointer; transition: transform 0.15s var(--ease); }
.pill-button:hover { transform: translateY(-1px); }
.pill .dot { width: 7px; height: 7px; border-radius: 50%; background: currentColor; box-shadow: 0 0 0 3px color-mix(in srgb, currentColor 22%, transparent); }

.tone-green { color: var(--green); background: var(--green-bg); }
.tone-red   { color: var(--red);   background: var(--red-bg); }
.tone-amber { color: var(--amber); background: var(--amber-bg); }
.tone-slate { color: var(--slate); background: var(--slate-bg); }
.tone-ink   { color: var(--ink-chip); background: var(--ink-chip-bg); }

/* Neutral tag, pressed in */
.chip {
  display: inline-block; padding: 2px 10px; border-radius: 999px;
  background: var(--well); box-shadow: var(--pressed-sm);
  font-size: 11.5px; font-weight: 700; color: var(--ink-2); white-space: nowrap;
}
```
Tone meaning: **green** = done/success/met, **red** = failed/bad/error, **amber** = running/warning/needs attention, **slate** = neutral/not applicable/cancelled, **ink** = informational. A small pulsing dot (`.dot` or a `blink` animation) marks "in progress" or "needs review".

Counters next to headings (e.g. "Your audits 1", "General 2/13") are tiny wells:
`padding: 1px 8px; border-radius: 999px; background: var(--well); box-shadow: var(--pressed-sm); font-size: 12px; font-weight: 800; color: var(--muted); tabular-nums`.

### 6.5 Inputs
All inputs are **pressed-in pills or wells with no border**. Focus adds a soft orange ring.
```css
/* Standard field (forms) */
.field {
  height: 44px; padding: 0 16px; border: 0; border-radius: 14px;
  background: var(--well); box-shadow: var(--pressed-sm);
  color: var(--ink); font: inherit; font-weight: 600;
}
.field::placeholder { color: var(--muted); }
.field:focus { outline: 0; box-shadow: var(--pressed-sm), 0 0 0 3px var(--focus); }

/* Search box: icon + input inside a pill well */
.search {
  display: flex; align-items: center; gap: 10px;
  height: 44px; padding: 0 18px; border-radius: 999px;
  background: var(--well); box-shadow: var(--pressed-sm); color: var(--muted);
  min-width: 280px; flex: 0 1 360px;
}
.search:focus-within { box-shadow: var(--pressed-sm), 0 0 0 3px var(--focus); }
.search input { border: 0; outline: 0; background: transparent; font: inherit; font-weight: 600; color: var(--ink); flex: 1; min-width: 0; }
```
```html
<label class="search">
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="11" cy="11" r="6.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="m16 16 4 4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
  <input type="search" placeholder="Search…" aria-label="Search" />
</label>
```
Selects and textareas: same as `.field` (textarea with `padding: 12px 16px; border-radius: var(--r-md)`). Error state: `box-shadow: var(--pressed-sm), 0 0 0 2px var(--red)` plus a message under the field in `--red`, 13.5px, weight 700.

**Hero / "composer" input** (when the screen is basically one input, like a chat box): a raised pill, centred, max-width 720px, with a round orange send button.
```css
.composer-field {
  display: flex; align-items: center; gap: 4px;
  height: 68px; padding: 0 10px 0 26px; border-radius: 999px;
  background: var(--surface); box-shadow: var(--clay-sm);
  transition: box-shadow 0.2s var(--ease);
}
.composer-field:focus-within { box-shadow: var(--clay-sm), 0 0 0 2px color-mix(in srgb, var(--brand) 35%, transparent); }
.composer-field input { flex: 1; min-width: 0; height: 100%; border: 0; outline: 0; background: transparent; font: inherit; font-size: 17px; font-weight: 700; color: var(--ink); }
.composer-field input::placeholder { color: var(--muted); font-weight: 500; }
.composer-send {
  width: 48px; height: 48px; flex: none; display: grid; place-items: center;
  border: 0; border-radius: 50%; color: #fff; cursor: pointer;
  background: linear-gradient(150deg, #ff9045 0%, var(--brand) 48%, var(--brand-600) 100%);
  box-shadow: 3px 4px 10px rgba(200, 80, 0, 0.18), inset 2px 2px 4px rgba(255, 255, 255, 0.36), inset -2px -2px 5px rgba(140, 45, 0, 0.25);
  transition: transform 0.18s var(--ease), opacity 0.18s var(--ease);
}
.composer-send:hover:not(:disabled) { transform: translateX(2px); }
.composer-send:disabled { cursor: default; color: var(--muted); background: var(--well); box-shadow: var(--pressed-sm); }
```

### 6.6 Checkbox
Raised when empty, glossy orange when ticked. Keep the real `<input type="checkbox">` (opacity 0) for accessibility.
```css
.checkbox { position: relative; display: inline-grid; cursor: pointer; }
.checkbox input { position: absolute; opacity: 0; width: 100%; height: 100%; margin: 0; cursor: pointer; }
.checkbox .box {
  width: 26px; height: 26px; border-radius: 9px;
  background: var(--surface-raised);
  box-shadow: var(--clay-xs), inset 0 0 0 1.5px color-mix(in srgb, var(--ink) 22%, transparent);
  display: grid; place-items: center; color: transparent;
  transition: background 0.2s var(--ease), box-shadow 0.2s var(--ease), transform 0.15s var(--ease);
}
.checkbox:hover .box { transform: translateY(-1px); }
.checkbox input:checked + .box,
.checkbox input:indeterminate + .box {
  background: linear-gradient(150deg, #ff9045, var(--brand) 55%, var(--brand-600));
  color: #fff;
  box-shadow: inset 2px 2px 4px rgba(255,255,255,.4), inset -3px -3px 6px rgba(140,45,0,.3), 2px 3px 6px rgba(200,80,0,.16);
}
.checkbox input:focus-visible + .box { outline: 3px solid var(--focus); outline-offset: 2px; }
.checkbox input:disabled + .box { opacity: 0.45; }
```
```html
<label class="checkbox">
  <input type="checkbox" aria-label="Mark as done" />
  <span class="box" aria-hidden="true">
    <svg viewBox="0 0 16 16" width="12" height="12"><path d="M3.5 8.5l3 3 6-7" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </span>
</label>
```
(For the indeterminate state use `<path d="M4 8h8" …/>` instead of the tick.) Radios and switches follow the same recipe: raised when off, orange gradient when on.

### 6.7 Tabs and segmented filters
```css
/* Tab bar: a pressed well; the active tab pops out as raised clay */
.tabs { display: flex; flex-wrap: wrap; gap: 8px; padding: 8px; border-radius: 26px; background: var(--well); box-shadow: var(--pressed-sm); }
.tab {
  position: relative; display: inline-flex; align-items: center; gap: 8px;
  padding: 9px 16px 9px 10px; border: 0; border-radius: 18px; background: transparent;
  cursor: pointer; font-weight: 700; color: var(--ink-2); overflow: hidden;
  transition: background 0.2s, box-shadow 0.2s, color 0.2s;
}
.tab:hover { color: var(--ink); }
.tab.active { background: var(--surface-raised); box-shadow: var(--clay-xs); color: var(--ink); }
.tab-count { font-size: 12px; font-weight: 800; color: var(--muted); font-variant-numeric: tabular-nums; }
.tab.active .tab-count { color: var(--brand-ink); }
/* Optional thin progress line along the bottom of a tab */
.tab-progress { position: absolute; left: 14px; bottom: 4px; height: 3px; max-width: calc(100% - 28px); border-radius: 3px; background: var(--brand); opacity: 0.75; }

/* Segmented control (filters like All / Checked / Unchecked) */
.segmented { display: inline-flex; flex-wrap: wrap; gap: 4px; padding: 4px; border-radius: 22px; background: var(--well); box-shadow: var(--pressed-sm); }
.segmented button { border: 0; background: transparent; padding: 7px 14px; border-radius: 999px; font-weight: 700; font-size: 13px; color: var(--ink-2); cursor: pointer; transition: background 0.2s, box-shadow 0.2s; }
.segmented button.active { background: var(--surface-raised); box-shadow: var(--clay-xs); color: var(--brand-ink); }
```
Use `role="tablist"` / `role="tab"` / `aria-selected` for tabs.

### 6.8 Progress bar, progress ring and steps
```css
/* Bar: pressed track + glossy orange fill */
.bar { position: relative; height: 12px; border-radius: 999px; background: var(--well); box-shadow: var(--pressed-sm); overflow: hidden; flex: 1; }
.bar > span {
  position: absolute; top: 2px; bottom: 2px; left: 2px; max-width: calc(100% - 4px);
  border-radius: 999px;
  background: linear-gradient(90deg, var(--brand-300), var(--brand));
  box-shadow: inset 1px 1px 2px rgba(255, 255, 255, 0.45);
  transition: width 0.6s var(--ease);
}
.bar.thin { height: 9px; }
.bar.thin > span { top: 1.5px; bottom: 1.5px; left: 1.5px; }
.bar > span.hi  { background: linear-gradient(90deg, #ff9a80, var(--red)); }      /* high priority / bad */
.bar > span.mid { background: linear-gradient(90deg, var(--brand-300), var(--brand)); }
.bar > span.lo  { background: linear-gradient(90deg, #c9cde6, var(--slate)); }     /* low / neutral */
```
`<div class="bar"><span style="width: 42%"></span></div>` — give the fill a minimum width of ~4% while work is running so it's visibly alive.

```css
/* Ring: completion %, set --p (0–100) inline: style="--p: 62" */
.ring {
  --p: 0; width: 94px; height: 94px; border-radius: 50%; flex: none;
  display: grid; place-items: center; position: relative;
  background: conic-gradient(var(--brand) calc(var(--p) * 1%), var(--well) 0);
  box-shadow: var(--clay-xs);
  transition: --p 0.9s var(--ease);
}
.ring::before { content: ''; position: absolute; inset: 11px; border-radius: 50%; background: var(--surface-raised); box-shadow: var(--pressed-sm); }
.ring span { position: relative; font-weight: 800; font-size: 21px; font-variant-numeric: tabular-nums; }
.ring span small { font-size: 12px; color: var(--muted); margin-left: 1px; }
```
```css
/* Multi-step progress: todo = pressed well, active = raised with orange outline + pulsing dot, done = raised with green dot */
.steps { list-style: none; padding: 0; margin: 14px 0 4px; display: grid; grid-template-columns: repeat(3, 1fr); gap: 14px; }
.step { display: flex; gap: 12px; align-items: flex-start; padding: 14px 16px; border-radius: var(--r-md); background: var(--well); box-shadow: var(--pressed-sm); transition: background 0.3s, box-shadow 0.3s; }
.step > div { flex: 1; min-width: 0; }
.step-active { background: var(--surface-raised); box-shadow: var(--clay-xs), 0 0 0 2px var(--brand); }
.step-done { background: var(--surface-raised); box-shadow: var(--clay-xs); }
.step-dot { width: 30px; height: 30px; border-radius: 50%; display: grid; place-items: center; font-weight: 800; font-size: 13px; flex: none; background: var(--surface); box-shadow: var(--clay-xs); color: var(--muted); }
.step-active .step-dot { background: var(--brand); color: #fff; animation: pulse 1.6s ease-in-out infinite; }
.step-done .step-dot { background: var(--green); color: #fff; }
.step-failed .step-dot { background: var(--red); color: #fff; }
.step-label { font-weight: 800; }
.step-detail { color: var(--muted); font-size: 12.5px; }
.step .bar { margin-top: 8px; }
```
Every long-running step must show real progress (a bar with %), not just a spinner. Dots show `1/2/3`, `✓` when done, `!` when failed.

### 6.9 Stat tiles
```css
.stats { display: grid; grid-template-columns: repeat(3, 1fr) 1.35fr; gap: 20px; margin-top: 26px; }
.stat {
  border-radius: var(--r-lg); background: var(--surface-raised); box-shadow: var(--clay-sm);
  padding: 20px 22px; display: flex; flex-direction: column; justify-content: space-between; min-height: 124px;
}
.stat-label { font-weight: 800; font-size: 12px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); }
.stat-value { font-size: 44px; font-weight: 800; line-height: 1; font-variant-numeric: tabular-nums; letter-spacing: -0.02em; }
.stat-green .stat-value { color: var(--green); }
.stat-muted .stat-value { color: var(--ink-2); }
@media (max-width: 680px) { .stats { grid-template-columns: 1fr 1fr; } }
```

### 6.10 Data table
Rows are soft rounded strips, not grid lines. Headers are small uppercase muted labels and stay sticky.
```css
.table-wrap { overflow-x: auto; }
.table { width: 100%; border-collapse: separate; border-spacing: 0; table-layout: fixed; }
.table thead th {
  position: sticky; top: 0; z-index: 2; background: var(--surface); text-align: left;
  font-weight: 800; font-size: 11.5px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted);
  padding: 12px 10px;
}
.table td { padding: 14px 10px; vertical-align: top; border-top: 1px solid var(--line); }
.table tbody tr td { transition: background 0.2s; }
.table tbody tr:hover td { background: color-mix(in srgb, var(--surface-raised) 75%, transparent); }
.table tbody tr td:first-child { border-radius: 16px 0 0 16px; }
.table tbody tr td:last-child  { border-radius: 0 16px 16px 0; }
.table tbody tr.is-open td { background: var(--surface-raised); }

/* Group / section heading row inside a table */
.table .section-row td { padding: 20px 10px 8px; border-top: 0; font-family: var(--display); font-weight: 700; font-size: 15.5px; }
```
**Expandable rows:** add a last narrow column (48px) with a chevron button (`aria-expanded`, `aria-label="Show details"`). It points down when closed and rotates 180° and turns `--brand-text` when open. The expanded content goes in a **detail well**:
```css
.row-chevron { display: inline-grid; place-items: center; width: 30px; height: 30px; border: 0; border-radius: 50%; background: transparent; color: var(--muted); cursor: pointer; transition: transform 0.22s var(--ease), background-color 0.15s var(--ease), color 0.15s var(--ease); }
tr:hover .row-chevron { color: var(--ink-2); background: var(--well); }
tr.is-open .row-chevron { transform: rotate(180deg); color: var(--brand-text); }

.detail {
  display: grid; grid-template-columns: 1fr 250px; gap: 26px;
  padding: 20px 22px; margin-bottom: 8px; border-radius: var(--r-lg);
  background: var(--well); box-shadow: var(--pressed-sm);
  animation: pop-in 0.22s var(--ease);
}
.detail-label { font-weight: 800; font-size: 11.5px; letter-spacing: 0.08em; text-transform: uppercase; color: var(--muted); margin-bottom: 6px; }
@media (max-width: 680px) { .detail { grid-template-columns: 1fr; } }
```
Any list item that opens/navigates gets a chevron (`›` pointing right for "opens a page", `⌄` pointing down for "expands in place") so people know it's clickable.

### 6.11 Banners, toasts, empty states
```css
.banner { padding: 14px 18px; border-radius: var(--r-md); background: var(--amber-bg); color: var(--amber); font-weight: 600; box-shadow: var(--pressed-sm); }
.banner.error { background: var(--red-bg); color: var(--red); }

.toast {
  position: fixed; left: 50%; bottom: 28px; transform: translateX(-50%); z-index: 50;
  display: flex; align-items: center; gap: 10px; max-width: min(640px, calc(100vw - 32px));
  padding: 14px 22px 14px 18px; border-radius: 999px;
  background: var(--surface-raised); color: var(--ink); box-shadow: var(--clay); font-weight: 700;
  animation: toast-in 0.25s var(--ease);
}
.toast::before { content: ''; width: 10px; height: 10px; border-radius: 50%; background: var(--green); box-shadow: 0 0 0 4px var(--green-bg); }
.toast-error::before { background: var(--red); box-shadow: 0 0 0 4px var(--red-bg); }
.toast-link { margin-left: 4px; color: var(--brand-text); font-weight: 800; text-decoration: underline; text-underline-offset: 3px; white-space: nowrap; }

.empty { padding: 48px; text-align: center; color: var(--muted); font-weight: 700; }
```
Toasts: bottom-centre, auto-dismiss after ~4s (errors ~9s), `role="status"`. Banners sit inside the card they relate to. Empty states say what will appear there and how to get it ("No audits yet. Run your first one and it will be saved here…").

### 6.12 Menus / popovers (e.g. user menu)
```css
.user-btn { display: flex; align-items: center; gap: 10px; height: 44px; padding: 0 14px 0 5px; border: 0; border-radius: 999px; background: var(--surface-raised); box-shadow: var(--clay-xs); cursor: pointer; font-weight: 700; }
.user-btn[aria-expanded='true'] { box-shadow: var(--pressed-sm); }
.avatar { width: 34px; height: 34px; flex: none; display: grid; place-items: center; border-radius: 50%; object-fit: cover; background: var(--brand-soft); color: var(--brand-ink); font-family: var(--display); font-weight: 700; font-size: 13px; }
.popover { position: absolute; right: 0; top: calc(100% + 10px); z-index: 60; width: 280px; padding: 10px; border-radius: var(--r-md); background: var(--surface-raised); box-shadow: var(--clay); animation: pop-in 0.22s var(--ease); }
```
Modals use the same recipe as the popover (`--surface-raised`, `--clay`, `--r-xl` radius, 28px padding) over a scrim of `color-mix(in srgb, var(--bg) 60%, transparent)` with a light blur. Close on Esc and on scrim click.

---

## 7. App shell and layout

Structure: **sticky header** across the top → **floating sidebar** on the left (if the tool has navigation or history) → **main column** of stacked cards.

```css
.app { --top-h: 72px; --side-w: 292px; --side-rail: 76px; --side-gap: 16px; min-height: 100vh; }

/* Header */
.topbar {
  position: sticky; top: 0; z-index: 40; height: var(--top-h);
  display: flex; align-items: center; justify-content: space-between; gap: 16px;
  padding: 0 24px 0 20px;
  background: var(--bg); border-bottom: 1px solid var(--line);
  transition: background-color 0.35s var(--ease);
}
.topbar-actions { display: flex; align-items: center; gap: 12px; }

/* Floating sidebar (a clay panel, not attached to the edge) */
.sidebar {
  position: fixed; z-index: 30; top: calc(var(--top-h) + 24px); bottom: 16px; left: 16px;
  width: var(--side-w); display: flex; flex-direction: column; gap: 6px; padding: 14px 12px 12px;
  background: var(--surface); border-radius: var(--r-lg); box-shadow: var(--clay-sm); overflow: hidden;
  transition: width 0.3s var(--ease), transform 0.3s var(--ease), background-color 0.35s var(--ease);
}
.side-collapsed .sidebar { width: var(--side-rail); padding-left: 10px; padding-right: 10px; } /* slim icon rail */

/* Main column sits right next to the sidebar and uses the screen width */
.main { margin-left: calc(var(--side-w) + var(--side-gap)); transition: margin-left 0.3s var(--ease); min-width: 0; }
.side-collapsed .main { margin-left: calc(var(--side-rail) + var(--side-gap)); }
.main .shell { max-width: 1680px; margin: 0; padding: 24px 24px 64px 16px; display: flex; flex-direction: column; gap: 28px; }

/* No sidebar? centre the content instead */
.shell { max-width: 1240px; margin: 0 auto; padding: 28px 28px 64px; display: flex; flex-direction: column; gap: 28px; }

/* Narrow screens: sidebar becomes a slide-in drawer with a scrim; a menu button appears in the header */
@media (max-width: 960px) {
  .app { --top-h: 64px; }
  .main, .side-collapsed .main { margin-left: 0; }
  .main .shell { padding: 20px 16px 48px; }
  .sidebar { top: 12px; bottom: 12px; left: 12px; z-index: 70; width: min(320px, calc(100vw - 48px)); box-shadow: 10px 0 32px rgba(10, 14, 40, 0.22); }
  .side-collapsed .sidebar { width: min(320px, calc(100vw - 48px)); transform: translateX(calc(-100% - 24px)); }
  .app:not(.side-collapsed) .side-scrim { display: block; position: fixed; inset: 0; z-index: 65; background: rgba(10, 14, 40, 0.35); }
  .menu-btn { display: inline-grid; }            /* hamburger in the header, hidden on desktop */
  .brand-by, .user-name { display: none; }        /* header gets compact */
  .topbar { padding: 0 14px; }
  .brand-mark { width: 40px; height: 40px; border-radius: 14px; }
}
@media (max-width: 680px) { .shell { padding: 18px 14px 48px; gap: 20px; } }
```
Sidebar contents, top to bottom: collapse toggle (icon button) + primary "New …" button (full width) → small heading with a counter well → search pill (§6.5, height 38px) → list. List items: 36px rounded-square initial tile (`--surface-raised` + `--clay-xs`, radius 12px), title (14px/700, ellipsis), meta line (status pill + relative time, 12px muted), and a right-side slot where a `›` chevron shows at rest and the row's action icon buttons replace it on hover. The active item is pressed in (`--well` + `--pressed-sm`). Remember the collapsed state in `localStorage`.

Spacing scale in use: 4, 6, 8, 10, 12, 14, 16, 18, 20, 22, 24, 26, 28, 32px. Gaps between cards 28px; inside cards 12–26px.

---

## 8. Brand: logo, product name, loading

Assets in `brand/`:
| File | Use |
|---|---|
| `tsl-mark-anim.gif` | **Animated** square mark (bulb → flask). Header logo and footer. 128×128. |
| `tsl-logo-anim.gif` | Animated full logo **with** "THE STARTER LABS" wordmark. Loading screens, sign-in, big progress visuals (≥150px). |
| `tsl-mark.png` | Static mark (apple-touch-icon; error/stopped states — shown greyed out). |
| `tsl-logo.png` | Static full logo. |
| `favicon.png` | Favicon. |

The logo always sits on a **light "logo tile"** so its navy stays legible in dark mode:
```css
.logo-tile { display: grid; place-items: center; background: var(--surface-raised); box-shadow: var(--clay-sm); overflow: hidden; }
html[data-theme='dark'] .logo-tile { background: #f6f0e8; }
.logo-tile img { width: 88%; height: 88%; object-fit: contain; }

/* Header mark */
.brand { display: flex; align-items: center; gap: 14px; min-width: 0; }
.brand-mark { width: 46px; height: 46px; border-radius: 16px; flex: none; }
.brand-mark img { width: 72%; height: 72%; }
.brand-text { display: flex; align-items: baseline; gap: 12px; min-width: 0; }
.brand-name { font-family: var(--display); font-weight: 700; font-size: 21px; line-height: 1.15; letter-spacing: -0.01em; white-space: nowrap; }
.brand-name em { font-style: normal; color: var(--brand-text); }
.brand-by { padding-left: 12px; border-left: 1px solid color-mix(in srgb, var(--ink) 18%, transparent); color: var(--ink-2); font-weight: 600; font-size: 13.5px; white-space: nowrap; }

/* Full-screen loading */
.loading { display: grid; place-items: center; gap: 14px; padding: 120px 0; color: var(--muted); font-family: var(--display); font-weight: 600; }
.loading .logo-tile { width: 150px; height: 150px; border-radius: 40px; }
```
```html
<a class="brand" href="/">
  <span class="brand-mark logo-tile"><img src="/brand/tsl-mark-anim.gif" alt="" /></span>
  <span class="brand-text">
    <span class="brand-name">Tool <em>Name</em></span>   <!-- e.g. "CRO <em>Audit</em>" -->
    <span class="brand-by">The Starter Labs</span>
  </span>
</a>
```
Product names follow the pattern **"[Topic] *[Noun]*"** with the second word in orange. Optional footer: the small logo tile (34px, radius 11px) + "THE STARTER LABS" in display font, 11px, weight 700, `letter-spacing: 0.24em`, uppercase.

While something long is running, show `tsl-logo-anim.gif` in a large logo tile (≈170px, radius 40px) beside the progress; on failure swap to `tsl-mark.png` with `filter: grayscale(1); opacity: 0.55`.

---

## 9. Theming: light/dark switch

1. **No-flash bootstrap** — first thing in `<head>`:
```html
<meta name="theme-color" content="#f3ece3" media="(prefers-color-scheme: light)" />
<meta name="theme-color" content="#0d1230" media="(prefers-color-scheme: dark)" />
<link rel="icon" type="image/png" href="/brand/favicon.png" />
<script>
  (function () {
    try {
      var t = localStorage.getItem('tsl-theme');
      if (t !== 'light' && t !== 'dark') t = window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', t);
    } catch (e) { document.documentElement.setAttribute('data-theme', 'light'); }
  })();
</script>
```
2. **Behaviour:** follow the system setting until the person clicks the toggle; then save `tsl-theme` = `light`/`dark` in `localStorage` and stop following the system. (Use the same key in every TSL tool.)
3. **Toggle** — a pressed pill with a sliding raised knob, sun and moon icons; the active icon is orange. Place it in the header, left of the user menu.
```css
.theme-toggle { position: relative; width: 78px; height: 40px; border: 0; border-radius: 999px; background: var(--well); box-shadow: var(--pressed-sm); cursor: pointer; display: flex; align-items: center; justify-content: space-between; padding: 0 11px; color: var(--muted); }
.theme-toggle svg { position: relative; z-index: 1; transition: color 0.3s var(--ease); }
.theme-toggle .knob { position: absolute; top: 4px; left: 4px; width: 32px; height: 32px; border-radius: 50%; background: var(--surface-raised); box-shadow: var(--clay-xs); transition: transform 0.35s var(--ease); }
html[data-theme='dark'] .theme-toggle .knob { transform: translateX(38px); }
html[data-theme='light'] .theme-toggle .sun,
html[data-theme='dark'] .theme-toggle .moon { color: var(--brand); }
```
```html
<button class="theme-toggle" aria-label="Switch to dark mode" title="Switch to dark mode">
  <span class="knob" aria-hidden="true"></span>
  <svg class="sun" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="currentColor"/><g stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6"/></g></svg>
  <svg class="moon" viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M20.5 14.6A8.5 8.5 0 0 1 9.4 3.5a8.5 8.5 0 1 0 11.1 11.1Z" fill="currentColor"/></svg>
</button>
```
On click: flip `data-theme` on `<html>`, save to `localStorage`, update the `aria-label`.

Third-party widgets (e.g. Google sign-in button) should follow the theme too (Google: `theme: 'outline'` in light, `'filled_black'` in dark).

---

## 10. Motion

- Easing: `var(--ease)` = `cubic-bezier(0.2, 0.8, 0.2, 1)` for everything.
- Durations: hover/press 0.15–0.2s, panels/sidebar 0.3s, theme change 0.35s, bar fills 0.6s, ring 0.9s.
- Hover: lift by `translateY(-1px)`. Press: `translateY(1px)` + `--pressed-sm`. Chevrons nudge 2px in their direction on hover.
- New items appear with `pop-in` (0.22s). Toasts slide up with `toast-in`.
- "In progress": pulsing step dot (`pulse`), blinking status dot (`blink`), animated logo GIF, spinners only inside buttons.
- Respect `prefers-reduced-motion` (the base styles already switch all CSS animation off).

---

## 11. Content and voice

- Sentence case everywhere ("Download Excel", "New audit", "Your audits").
- Buttons are verbs; say exactly what happens ("Open in Google Sheets", not "Export").
- While working, the button label changes ("Preparing…", "Creating sheet…") and the button disables.
- Errors say what went wrong and what to do next, in plain words: "Couldn't load history: <reason>", "Download failed: <reason>". No codes or stack traces in the UI.
- Destructive actions need a second click ("Delete" → "Delete" / "Keep").
- Use the real ellipsis `…` and curly apostrophes `’` in UI text.

---

## 12. Do / don't

**Do**
- Use tokens for every colour, shadow and radius.
- Keep one orange primary button per view.
- Put inputs, tracks and tab bars in pressed wells; put actionable things on raised clay.
- Keep numbers tabular, labels uppercase-small, titles in Quicksand.
- Check every screen in both themes.

**Don't**
- Add borders to cards, buttons or inputs (dividers inside tables/menus are fine: `1px solid var(--line)`).
- Add new accent colours, neon glows, heavy drop shadows or big gradients. If anything looks "glowy", reduce it.
- Use raw `--brand` (#ff6b04) for small text on cream (fails contrast) — use `--brand-text` / `--brand-ink`.
- Put a dark logo straight on the dark background — always use the logo tile.
- Change app behaviour, copy or structure while restyling.

---

## 13. Verification checklist (do this before saying you're done)

1. The project builds and its tests/linters pass exactly as before.
2. Screenshots of every main screen in **light and dark**, at **≈1440px** and **≈390px** wide. Look at them: nothing clipped, no unreadable text, no leftover old-style borders/colours, no layout jumps.
3. Keyboard: Tab through each screen — every control reachable, visible orange focus ring, Esc closes popovers/modals.
4. Contrast: body text and `--muted` text readable on `--surface` and `--well` in both themes (WCAG AA 4.5:1 for normal text).
5. Theme toggle: switches instantly, survives reload, no flash of the wrong theme on load.
6. No console errors; no hard-coded hex colours left in component styles (`grep` for `#` colours outside the token block).
7. Every feature still works the same: forms submit, data loads, buttons do what they did.
8. Report to the user what you changed, what you couldn't map cleanly, and include the screenshots.
