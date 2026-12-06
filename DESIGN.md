---
name: Hindsight
description: A forensic case file for Pine Script strategies. The verdict comes first and the chart is the evidence.
colors:
  uv: "#8b7dff"
  uv-hi: "#a397ff"
  uv-ink: "#121024"
  uv-soft: "rgba(139, 125, 255, 0.18)"
  desk: "#141413"
  sheet: "#1b1b19"
  sheet-2: "#22221f"
  rule: "rgba(236, 232, 222, 0.11)"
  rule-2: "rgba(236, 232, 222, 0.2)"
  ink: "#ece8de"
  ink-2: "rgba(236, 232, 222, 0.76)"
  ink-3: "rgba(236, 232, 222, 0.6)"
  pass: "#6cc788"
  warn: "#f0aa3c"
  fail: "#ef6150"
  code-string: "#e3c08a"
  code-number: "#9fd4b0"
typography:
  display:
    fontFamily: "'Archivo Variable', system-ui, sans-serif"
    fontSize: "clamp(2.3rem, 5vw, 4.25rem)"
    fontWeight: 700
    lineHeight: 1.02
    letterSpacing: "-0.025em"
    fontVariation: "'wdth' 112"
  headline:
    fontFamily: "'Archivo Variable', system-ui, sans-serif"
    fontSize: "clamp(1.75rem, 3.2vw, 2.6rem)"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.015em"
    fontVariation: "'wdth' 112"
  title:
    fontFamily: "'Archivo Variable', system-ui, sans-serif"
    fontSize: "20px"
    fontWeight: 700
    lineHeight: 1.3
    letterSpacing: "-0.005em"
    fontVariation: "'wdth' 112"
  stamp:
    fontFamily: "'Archivo Variable', system-ui, sans-serif"
    fontSize: "clamp(20px, 2.3vw, 30px)"
    fontWeight: 800
    lineHeight: 1
    letterSpacing: "0.04em"
    fontVariation: "'wdth' 125"
  body:
    fontFamily: "'Archivo Variable', system-ui, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.6
    fontVariation: "'wdth' 100"
  label:
    fontFamily: "'Archivo Variable', system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.4
    fontVariation: "'wdth' 90"
  mono:
    fontFamily: "'Martian Mono Variable', ui-monospace, Menlo, monospace"
    fontSize: "12.5px"
    fontWeight: 400
    lineHeight: 1.75
  app-body:
    fontFamily: "'Archivo Variable', system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.45
    fontFeature: "'tnum'"
rounded:
  none: "0px"
  sheet: "2px"
  app-sm: "4px"
  app-md: "6px"
  app-lg: "8px"
  app-xl: "10px"
spacing:
  gutter: "clamp(16px, 4vw, 40px)"
  field-x: "14px"
  cell: "18px"
  stack: "22px"
  column-gap: "56px"
  block: "96px"
  block-mobile: "68px"
  container: "1240px"
components:
  button-primary:
    backgroundColor: "{colors.uv}"
    textColor: "{colors.uv-ink}"
    rounded: "{rounded.sheet}"
    padding: "0 20px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.uv-hi}"
    textColor: "{colors.uv-ink}"
  button-primary-sm:
    backgroundColor: "{colors.uv}"
    textColor: "{colors.uv-ink}"
    rounded: "{rounded.sheet}"
    padding: "0 14px"
    height: "36px"
  button-primary-lg:
    backgroundColor: "{colors.uv}"
    textColor: "{colors.uv-ink}"
    rounded: "{rounded.sheet}"
    padding: "0 26px"
    height: "52px"
  case-field:
    textColor: "{colors.ink}"
    typography: "{typography.label}"
    padding: "9px 14px 10px"
    rounded: "{rounded.none}"
  exhibit-sheet:
    backgroundColor: "{colors.sheet}"
    rounded: "{rounded.none}"
  verdict-stamp:
    textColor: "{colors.warn}"
    typography: "{typography.stamp}"
    padding: "10px 18px 12px"
    rounded: "{rounded.none}"
  report-cell:
    textColor: "{colors.ink-2}"
    padding: "13px 18px"
  report-total:
    backgroundColor: "{colors.sheet-2}"
    textColor: "{colors.ink}"
  tab:
    textColor: "{colors.ink-3}"
    padding: "13px 16px 12px"
  tab-selected:
    textColor: "{colors.ink}"
  app-button:
    backgroundColor: "rgba(236, 232, 222, 0.05)"
    textColor: "{colors.ink}"
    rounded: "{rounded.app-sm}"
    padding: "0 12px"
    height: "30px"
  app-button-primary:
    backgroundColor: "{colors.uv}"
    textColor: "{colors.uv-ink}"
    rounded: "{rounded.app-sm}"
    height: "30px"
  app-field:
    backgroundColor: "rgba(236, 232, 222, 0.05)"
    textColor: "{colors.ink}"
    rounded: "{rounded.app-sm}"
    padding: "0 10px"
    height: "30px"
---

# Design System: Hindsight

## Overview

**Creative North Star: "The Case File"**

Each surface reads as a forensic report on one strategy. Graphite report sheets lie on a slightly darker graphite desk. The neutrals are warm, with no blue cast. Structure comes from hairline rules that behave like the fields of a printed form, and each label sits inside its own field. The verdict leads the page and the chart is presented as the exhibit that supports it. Nothing glows and nothing floats. The page earns trust because it reads like paperwork.

The page is dense but calm: one sans family set at several widths, tabular figures throughout, and a single UV-violet accent working like a forensic lamp. It marks what you can act on and the line of the strategy being examined. Verdict inks (amber, green, red) carry meaning and nothing else. They appear only as stamps and status glyphs. The app at `/app` uses the same tokens in dark mode. Its one sanctioned exception is frosted glass on the overlays that float above the live chart, which the owner kept on purpose because the chart has to stay readable through them.

Confirmed rejections (PRODUCT.md anti-references): gradient text, aurora blobs, neon glows, glass cards on content surfaces, bento grids of icon tiles, pulsing badges, fake OS windows, stat strips, marquees, and the centred gradient hero laid over a product screenshot.

**Key Characteristics:**
- Graphite desk/sheet layering with warm ink; dark by default.
- Hairline rules as form fields; labels inside the field, not above floating values.
- One accent (UV violet) for actions, focus and the strategy line.
- Verdict inks only as stamps and status glyphs.
- Archivo Variable everywhere; the width axis expands for headings and the stamp.
- Square corners, 2px at most on landing controls; no shadows on content.

## Colors

The palette is warm graphite with one cold lamp: neutrals built from a single warm ink (#ece8de) at different opacities, plus one violet accent.

### Primary
- **Forensic UV** (`uv`): primary buttons, focus outline (via `uv-hi`), the selected-tab underline, step numerals, the strategy's EMA line on the exhibit chart, and the brand mark. It is never used for decoration.
- **UV Bright** (`uv-hi`): the hover state of primary buttons, the focus ring, code keywords and endpoint links.
- **UV Ink** (`uv-ink`): text on violet fills. It is a near-black with a violet tint, never pure black.
- **UV Wash** (`uv-soft`): in the app only, for selection fills and the focus halo on fields.

### Tertiary (verdict inks)
- **Reliable Green** (`pass`): the Pass status glyph, the won-trade key and the "copied" confirmation.
- **Doubtful Amber** (`warn`): the verdict stamp, Warning glyphs and the doubtful verdict in the report total.
- **Overfit Red** (`fail`): negative figures (`.neg`) and the lost-trade key.

### Neutral
- **Graphite Desk** (`desk`): the page background, sticky nav and tooltip ground. The app's `--bg` and chart background use the same value.
- **Report Sheet** (`sheet`): the surface of exhibits, tables, code sheets and terminal sheets (app `--bg-elev`).
- **Sheet Fold** (`sheet-2`): a darker sheet for table totals, inline code, and the hover state of copy buttons.
- **Hairline** (`rule`): every field divider and sheet border.
- **Strong Hairline** (`rule-2`): the top rule of a form block (case head, ledger, FAQ), tooltip borders and scrollbar thumbs.
- **Warm Ink** (`ink`), **Ink 76** (`ink-2`), **Ink 60** (`ink-3`): text in three steps: primary, body/secondary, and labels/captions.
- **Code String** / **Code Number** (`code-string`, `code-number`): syntax colours for Pine and the terminal. They appear only inside mono sheets.

### Named Rules
**The Forensic Lamp Rule.** UV violet marks only actions, focus, selection and the strategy line under examination. A violet element that cannot be clicked and is not the strategy is a defect.

**The Ink-As-Evidence Rule.** Green, amber and red appear only as verdict stamps, status glyphs, trade keys and signed figures. They never fill a background panel or tint a card.

**The Warm Graphite Rule.** Neutrals derive from the warm ink rgb(236, 232, 222) laid over the near-neutral graphite desk. Blue-grey neutrals do not belong here.

## Typography

**Display Font:** Archivo Variable (with system-ui, sans-serif)
**Body Font:** Archivo Variable, same family at normal width
**Label/Mono Font:** Martian Mono Variable, only for code and measured figures on chart tooltips and axes (the app currently uses the system mono stack)

**Character:** A single grotesque family does all the work, and its width axis is the hierarchy device. Headings and wordmark set at 112% width, the stamp at 125%, text at 100%, and form labels condensed to 90%. The result reads like a typeset report, not a marketing page.

### Hierarchy
- **Display** (700, clamp 2.3–4.25rem, 1.02, width 112%): the case title only, the one H1 that states the verdict.
- **Headline** (700, clamp 1.75–2.6rem, 1.08, width 112%): section heads. The closing CTA scales up to clamp(2rem, 4.4vw, 3.6rem) with a max of 18ch.
- **Title** (700, 19–20px, width 112%): ledger terms, findings headings and the figure number ("Exhibit A").
- **Body** (400, 17px/1.6; 16px under 720px): prose in `ink-2`, capped at 46–68ch. The lede is set at 18px.
- **Label** (400–500, 13px, width 90%, `ink-3`): field labels in the case head, the tester grid and table headers. Sentence case, never uppercase.
- **Stamp** (800, clamp 20–30px, width 125%, +0.04em, uppercase): only the verdict word, on the stamp and in the report total.
- **Mono** (400, 12.5–13px, 1.75–1.8): code sheets, the terminal, chart tooltips (12px) and axis labels (500 11px).

### Named Rules
**The Width-Axis Rule.** Hierarchy comes from `font-stretch` first, then weight. Use 90% for labels, 100% for text, 112% for headings and 125% for the verdict. A second display family is never added.

**The Tabular Figures Rule.** Every measured number uses `tabular-nums lining-nums`. In the app, the whole body sets `tnum`.

**The Uppercase-Is-A-Verdict Rule.** Uppercase is reserved for the verdict word. Labels, buttons and headings stay in sentence case.

## Layout

The landing page uses a centred 1240px container with a fluid gutter of clamp(16px, 4vw, 40px). Sections are full-width bands separated by a single top hairline and padded 96px vertically (68px on mobile). The closing band uses 104/112px. Each section opens with a two-column head, the H2 left and its explanation right, both aligned to the bottom (gap 56px). Split sections use 0.9fr/1.1fr columns for copy and evidence sheet. Ledgers and the FAQ use a 0.38fr/1fr term/definition grid.

The case head is a single row of form fields (grid 1.5/1.3/1.5/0.7/0.9fr) between a strong top rule and a plain bottom rule. Fields are separated by vertical hairlines, and the first field sits flush left. It reflows to three columns under 1080px and to two under 720px, where the first field spans the full row. Below 1080px every two-column head and split collapses to one column. Below 720px the report table becomes stacked grid cards and the nav links hide.

The app is a full-height chart workspace (13px base, body does not scroll) with panels and bars laid over the chart.

## Elevation & Depth

Landing surfaces are flat. Depth comes from tonal layering only: sheet (#1b1b19) on desk (#141413), with sheet-2 used for a fold. The verdict stamp is the only element that sits over the chart, on an 88% sheet wash so the chart shows through faintly. The tooltip is a desk-coloured box with a strong hairline and no shadow.

The app keeps the same flat layering for content. Its floating chart overlays (top bar, side panel, popovers and the chart library's own dialogs and menus) use frosted glass and soft ambient shadows, so the price action stays visible through controls.

### Shadow Vocabulary (app overlays only)
- **Overlay** (`box-shadow: 0 1px 0 rgba(255,255,255,0.04) inset, 0 20px 50px -20px rgba(0,0,0,0.7), 0 2px 8px rgba(0,0,0,0.35)`): panels floating above the chart.
- **Popover** (`box-shadow: 0 30px 80px -20px rgba(0,0,0,0.8), 0 0 0 1px rgba(255,255,255,0.08)`): menus and dropdowns.
- **Glass** (`backdrop-filter: saturate(180%) blur(8px)` over `rgba(27,27,25,0.5)`): on a pseudo-element, so nested popovers can still blur the chart.

### Named Rules
**The Paper-Has-No-Shadow Rule.** Report surfaces (sheets, tables, exhibits, landing controls) never carry a shadow, glow or blur.

**The Glass-Over-Chart-Only Rule.** Frosted glass is allowed only on app overlays that float above the live chart. It never appears on the landing page, on content cards or on report sheets.

## Shapes

The form language is square and ruled. Sheets, exhibits, fields, tables, stamps and tooltips have 0 radius. Landing buttons and inline code take 2px. The verdict stamp is a 3px border with a 1px outline offset 3px, a double ruled frame like a rubber stamp (2px border on mobile). Dividers are always 1px hairlines; the only 2px line is the selected-tab underline in UV. Icons are inline SVG strokes (2.2 stroke on 24 grid) drawn as masks in currentColor. The brand mark is a rounded violet square holding three ascending bars and a hindsight bar above them.

In the app, the radius scale runs 4/6/8/10px for dense controls on the chart.

## Components

### Buttons
Solid, square and confident. The action is always violet and never ghosted on the landing page.
- **Shape:** near-square (2px).
- **Primary:** UV fill, UV-ink text, 650 weight at 105% width, 15px. Heights are 36 (small, used in the nav), 44 (default) and 52 (large, the hero action).
- **Hover / Focus:** fills with UV Bright over 0.18s ease-out and presses down 1px on active. Focus shows a 2px UV Bright outline at a 3px offset.
- **Arrow link (secondary):** ink text, underlined in `rule-2` with an SVG arrow that moves 3px right on hover. It sits beside a primary button and never replaces it.
- **App:** 30px high, 4px radius, a translucent ink fill (5%, 9% on hover). The primary variant uses UV, the ghost variant is transparent, and the icon variant is 30×30.

### Case Head (signature)
- A form row as a `dl`. Each field has a condensed label in `ink-3` (13px) with its value directly below at 15px/550, clipped with an ellipsis. Fields are separated by vertical hairlines and closed by a strong top rule.

### Exhibit (signature)
- A sheet-filled figure with a hairline border. Its canvas chart shows price in warm ink at 1.25px, the strategy line in UV, and trade spans shaded with verdict inks. The `figcaption` sits under a hairline and opens with a Title-weight figure number. If the chart cannot load, it shows a plain text fallback instead of a broken canvas.
- **Motion:** the chart draws left to right once over 1.6s, easing out exponentially. Then the stamp lands: from scale 1.14 with a 3px blur to rest over 0.42s ease-out. It runs once and is skipped under reduced motion.

### Verdict Stamp (signature)
- The verdict word is uppercase at 125% width in the verdict ink, with the score below it. It has a double ruled frame and an 88% sheet wash, and sits on the exhibit's top-left corner (26px/30px; 14px on mobile, where it switches to an inline row).

### Report Table
- A sheet with a hairline border. Rows are divided by hairlines, the header uses condensed labels, and row heads are 600 ink. Score cells are right-aligned and tabular. The total row sits on Sheet Fold under a strong rule. Status cells pair an SVG glyph with a word in its verdict ink. Below 720px each row becomes a two-column grid card.

### Tabs and Copy Bar
- Text tabs in `ink-3` (600, 14px) with a 2px transparent underline. The selected tab is ink with a UV underline. A copy button sits flush right, separated by a vertical hairline, and confirms in Reliable Green.

### Ledger and Ruler
- The ledger is a definition list of tools: Title-weight terms and `ink-2` definitions between hairlines. The ruler is a timeline of hairline ticks with alternating tall and short drops and labels hung from them.

### Inputs / Fields (app)
- **Style:** 30px high, 4px radius, a hairline border and a 5% ink fill.
- **Focus:** the border shifts to 60% UV and gains a 3px UV Wash halo, and the fill clears.

### Navigation
- **Landing:** a sticky desk-coloured bar with a hairline bottom (60px; 56px on mobile). The wordmark is set at 112% width. Section links are `ink-2` and turn ink on hover, and the small primary button sits on the right. Below 720px the links hide.
- **App:** a frosted top bar and side panel float over the chart, with glass popovers that enter with a short translate and scale (0.26s).

## Do's and Don'ts

### Do:
- **Do** build every surface from desk → sheet → sheet-2 layering and 1px hairlines in `rule` / `rule-2`.
- **Do** put labels inside their ruled fields (13px, 90% width, `ink-3`), with the value directly below.
- **Do** reserve UV violet (#8b7dff) for actions, focus, selection and the strategy line.
- **Do** use the width axis for hierarchy: 112% for headings, 125% only for the verdict.
- **Do** set every measured figure in tabular lining numerals, and take every figure from a real run or live data.
- **Do** keep landing corners at 0 or 2px.
- **Do** honour reduced motion: the signature chart trace and stamp press run once, or not at all.

### Don't:
- **Don't** use gradient text, aurora blobs, neon glows, bento grids of icon tiles, pulsing badges, fake OS windows, stat strips or marquees.
- **Don't** put glass, blur or shadows on landing or report surfaces. Glass belongs only to app overlays that float above the chart.
- **Don't** use green, amber or red as fills or decoration. They are verdict inks only.
- **Don't** add a second accent hue or a blue-grey neutral.
- **Don't** set labels, buttons or headings in uppercase. Uppercase is the verdict's.
- **Don't** add a second display family. Archivo at its widths does all display work.
