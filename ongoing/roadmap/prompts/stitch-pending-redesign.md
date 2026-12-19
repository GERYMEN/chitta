# Stitch Prompt — Redesign Pending (Tracker)

> Paste into Stitch. Attach current Pending screenshot (and, if you have one, a
> populated state). Generate the Pending screen, light + dark.

---

## PRODUCT CONTEXT
Redesign the **Pending Transactions** review screen of **Tracker**, a
privacy-first finance app for India (₹, on-device). Items here are transactions
detected from SMS/UPI that the user approves before they are recorded. Attached
is the current screen (empty state). Fix **wasted vertical space** and make the
review queue dense and fast to act on.

## DESIGN SYSTEM (Vibrant Pulse — use exactly)
- **Font:** Plus Jakarta Sans.
- **Light:** bg `#f6faff` · card `#ecf5fe` · icon chip `#ffffff` · accent
  `#006e14` · bright CTA `#65df46` (dark text `#051424`) · active-chip `#0b0e11`
  white text · text `#141d23` · muted `#3c4b38` · divider `#bbcbb3`.
- **Dark:** bg `#051424` · card `#0d1c2d` · icon chip `#172637` · accent
  `#00d632` · text `#eef4fc` · muted `#94a3b8`.
- **Amber** (pending state / confidence): bg `rgba(254,165,31,0.20)`, text `#865300`.
- **Shape:** cards 18–20px; pills full; 48px list icon chips.
- **Density:** group pending items into ONE card with inset dividers; row ~64px.

## CURRENT CONTENTS
1. Header: "Pending Transactions" + refresh icon.
2. Subtitle: "Review detected transactions before adding them to your records."
3. Info card: "<n> waiting for approval / Detected · Recorded — parsed via SMS &
   UPI with zero manual entry."
4. Big CTA: "Auto-approve (<n>)" (bright green) + note "No items at or above 90%".
5. Filter chips: All <n> / Expenses <n> / Income <n>.
6. List of pending items (each: icon, merchant, amount, confidence, Approve/Edit),
   or empty state "Nothing pending — detected transactions will appear here."

## RECOMMENDED DENSE ARRANGEMENT
- **Compact header:** title + refresh on one line; subtitle one muted line.
- **Status strip:** collapse the info card into a slim summary row — "<n> waiting
  · parsed from SMS/UPI" — not a tall card.
- **Auto-approve CTA:** keep the bright green button but make it a normal-height
  pill; put the "no items at or above 90%" note as muted sub-text, not its own block.
- **Sticky filter chips** at the top of the list.
- **Pending queue as one grouped card:** each item is a dense row — 48px icon
  chip · merchant (bold) + source/time (muted) · right-aligned ₹ amount with an
  amber confidence badge (e.g. `82%`) beneath — rows split by inset dividers.
  Per-row swipe or trailing [Approve] / tap-to-Edit; selecting a row opens detail.
- **Empty state:** centered, compact, friendly — icon + one line, not a big void.

## DO / DON'T
- DO: slim status strip; grouped dense queue with dividers; amber confidence
  badges; sticky filters; both themes.
- DON'T: tall info/CTA cards stacked; one floating card per pending item; new
  brand colors.

## DELIVERABLES
Pending light + dark: one populated state (3–4 items with confidence badges) and
the empty state.
