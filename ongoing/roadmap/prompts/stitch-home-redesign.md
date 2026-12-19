# Stitch Prompt — Redesign Home (Tracker)

> Paste into Stitch. Attach the current Home screenshots (scroll top → bottom) as
> "before" reference. Generate the Home screen, light + dark.

---

## PRODUCT CONTEXT
Redesign the **Home** screen of **Tracker**, a privacy-first personal-finance
Android app for India (₹, on-device, reads bank SMS). Calm, trustworthy, dense.
Attached is the CURRENT Home. Fix two things: **wasted vertical space** (every
item is a separate full-width floating card with big margins → endless scroll)
and **no hierarchy** (5+ alert banners stack flat with equal weight).

## DESIGN SYSTEM (Vibrant Pulse — use exactly)
- **Font:** Plus Jakarta Sans everywhere.
- **Light:** bg `#f6faff` · grouped card `#ecf5fe` · inner icon chip `#ffffff` ·
  hero/obsidian card `#0b0e11` · primary accent `#006e14` · bright CTA `#65df46`
  (dark text `#051424`) · text `#141d23` · muted `#3c4b38` · hint `#6c7b67` ·
  divider `#bbcbb3`.
- **Dark:** bg `#051424` · card `#0d1c2d` · icon chip `#172637` · accent `#00d632`
  · text `#eef4fc` · muted `#94a3b8`.
- **Warning/amber** (pending, due): bg `rgba(254,165,31,0.20)`, text `#865300`.
- **Shape:** cards radius 18–20px; hero card 24px; pills/chips full; icon chips
  36px circle. Hairline borders, no heavy shadows.
- **Density:** group related rows into ONE card with inset hairline dividers —
  never one floating card per item. Row height ~56px, 16px gutters, 16px between
  sections, uppercase letter-spaced section headers above each card.

## CURRENT CONTENTS (top → bottom)
1. Header: avatar + "Good morning, {name}" + month + settings gear.
2. Balance hero: TOTAL BALANCE, big ₹ amount, "Verified & Approved" badge,
   [Add Record] (green) + [Sync SMS] buttons.
3. Period chips: 1M / 3M / 6M / 9M / 1Y / Custom.
4. Notices: "Records start <date> — earlier months may be incomplete",
   "<n> pending not included".
5. Income card + Expenses card (two stat tiles).
6. "<n> new accounts found — Review" banner.
7. "<n> uncategorised — Categorise" banner.
8. "<n> bills due — ₹<x> · Next <date>" banner.
9. Pending Approval: header + See All + pending transaction card(s).
10. Upcoming card.
11. Budget card.
12. IOUs card (You get ₹x / You owe ₹y).
13. "Where it went" spending-by-category card (donut) → See all (Insights).
14. Recent Transactions: header + View All + transaction rows.

## RECOMMENDED DENSE ARRANGEMENT
Keep the **balance hero** as the anchor (obsidian card, unchanged weight).
Directly under it: period chips + notices, compact.
Then **Income / Expenses** as a 2-up stat tile row.

**The core fix — collapse the scattered banners into ONE "Needs attention" card:**
a single grouped card titled `NEEDS ATTENTION` holding the alert rows as dense
rows with right-aligned amber count badges and chevrons, in priority order:
- New accounts found (badge `<n>`)
- Pending approval (badge `<n> waiting`)
- Bills due (badge `₹<x>`)
- Uncategorised (badge `<n>`)
Each row floats in only when its count > 0; the whole card hides when all are
zero. This replaces items 6–9 above.

Then a `SUMMARY` section: Budgets, IOUs, Upcoming as compact rows in one grouped
card (or a 2-column tile grid), each with its key number right-aligned.

Then the **Where it went** insight card (keep the donut, one card).

Then `RECENT` section header + a dense transaction list (icon chip, merchant,
timestamp, right-aligned ₹ amount with a small state label beneath) + View All.

## DO / DON'T
- DO: one "Needs attention" grouped card; dense rows; section headers; keep the
  obsidian balance hero; both themes.
- DON'T: 4–5 separate floating alert banners; equal visual weight for everything;
  big inter-card gaps; new brand colors.

## DELIVERABLES
Home light + dark, showing the Needs-attention card populated and a variant with
it empty/hidden.
