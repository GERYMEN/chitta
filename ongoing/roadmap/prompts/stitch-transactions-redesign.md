# Stitch Prompt — Redesign Transactions (Tracker)

> Paste into Stitch. Attach current Transactions screenshot(s) as "before".
> Generate the Transactions list screen, light + dark.

---

## PRODUCT CONTEXT
Redesign the **Transactions** list screen of **Tracker**, a privacy-first
personal-finance Android app for India (₹, on-device). Attached is the current
screen. Fix **wasted vertical space** (each transaction is a tall floating row
with big gaps → few fit per screen) and tighten the header/summary/filter stack.

## DESIGN SYSTEM (Vibrant Pulse — use exactly)
- **Font:** Plus Jakarta Sans.
- **Light:** bg `#f6faff` · card `#ecf5fe` · icon chip `#ffffff` · accent
  `#006e14` · active-chip fill `#0b0e11` white text · text `#141d23` · muted
  `#3c4b38` · hint `#6c7b67` · divider `#bbcbb3`.
- **Dark:** bg `#051424` · card `#0d1c2d` · icon chip `#172637` · accent
  `#00d632` · text `#eef4fc` · muted `#94a3b8`.
- **Amounts:** outgoing neutral `-₹500`; incoming green `+₹1,200` (bold).
  State label under amount: Approved = green, Pending = amber `#865300`.
- **Shape:** cards 18–20px; chips/pills full; 48px icon chips for list avatars.
- **Density:** group the day's transactions into ONE card with inset hairline
  dividers between rows — not one floating card per transaction. Row ~56–64px.

## CURRENT CONTENTS
1. Header: "Transactions" + "<n> Settled · Last 3 months".
2. Period chips: 1M / 3M / 6M / 9M / 1Y / Custom.
3. Note: "Records start <date> — earlier months may be incomplete".
4. Summary card: INFLOW / SPENT / NET (three figures in one card).
5. Search bar: "Search merchant or notes".
6. Filter chips: All <n> / Expenses <n> / Income <n> / Transfers <n>.
7. Date-grouped list: a day header ("YESTERDAY") with a right-aligned "Net −₹22",
   then transaction rows (48px icon chip, MERCHANT, timestamp, right-aligned ₹
   amount, state label).

## RECOMMENDED DENSE ARRANGEMENT
- **Compact header block:** title + count on one line; period chips row; drop the
  standalone note into a muted one-liner under the chips.
- **Summary card:** keep INFLOW / SPENT / NET as one card, but shorter height.
- **Sticky search + filter row:** search bar and filter chips stay pinned at the
  top of the list while it scrolls, so they don't eat space per screen.
- **Day groups as cards:** each date = a `SECTION` with a sticky day header
  (day label left, net amount right) and ONE grouped card beneath holding that
  day's rows separated by inset dividers. No gap between rows; 16px between days.
- **Transaction row:** 48px category icon chip · merchant (bold) + timestamp
  (muted) · right-aligned ₹ amount with a small state label beneath. Tighten
  vertical padding so 8–9 rows fit per screen (currently ~5).

## DO / DON'T
- DO: day-grouped cards with dividers; sticky search/filter; dense rows; both
  themes; green/neutral amount coloring with state labels.
- DON'T: one floating card per transaction; big row gaps; new brand colors.

## DELIVERABLES
Transactions light + dark, showing two day-groups and the filter chips active.
