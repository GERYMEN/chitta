# Stitch Prompt — Redesign Insights (Tracker)

> Paste into Stitch. Attach the current Insights screenshot (Home → "Where it
> went" → See all). Generate the Insights screen, light + dark.

---

## PRODUCT CONTEXT
Redesign the **Insights** screen of **Tracker**, a privacy-first finance app for
India (₹, on-device). It shows spending by category and income/spend trends over
a chosen period. Attached is the current screen. Fix **wasted vertical space**
and make the charts the hero while keeping the chrome tight. Read the `dataviz`
guidance before choosing chart colors.

## DESIGN SYSTEM (Vibrant Pulse — use exactly)
- **Font:** Plus Jakarta Sans.
- **Light:** bg `#f6faff` · card `#ecf5fe` · icon chip `#ffffff` · accent/spend
  `#006e14` · income `#00d632` · active-chip `#0b0e11` white text · text
  `#141d23` · muted `#3c4b38` · divider `#bbcbb3`.
- **Dark:** bg `#051424` · card `#0d1c2d` · accent `#00d632` · text `#eef4fc` ·
  muted `#94a3b8`.
- **Category palette:** a clean, accessible categorical set (follow `dataviz`),
  consistent between the donut/bars and the legend; same color per category
  across light and dark.
- **Shape:** cards 18–20px; chips full. Hairline borders, no heavy shadows.
- **Density:** each chart in its own card; tight headers; 16px between cards.

## CURRENT CONTENTS
1. Header: "Insights" (back arrow + title).
2. Period selector chips (same 1M/3M/6M/9M/1Y/Custom) + period notices.
3. Totals card: INCOME / SPENT / NET (three figures).
4. Category breakdown card: horizontal category bars (category · % · ₹) with a
   "show more / less" toggle; a donut variant exists on Home.
5. Trends card: legend (Spent / Income) + bar chart over time (ChartBars).
6. Custom period range sheet (bottom sheet).

## RECOMMENDED DENSE ARRANGEMENT
- **Sticky period bar:** period chips pinned under the title so changing range is
  always reachable; collapse the notices into one muted line.
- **Totals as a slim 3-up strip** (INCOME / SPENT / NET) — one short card, not a
  tall one; NET colored by sign.
- **Category card = the hero:** a donut (total ₹ in the center) with a dense,
  scrollable legend list beneath — each legend row: color dot · category · right
  ₹ amount + %. Top 6 shown, "Show all" expands. Bars and legend share colors.
- **Trends card:** grouped/stacked bars over time with the Spent/Income legend;
  clear axis labels; tooltips on tap.
- Keep each chart in its own rounded card with a tight title row (chart name left,
  period right).

## DO / DON'T
- DO: sticky period bar; slim totals strip; donut + dense legend as hero;
  consistent category colors; both themes; accessible palette per `dataviz`.
- DON'T: tall low-density cards; rainbow or clashing category colors; legend
  colors that don't match the chart; new brand colors for chrome.

## DELIVERABLES
Insights light + dark: category donut with legend expanded, and the trends chart.
