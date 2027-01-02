# MergeBrief design rules

The rules a frontend change in `apps/web` must follow. Each rule names the token or value to use.

- The values live in `apps/web/src/styles/tokens.scss`. Where this file and the tokens disagree, the tokens win and this file is corrected.
- `apps/web/docs/styling.md` holds the stylelint mechanics: units, which properties must read a token, and how a disable is written.

## Principles

- One dark Graphite palette. There is no light theme.
- Flat surfaces. Depth comes from brightness steps and 1px hairlines. A list is one container with dividers, never a card per row.
- No backdrop blur. Bars and panels that sit over content take an opaque fill.
- One accent, one brand colour, four state colours and one highlight pair for what a revision changed. There is no info colour: a note that is none of these is neutral.
- Every colour, font size, radius, shadow, spacing step, duration and `z-index` reads a token.

## Colour

### Using tokens

- A component reads a semantic token (`--color-*`). Primitives (`--gray-*`, `--accent-400`, `--green-400`, `--vermilion-500` and their kin) stay inside `tokens.scss`.
- A token is named for its role, never for its value.

| Role         | Token                  | Where it goes                                                                   |
| ------------ | ---------------------- | ------------------------------------------------------------------------------- |
| Ground       | `--color-ground`       | The page and the Header.                                                        |
| Focus ground | `--color-focus-ground` | Read-through. Black, one step below the page.                                   |
| Chrome       | `--color-chrome`       | The Brief header's compare row and the sidebar's column, panel and narrow bar.  |
| Card         | `--color-card`         | The Brief's reading cards. `--color-card-sunken` frames a block inside one.     |
| Well         | `--color-well`         | The diff's code area, a step below Surface 1.                                   |
| Surface 1    | `--color-surface-1`    | Cards, lists and code blocks.                                               |
| Surface 2    | `--color-surface-2`    | Hover and the URL box.                                                          |
| Surface 3    | `--color-surface-3`    | Menus, toasts, pressed rows and the keyboard cursor row.              |
| Dialog | `--color-dialog` | Dialogs, their sticky footers and sheets. Use `--color-dialog-edge` for the frame and `--color-dialog-detail` for supporting text. |
| Scrim        | `--color-scrim`        | Behind dialogs and sheets.                                                      |
| Text 1       | `--color-text-1`       | Headings, and titles that need the reviewer.                                    |
| Text Soft    | `--color-text-soft`    | Reviewed titles, chip text and reading prose.                                   |
| Text 2       | `--color-text-2`       | Second lines, labels and quiet icons.                                           |
| Text 3       | `--color-text-3`       | Placeholders, unreachable rows and line numbers. The floor for readable text.   |
| Decorative   | `--color-decorative`   | Separators, and the mark over an empty state. Never text.                       |
| Line         | `--color-line`         | Dividers and default borders.                                                   |
| Line Strong  | `--color-line-strong`  | The borders of buttons, filters and menus.                             |
| Control Edge | `--color-control-edge` | A control drawn by its edge or as a bare bar, at rest: text fields, selects, checkboxes, the URL box, a sidebar group line and a chunk strip mark. It holds 3:1 against every surface. |

### Accent and brand

- `--color-accent` is a white: chroma 0 at 91% lightness. It draws focus rings, links, pressed and active controls, the selected diff row, the comment cue on a hovered or focused diff line, a changed filter's value and the current page.
- The accent is never a primary button's fill, a state or decoration.
- **The Brand Colour Rule.** `--color-brand` appears in three places only: the mark, the fill of the one primary action in a view, and the Brief header's review progress bar. It is never a state, a link, focus or selection.
- One primary button per view. Its label is `--color-on-brand`. Hover takes `--color-brand-strong`; press mixes 12% of `--color-ground` into that. A primary only darkens.

### States and tints

- Four state colours with fixed meanings: `--color-positive` (open, added), `--color-merged` (merged), `--color-negative` (closed, failed, deleted, errors, destructive actions) and `--color-warning` (look here, or this brief may be wrong).
- `--color-warning` is for warnings only. A change to read, such as new commits, takes the accent tint.
- A state fill is the state colour over transparent at one of four strengths: `--tint-faint` 5%, `--tint-subtle` 8%, `--tint-medium` 12% and `--tint-strong` 18%.
- Read a `--color-<state>-tint-<strength>` token, such as `--color-warning-tint-medium`. A fill whose colour varies per element mixes that colour at a `--tint-*` strength, as `Badge` does with `--badge-color`.

### Revision highlight

- `--color-revision-text` on `--color-revision-fill` is a peach pair with one meaning: a revision changed this. It says nothing about whether the change is good, open or wrong, so it is not a state.
- It appears in two places, both on the Brief page while a comparison is on: the words of the explanation that the revision changed, with the legend line that names the fill, and the newer end of the revision range above the changes.
- Always the pair. The fill sits only under `--color-revision-text`, and that text sits only on the fill. A part that belongs to the pair, the legend's swatch edge or the range's connector, mixes the two tokens and adds no third value.
- It marks content, never a control. What the reader can act on keeps the accent: focus, selection, a pressed control, and a chip that says there is something new to read.
- A state colour is a saturated ink for words and marks. The highlight is a quiet fill under words at a fifth of the brand's chroma, and never tints a badge, an icon or an edge.
- The fill is 1.64:1 against Card, too faint to carry the meaning alone. Its legend names it, and forced colours swap it for `Highlight` with an underline.
- A fill is silent to a screen reader, so every marked range in the explanation speaks its own start and end: hidden generated text on the mark, which a copy of the words does not carry.
- The primitives `--peach-100` and `--peach-700` keep a fixed hue of 44 degrees. They do not follow `--theme-hue`.

### Concern

- One hue per concern: `--color-concern-implementation`, `-test`, `-doc`, `-spec`, `-config` and `-generated`. `--color-concern-unattributed` is the one neutral.
- Marks only. A concern colour draws a dot or a split segment, never words.
- Set it with `mixins.concern-color`, which reads `data-concern` and publishes `--concern-color`.
- In vocabulary order, neighbours alternate light and dark. Hue alone parts some pairs, so a concern mark always sits beside its concern's name.
- A new concern adds a token and a branch in the mixin. The contrast test fails without either, and holds every concern colour at 3:1.

### The One Hue rule

- The theme is four numbers in `tokens.scss`: `--theme-hue` (286), `--accent-l` (91%), `--accent-c` (0) and `--gray-c` (0).
- The accent and every grey derive from them in OKLCH at fixed lightness steps, so the palette moves together and every contrast holds.
- A new grey is an `oklch()` step on `--gray-c` and `--theme-hue`, never a hex. No component states the hue.

### The Tinted Grey rule

- Neutral greys share a single chroma, `--gray-c`. Decorative and raised edges double it. Ground, chrome and the text scale take a third.
- Changing `--theme-hue` moves every grey at the same lightness. Setting `--gray-c` to 0 makes every grey neutral without touching the accent.
- Surface 3 sits below Line in lightness on purpose: a menu's fill is darker than the hairline that edges it.

### The Four Lanes Rule

- Green, violet, crimson and amber belong to the states. The brand owns the vermilion lane. A hue inside a lane reads as that state or as the brand.
- A state, concern or revision colour within 20 degrees of the brand's OKLCH hue sits at least 0.05 darker in lightness, or at no more than 75% of the brand's chroma. `lane-separation.test.ts` holds this. The revision pair sits 13 degrees from the brand and passes on chroma: 0.04 and 0.05 against the brand's 0.23.
- A new colour picks a hue outside the lanes, or passes that test.

## Contrast

`contrast.test.ts` holds every line below against the tokens. A new text, surface or mark token joins that test's lists.

- **Words 5:1** or better on every surface (Ground, Surface 1, 2 and 3, and Dialog), and 5.5:1 on the page and the list (Ground and Surface 1). The accent and the state colours also set words, so they are held at the same two lines.
- **Marks 3:1** or better on every surface: the concern colours and the brand mark.
- A form control's edge at rest is 3:1 or better on every fill a control sits on or holds, the Inbox's selected row included.
- **Exception at the AA line (4.5:1): the selected diff row.** It lifts the well by 14% of the accent (`--diff-selected-tint`) and its number cells by 24% (`--diff-selected-gutter-tint`). Code and syntax colours read against the row, and the numbers in Text 1 against the number cells, at 4.5:1 or better.
- The revision highlight's text on its fill is held at 5.5:1. It measures 8.64:1.
- Also held at 4.5:1: the white label on `--color-brand` and `--color-brand-strong`, and a badge's words on their own tint over every surface, at rest and under the pointer.

## Typography

- `--font-sans` (IBM Plex Sans) everywhere. `--font-mono` (IBM Plex Mono) only under the Code Only Rule. Hierarchy comes from size, weight and the step from Text 1 to Text 2, never a second typeface.
- Both are self-hosted through `@fontsource`, loaded in `styles/app.scss` at 400, 500 and 600. Use no other weight.
- Ten sizes, stated in rem so they follow the reader's browser font size:

| Token           | Size | For                                                                             |
| --------------- | ---- | ------------------------------------------------------------------------------- |
| `--font-size-glyph` | 11px | Key caps, and a single character or a count drawn inside a fixed box: an avatar's initial, a count bubble, a phone's diff line numbers. Never a word. |
| `--font-size-1` | 12px | Badges and meta rows. The smallest step for words.                              |
| `--font-size-2` | 13px | Sentences in the interface, control labels and code.                            |
| `--font-size-3` | 15px | Row titles, section titles and reading prose.                                   |
| `--font-size-overview-body` | 16px | Brief Overview prose, up to 90ch. The expanded changelog keeps 15px text and a 74ch limit. |
| `--font-size-4` | 18px | Section and panel titles at weight 600, and the lead line. On the Brief page, a change's title and a heading inside the Overview. What a revision changed is a full sentence at this size, so it reads at weight 400. |
| `--font-size-5` | 20px | Focus panel titles and the Header lockup. |
| `--font-size-section-title` | 22px | Every section heading on the Brief page at weight 600: the explanation's sections, the Overview's heading beside the stats card, Code review and change group card titles. |
| `--font-size-6` | 24px | The Brief header's pull request title.                                          |
| `--font-size-7` | 26px | Page titles at weight 600. Use `--font-size-6` for a compact title. |

- Line height reads a `--line-height-*` step: control 1, display 1.1, heading 1.2, group-title 1.25, compact 1.35, body 1.5, reading 1.7. A row whose height other code counts sets a fixed line box with `functions.to-rem()`.
- `--font-size-root` is the body's 14 to 15px clamp. It is not a step; a component names a step.
- With an explanation on the page, the heading that leads it, the explanation's headline or the Overview's while only an older one is there, takes `mixins.lead-heading`: 24 to 29px with its column. It and the root size are the only fluid values.
- The Brief page's reading column has three heading steps and no others: the lead heading, `--font-size-section-title` for every section, and `--font-size-4` for a title inside a section. Only `SectionHeading`, the section heading with a count beside it, steps down: in a column under 340px wide it takes `--font-size-4`, and every other section heading keeps its size.
- Intent check uses 16px for the claim and 15px for the evidence. Change group cards use `--line-height-group-title` and −0.02em letter spacing. The focus panel keeps its 20px heading.
- Change group cards leave 13px above the description and use 1.55 line height. The counter uses Text Soft at weight 500 on a 1.4 line.
- A text field includes `mixins.touch-field-text`, which sets 16px on a coarse pointer so the browser does not zoom into the field.
- **The No Shouting Rule.** No all-caps labels and no small caps. `text-transform` is not used.
- **The Code Only Rule.** Mono is for code and what identifies code: inline code, code blocks, diffs and their line numbers, file paths, commit hashes, branch names, model ids and key caps. Counts and positions set in the sans with `font-variant-numeric: tabular-nums`.

## Spacing and layout

- Spacing reads `--space-*`: 2, 4, 6, 8, 10, 12, 14, 16, 24, 32, 48 and 64px. The 6, 10 and 14px steps are `--space-2-5`, `--space-3-5` and `--space-4-5`.
- Group blocks, do not space them evenly. Leave more space above a heading than below it.
- A page column is 1080px wide at most, centred by `--page-gutter`: 24px at least, 16px under 760px. The Header shares the gutter.
- The Brief page starts with the Overview beside the stats card, as wide as the toolbar, also while an explanation is written or has failed. With an explanation on the page, an older one included, the explanation, the Overview and Code review share one centred column, `--brief-column-max` (1288px) wide at most. The code under it takes the full width in both.
- The Header is one `--header-h` (52px) tier with a `--color-line` hairline under it and no fill of its own.
- **The Header lockup.** One link holding the mark in `--color-brand` at 1.3em beside the wordmark, set at `--font-size-5` in `--color-text-1`. The gap between mark and wordmark is 0.4em, so it scales with the wordmark.
- Breakpoints come from `mixins.for-breakpoint`: `small-mobile` 760px, `mobile` 880px, `tablet` 1120px and `landscape-height` 500px. `breakpoints.test.ts` holds each equal to its TypeScript copy. A phone is `mixins.for-phone`: 880px wide or less, or the sideways shape in `mixins.for-landscape-phone`.
- On the Brief page, anything that must sit clear of the pinned stack reads `--sticky-stack-h`. Do not re-add its parts.
- `z-index` reads `functions.get-z-index("<layer>")`. The order is the `$z-layers` list in `styles/_functions.scss`, lowest first, with the toast on top. A new overlapping thing takes its own entry.

## Shape and elevation

- Corners: `--radius-xs` 2px (bars and markers), `--radius-sm` 4px (key caps and small checkbox details), `--radius-chip` 6px (chips, badges, tooltips), `--radius-md` 8px (buttons, fields, segmented controls, toasts) and `--radius-lg` 12px (cards, lists, menus, dialogs, a sheet's top corners). `--radius-circle` is for avatars and dots, `--radius-pill` for pills, grips and scrollbar thumbs.
- An inner corner is its surface's radius less its inset: `functions.inner-radius()`. Count the 1px border in the inset. Round only exposed edges. Interior rows, dividers and pinned joins meet squarely.
- Shadows appear only on what floats or invites input: `--shadow-float` (menus, popovers, callouts, dialogs), `--shadow-sheet` (sheets, the toast), `--shadow-raised` (raised in place), `--shadow-tooltip` (compact callouts), and `--shadow-lift` with `--shadow-lift-focus` (the URL box). Build a ring or an edge bar with `functions.ring`, `functions.inset-ring` or `functions.edge-bar`.
- **The Mechanism Gradient Rule.** A gradient never colours a surface. It appears only as a mechanism: a sweep, a skeleton shimmer, a scroll-edge shadow, a mask or fade, a hatch, the progress bar's ramp.

## Icons

- One family, Phosphor at the Bold weight, one file per icon: `apps/web/src/components/icons/<phosphor-name>.svg`. The brand marks are the exception: the provider marks (`anthropic`, `claude-code`, `cursor`, `openai`, `openrouter`) are each provider's official logo, for the provenance badge and the Connections list, and `notion`, `jira` and `github-mark` are the simple-icons drawings of those brands, for the Connections list. A new icon also joins `IconNames` and the glyph map in `components/Icon`.
- Render through `Icon`. Three sizes: 12 in a chip, 14 in a control, 16 in a row or a state. Colour is `currentColor`, set by the site's token.
- Direction by rotation: one drawing per shape, turned in quarter steps with `rotation`. No mirrored files.
- An arrow says where a control takes the reader. `arrow-up-right` leaves for another site or a new tab. `arrow-elbow-down-right` moves within the page. `caret-down` belongs to what opens in place and never marks a jump.
- Without `label` an icon is decorative and `aria-hidden`; the control or row around it carries the name. With `label` it takes `role="img"`.
- The mark and the wordmark are committed files outside the set: `mergebrief-mark.svg` and `mergebrief-wordmark.svg`.

## Components

Shared primitives live in `apps/web/src/components`. Use one before writing a raw element.

### Buttons

- `Button` variants: `primary`, `secondary` (the default), `quiet`, `danger`, `ghost` and `ghost-danger`. Sizes: `md` and `sm`.
- Corner `--radius-md`. Secondary is transparent with a `--color-line-strong` border.
- Ghost danger uses negative text. Hover uses `--color-negative-hover` on `--color-negative-tint-faint` so it stays legible on selected rows.
- Danger is outline only: `--color-negative` text and edge. Under the pointer the text steps to `--color-negative-hover` on `--color-negative-tint-medium`, which holds it on the words line. In dialogs use `--color-dialog-danger` and `--color-dialog-danger-edge` for the enabled action only. Keep Cancel neutral and Submit primary.
- Ghost and `IconButton` have no edge or fill, in Text 2. Hover lifts the ghost to Surface 3 and the icon to Surface 2 with Text 1.
- Press: `Button`, `IconButton` and the filter trigger scale to 0.97 over `--motion-fast` on the entrance curve. Rows and toolbar buttons step their background instead. Hover changes colour, never a control's position.
- Disabled buttons keep a subdued fill and muted text. Keep the focus ring at full strength on `aria-disabled` controls and preserve any explanation on attempted activation.
- Off, for words and key caps that name something unavailable right now: the words step down to `--color-text-3` and the cap lies flat (`Kbd`'s `inactive`). Never opacity, which takes the words under the contrast they hold everywhere else.
- `Checkbox`: one size, an 18px box with a 1px `--color-control-edge` edge and `--radius-xs` on Well. Checked or mixed, it takes an accent edge, Surface 3 and an accent tick or dash 2px thick. A caller's `className` lands on its label.
- Receipt tabs underline the current section. Sidebar tabs, editing modes and segmented choices use a recessed track and an inset selection. Keep the focus ring independent of selection and the vertical rail unboxed. Use the same 8px track, 2px inset, 1px edge and 5px inner corners for all densities. Pointer changes use `--motion-tab` (160ms). Keyboard focus and reduced motion give immediate feedback.
- Read-through uses Text 3 for the resting title. Keep the status and Submit at full contrast.
- The reading toolbar rests on the page ground with quiet actions and a neutral filled Start read-through button. Pin it on opaque chrome with a single divider.

### Lists and rows

- Container: Surface 1, a 1px `--color-line` edge, `--radius-lg`, and `--color-line` dividers between rows.
- A row is 56px tall at least, with two lines: the title at `--font-size-3`, weight 500, on a 20px line; the second line at `--font-size-2` in Text 2 on an 18px line.
- A row that holds one line is 40px tall: a file's header in a diff list, where the path, the counts and the fold control share that line.
- **An Inbox row leads with two 20px columns**: the checkbox, then the review mark. The columns are set in rem, so they grow with the text as the tap areas over them do. The header over the list sits on the same columns, so its count starts where the titles do. On a coarse pointer the checkbox's 44px tap area lies over the near side of the mark, and the mark keeps 24px of its own.
- **Inbox rows at 760px and above** use a 16px title at weight 500 on a 22px line, a 4px gap to the metadata and 12px of padding above and below. The row measures 68px plus the divider between rows.
- **Inbox rows under 760px** keep 8px of padding above and below. The 15px title takes up to two 20px lines beside the actions, the metadata takes the line under both and ends with the states, the chips take a line of their own under the metadata, and a held reason takes up to two lines of its own below. A row with a one-line title measures 70px plus the divider. Every slot truncates past its budget, so rows of the same content keep one height. The author and the repository shorten with an ellipsis before the number does. Where the list is narrower than 23rem (a phone up to 399px wide at the default text size, a wider one with larger text) the states leave the metadata line for a line of their own after the row's last, so the number keeps its room; such a row is one 18px line and a 4px gap taller. Where the list is narrower than 17rem (a 320px phone from a 17px default text size, a 375px one from 20px) the actions leave the title's line too, for a line of their own at the row's end, and the title runs the row's width: beside the title they would leave it nothing at twice the default text size. The first line is 32px tall at least with or without the actions on it, so the checkbox's 44px tap area, centred on that line, stays inside its own row.
- The title is Text 1 when the row needs the reviewer and Text Soft otherwise.
- Hover is Surface 2 and press is Surface 3. The keyboard cursor is Surface 3 plus a 1px inset ring in `--color-cursor-ring`, and never animates.
- A ticked Inbox row takes `--color-accent-tint-medium` over the list, under the pointer and the cursor too. Its failed label steps up to `--color-negative-hover`, and the inline code in a title stepped down to Text 3 drops its wash, so every word on the row keeps 5:1.
- When the page itself loads on the Inbox, or an empty Inbox gets its first rows, every row fades up 6px, 30ms after the row above it. A page of more than eleven rows shortens that step so its last row starts within `--motion-slow`, and the whole entrance ends within two. A move inside the app, such as the way back from a Brief, shows the rows at once, and so do a list that takes a failed load's place and reduced motion.

### Chips and badges

- `Chip`: `--radius-chip`, a fill of Text 1 at 7%, weight 500, Text Soft, 26px tall at least. The `fact` variant is 20px tall.
- A pressed or changed chip takes `--color-accent-tint-subtle` behind `--color-accent-edge`, with accent text. A warning chip sits on `--color-warning-tint-medium` and takes `--color-warning-tint-strong` under the pointer.
- `Badge`: `--radius-chip`, `--font-size-1`, weight 500, its own colour at `--tint-subtle`, the words in their own case.

### Filters and pager

- Filter trigger: 30px tall, `--radius-md`, a `--color-line-strong` border, Surface 2 under the pointer. A changed filter takes `--color-accent-tint-subtle`, `--color-accent-edge` and an accent value.
- `ToolbarButton` wears the same edge and corner. Active takes the accent tint; a mixed state adds a dashed edge, so it never rests on colour alone.
- **The pager.** Numbered 30px squares: 30px tall and 30px wide at least, a `--color-line-strong` border and `--radius-md`. The current page takes `--color-accent-tint-medium`, `--color-accent-edge` and accent text.

### Floating surfaces

- Menus, popovers and interactive callouts use Surface 3. Descriptive callouts use Surface 2 with a matching arrow. Both use a `--color-line-strong` border, `--radius-lg` and `--shadow-float`. Build them on `Popover`, `Menu`, `Dropdown` or `Callout`.
- A list too long to hand over whole takes `Dropdown.Search` in the panel: a search field that stays put over rows its source answers a page at a time, in a panel 320px wide. The row the arrows are on takes the pointer's fill and the cursor ring.
- A dropdown that picks a form value opens from `Dropdown.FieldTrigger`, drawn as a field: the chosen row's mark and label, a caret at the end, the field's own height and border.
- A compact callout is the tooltip: `--radius-chip` and `--shadow-tooltip`. It opens after a 350ms pointer rest, and a preview card after 150ms; one that opens on keyboard focus opens at once. Within 600ms of one leaving, the next opens with no delay and no entrance.
- Dialog (`Modal`): Dialog fill, a `--color-dialog-edge` border, `--radius-lg`, `--shadow-float`, 24px padding, 460px wide (560px for the wide box, 680px for the review editor), over the scrim.
- Bottom sheet: `mixins.bottom-sheet-chrome`. Dialog fill under a `--color-dialog-edge` top edge, `--radius-lg` top corners, `--shadow-sheet`, half the viewport tall. It rises and changes height over `--motion-slow` on one curve, and leaves over `--motion-fast`. Its handle follows a drag: a quarter of the sheet's height or a flick takes a half sheet out and a full one to half, and a tap toggles the two heights.
- Toast: Surface 3, a `--color-line-strong` border, `--radius-md`, `--shadow-sheet`, `--font-size-2` at weight 500, 560px wide at most. It hides with opacity so its live region stays in the accessibility tree.
- URL box: 44px tall, Surface 2, 14px corners (the button’s 8px radius plus its 6px inset), an inset `--color-control-edge` ring plus `--shadow-lift`. When the input has focus it takes Surface 3 and `--shadow-lift-focus`. The submit button has its own focus ring.

## Motion

- Durations: `--motion-fast` 120ms (hover, colour, press, leaving), `--motion-tab` 160ms (inset selections), `--motion-base` 180ms (entering) and `--motion-slow` 320ms (a sheet rising, the first-load rise). Single-purpose durations: `--motion-slide` 260ms, `--motion-spin` 700ms, `--motion-read`, `--motion-flash` and `--motion-sweep` 1.4s.
- **The entrance curve** is `--ease-out`, `cubic-bezier(0.23, 1, 0.32, 1)`: for anything entering and for a press. JavaScript that cannot read the token copies this value.
- On-screen movement takes `--ease-in-out`, `cubic-bezier(0.77, 0, 0.175, 1)`. `--ease-drawer` belongs to the focus panel's slide alone.
- What enters takes 180ms and leaves over 120ms: dialogs and the toast do both. A popover enters with opacity and scale from 0.97, a dialog from 0.98.
- Keyboard movement never animates.
- Reduced motion: `base.scss` limits every transition to opacity, colour and shadow. Anything that moves by transform or keyframes states its own reduced form: a press does not scale, a rise fades in place and a turning ring pulses in place (`mixins.spinner-turn`).

## Accessibility

- Focus is one ring: `mixins.focus-ring` or `mixins.focus-visible`. 2px solid `--color-focus-ring` at a 2px offset, 3px under `prefers-contrast: more`. Never restate its geometry. A diff line, which has no room around it, draws the ring inside its own edge. The one exception is the Markdown field, which marks focus with an accent edge and `--shadow-field-focus`.
- **The Hover Rule.** Every `:hover` sits inside `mixins.hover`, so a tap never leaves one stuck; stylelint holds it. A control that hover reveals needs a touch route.
- A small control grows its hit area to the 24px floor with `mixins.hit-area`. On a coarse pointer the checkbox passes it 44px, an overlay that grows no row. Text that only a screen reader needs takes `.sr-only`.
- Colour never carries a state alone: pair it with words, an icon or an edge style.
- Forced colours: a state drawn by fill alone takes `mixins.forced-selected`, `mixins.forced-current` or `mixins.forced-fill`.
