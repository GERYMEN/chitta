# Stitch Prompt — Redesign Profile & Settings (Tracker)

> Paste the whole block below into Google Stitch. Attach the "before" screenshots
> (Profile sheet x2, Settings x4) as reference images when prompted. Generate two
> screens: **Settings** (full screen) and **Profile** (bottom sheet).

---

## PRODUCT CONTEXT

Design two screens for **Tracker**, a privacy-first personal-finance Android app for
India. It reads bank SMS on-device and builds accounts, transactions, bills and
budgets. No backend, all data local. Currency is Indian Rupee (₹). Tone: calm,
trustworthy, dense-but-clean — a serious money app, not playful.

I am attaching the CURRENT screens as reference. They work but have two problems I
want fixed:

1. **Wasted vertical space / low density.** Every row is its own full-width floating
   card with large outer margins and tall padding, so only ~6 items fit per screen
   and the user scrolls a lot. Make it denser without feeling cramped.
2. **No grouping / flat lists.** Unrelated settings sit in one long flat list with no
   section headers, so related controls are scattered. Group them.

Redesign the layout and visual rhythm. Keep the existing color system and the
rounded, friendly Material 3 feel. Do not invent new brand colors.

## DESIGN SYSTEM (use exactly)

- **Light theme**
  - Background / surface: `#f6faff`
  - Card fill (grouped rows): `#ecf5fe` (surfaceContainerLow)
  - Inner icon-chip fill: `#ffffff`
  - Primary (selected, toggles-on, accents): `#006e14` (forest green)
  - Primary bright (main CTA buttons only, e.g. Save): `#65df46` (lime) with dark text
  - On-surface text: `#141d23`; secondary text: `#3c4b38`; hint/outline: `#6c7b67`
  - Divider: `#bbcbb3` (outlineVariant) at low opacity
- **Dark theme**: provide a matching dark variant (deep neutral background, same green
  accents, lighter text). Both themes required.
- **Shape**: cards radius 16–20px; pill/chip radius full; icon chips 36px circle.
- **Type**: Title/label = semibold ~15–16sp; caption/body = regular ~13–14sp, muted.
- **Iconography**: outline-style Material icons, one per row, inside the 36px circle.

## DENSITY & SPACING RULES (the core fix)

- **Group related rows INTO ONE card.** A section = one rounded card containing
  multiple rows separated by thin inset dividers — NOT one card per row.
- Remove the large gaps between rows. Row height ~52–56px, vertical padding tight.
- Space BETWEEN section cards: ~16px. Space between rows inside a card: 0 (divider only).
- Each section has a small UPPERCASE section header (muted, ~12sp, letter-spaced)
  sitting above its card.
- Screen side gutters ~16px. No element should waste more than necessary whitespace.
- Toggles / chevrons right-aligned, vertically centered, consistent across all rows.

## SCREEN 1 — SETTINGS (full screen)

Top app bar: back arrow left, centered title "Settings".
Scrolling content, grouped into these sections IN THIS ORDER (sort security first —
this is a privacy-first app):

1. **SECURITY & PRIVACY**
   - App lock — toggle. When ON, reveal an inline segmented row of chips
     "Right away / After 1 min / After 5 min" directly under it.
   - Private mode — toggle. Caption "Hides amounts, names, notes and card numbers".
   - Hide in recents & block screenshots — toggle. Caption "Takes effect right away".

2. **NOTIFICATIONS**
   - Bill reminders — toggle.
   - Recurring payment reminders — toggle.
   - Weekly summary — toggle. When ON, reveal an inline Day chips row
     (Sun–Sat) + a Time chip.

3. **SMS & TRANSACTIONS**
   - Read new SMS automatically — toggle.
   - SMS sync starts: <date> — expandable row (chevron), expands to a date editor.
   - Re-read messages with the new reader — action row (chevron).
   - Automatic money rules — row showing count or "None yet" empty state.

4. **APPEARANCE**
   - Theme — row with inline segmented chips "System / Light / Dark".

5. **DATA**
   - Activity — nav row (chevron). Caption "Every approval, edit and deletion".
   - Export transactions (CSV) — nav row.
   - Hidden accounts — nav row.
   - Back up data — nav row. Caption shows last-backup date.
   - Restore from backup — nav row (place last, it is destructive).

6. **ABOUT**
   - Single muted row: app version + "SMS rules v4 · 49 banks".

## SCREEN 2 — PROFILE (bottom sheet, opens from Home avatar tap)

A bottom sheet with a drag handle at top. Reorder so IDENTITY comes first (tapping
the avatar implies "my profile", not a menu). Two grouped sections:

1. **YOU** (top)
   - "Your name" — text input, pre-filled.
   - Auto-approve — toggle, with helper text.
   - Minimum confidence — slider 70%–100%, current value badge (e.g. 90%), helper line.
   - Primary **Save** button (lime `#65df46`, dark text, full width).

2. **MANAGE**
   - People & IOUs — nav row.
   - Categories — nav row.
   - Bills & dues — nav row.
   - Budgets — nav row.
   - Messages not understood — nav row with a count badge; floats to TOP of this
     group when count > 0, otherwise shows "None right now".

3. **HELP**
   - Replay tour — nav row (optional, bottom).

## DYNAMIC BEHAVIOUR TO SHOW

- Badge/count rows (e.g. "Messages not understood: 2 to review") should visually
  float to the top of their section; zero-count rows sink and look muted.
- Expandable rows (App lock timeout, Weekly summary day/time, SMS sync start) show a
  chevron that rotates and reveals inline controls within the same card.

## DO / DON'T

- DO: multiple rows per card with dividers; tight row height; uppercase section labels;
  consistent right-aligned controls; both light + dark.
- DON'T: one floating card per row; large inter-row gaps; new brand colors; decorative
  illustrations; center-aligned body rows; emoji.

## DELIVERABLES

- Settings screen (light + dark).
- Profile bottom sheet (light + dark).
- Show the expanded states (App lock timeout open, Weekly summary day picker open,
  SMS sync start open) as variants.
