# Contributing to Chittaa

Thank you for helping build Chittaa — a privacy-first personal-finance app for
Android that turns bank, card, UPI and wallet SMS into accounts, transactions,
bills and budgets, **without any data ever leaving the phone**.

This guide explains how to set up the project, the rules every change must
follow, and how to get a pull request merged. Please read the
[Privacy rules](#privacy-rules-read-first) section before anything else —
they are not optional.

---

## Table of contents

1. [Privacy rules (read first)](#privacy-rules-read-first)
2. [Ways to contribute](#ways-to-contribute)
3. [Development setup](#development-setup)
4. [Project layout](#project-layout)
5. [Coding conventions](#coding-conventions)
6. [Adding or fixing bank SMS support](#adding-or-fixing-bank-sms-support)
7. [Database changes](#database-changes)
8. [Tests and checks](#tests-and-checks)
9. [Testing on a real phone](#testing-on-a-real-phone)
10. [Branches, commits and pull requests](#branches-commits-and-pull-requests)
11. [Reporting bugs and security issues](#reporting-bugs-and-security-issues)

---

## Privacy rules (read first)

Chittaa's promise is that a user's money data stays on their device. Every
contribution must keep that promise.

- **No network.** No backend, no analytics, no crash reporting service, no
  remote config, no "phone home". Do not add a dependency that makes network
  calls. Pull requests that add network access will not be merged.
- **Never store SMS text.** Message bodies are read live and thrown away. The
  app keeps only parsed numbers and fields, plus a one-way SHA-256 content
  hash for de-duplication.
- **Audit logs hold ids, enums and numbers only** — never an SMS body,
  merchant name, sender, account last-4 or balance.
- **No real data in the repository.** Not in code, tests, fixtures, rules,
  docs, screenshots, issues, commit messages or PR descriptions. That means
  no real names, phone numbers, account or card numbers, UPI ids, reference
  numbers, balances or SMS bodies — **including your own**.
- **Tests use synthetic data only:** placeholder names (`QA-Merchant-1`,
  `QA PAYEE`), masked accounts (`XX1234`), all-zero references
  (`000000000123`), synthetic UPI ids (`qa.store@okqa`), and public bank
  sender codes (for example `AD-HDFCBK-S`).
- **Sharing an SMS format in an issue?** Rewrite it first: replace every
  amount, name, number, date and reference with a made-up value, and keep
  only the wording and layout. If in doubt, describe the format instead of
  pasting it.
- **Screenshots** must use Private mode (amounts masked) or a test install
  with synthetic data.

---

## Ways to contribute

- **Bank coverage** — support a new bank, card or wallet format, or fix a
  misread one (see [below](#adding-or-fixing-bank-sms-support)).
- **Bugs** — reproduce, write a failing test, fix.
- **Android & React Native** — performance on large inboxes, accessibility,
  new Android versions, tablets.
- **Privacy & security review** — encrypted backup, app lock, Private mode.
- **Design** — dark mode polish, charts, clarity of wording.
- **Docs & translations.**
- **Device testing** — phone brands handle SMS and RCS messages differently;
  reports from real devices help a lot.

New here? Look for issues labelled **good first issue** or **help wanted**.
For anything bigger than a small fix, open an issue first so we can agree on
the approach before you spend time on it.

---

## Development setup

Chittaa is **Android only** (it relies on Android SMS access). The `ios/`
folder is the React Native template and is not maintained.

**Requirements**

- Node.js **22.11 or newer** and npm
- JDK 17
- Android Studio with the Android SDK (compile SDK 37, target SDK 36,
  min SDK 24)
- An Android phone with USB debugging, or an emulator (an emulator has no
  bank SMS, so SMS features need synthetic test data or a real phone)

Follow the official React Native
[environment setup guide](https://reactnative.dev/docs/set-up-your-environment)
for Android if you have not built a React Native app before.

**Run the app**

```sh
npm install
npm start            # Metro bundler
npm run android      # build + install the debug app (second terminal)
```

**Release build** (optional):

```sh
cd android
./gradlew assembleRelease -PtrackerDebugSigning   # signed with the debug key
```

> Note: Android only updates an installed app when the new build is signed
> with the same key. If you switch between debug-signed and release-signed
> builds you will have to uninstall first, which deletes the app's data.

---

## Project layout

```
src/
  app/            App root, navigation, providers
  data/db/        SQLite schema + migrations
  data/           Repositories and row mappers
  domain/         Pure business rules (no React, no I/O) — easiest place to test
  features/<x>/   One folder per feature (accounts, transactions, sms-sync,
                  bills, budgets, insights, iou, security, …)
                  state lives in features/<x>/state/<x>Store.ts (Zustand)
  shared/         Shared UI components, formatting, privacy helpers
  theme/          Colour tokens (light + dark), typography, spacing
  native/         TypeScript side of the Kotlin bridges
android/          Native code: SMS/RCS reading, backup crypto, notifications
scripts/rules/    SMS rules generator + validator
scripts/device/   Phone test scripts (counts only, safety rails)
```

Some files are large. `src/features/sms-sync/rules/rules.json` is
**generated** — never edit it by hand (see below).

---

## Coding conventions

- **TypeScript, strict.** No `any` without a reason in a comment.
- **Money is always an integer in paise** (minor units). Never use floating
  point for money. Display amounts only through `formatRupeesFromMinor`,
  which also applies Private-mode masking.
- **Zustand selectors must return stable references.** Select the raw state
  and derive in `useMemo`:

  ```ts
  const accounts = useTransactionsStore(s => s.accounts);
  const active = useMemo(() => activeAccounts(accounts), [accounts]);
  ```

  Filtering or mapping *inside* a selector returns a new array every render
  and has caused infinite-render crashes.
- **Colours come from the theme.** Read tokens with `useColors()`; never
  hard-code a hex value in a component. Every colour must work in both light
  and dark themes and meet WCAG contrast (4.5:1 for normal text).
- **Business logic goes in `src/domain/`** as pure functions, so it can be
  unit-tested without rendering.
- **Never change a balance silently.** Anything the app infers (a transfer,
  a refund, a duplicate, a bank balance) is a suggestion the user confirms,
  with an undo where possible.
- Keep user-facing text short and plain. Say what happened and what the user
  can do.
- Formatting and lint: Prettier + ESLint (`npm run lint` must report 0
  errors).

---

## Adding or fixing bank SMS support

SMS are read by two independent readers whose results are combined:

1. a heuristic reader — `src/features/sms-sync/parser/`
2. a rules engine driven by templates — `src/features/sms-sync/rules/`

To add or fix a format in the rules engine:

1. Edit the compact templates in `scripts/rules/` (placeholders such as
   `{AMT}`, `{PAN}`, `{DATE:dd-MM-yy}` become capture groups). **Do not edit
   `rules.json` directly.**
2. Add **synthetic** sample messages for the format, plus negative samples
   (OTP, promotional, collect requests) that must *not* match.
3. Rebuild and validate:

   ```sh
   node scripts/rules/build_rules.js src/features/sms-sync/rules/rules.json
   node scripts/rules/validate_v2.js src/features/sms-sync/rules/rules.json
   ```

4. Add or extend a test under `src/features/sms-sync/**/__tests__/` that
   reads your synthetic message and checks the amount, direction, account
   and (if present) the balance.

All patterns and samples must be original. Never copy rules or message
samples from another app or project.

---

## Database changes

Users have no cloud copy of their data, so database changes must never lose
or corrupt it.

- Migrations live in `src/data/db/migrations.ts` and are **additive only**:
  new tables (`CREATE TABLE IF NOT EXISTS`) or new nullable columns. Never
  drop, rename or rewrite existing data.
- Use the **next migration number** (the latest is listed at the end of
  `migrations.ts`) and add a migration test.
- Every new table or column that holds user data must be added to the backup
  table list (`src/domain/backup/backup.tables.ts`) with `sinceVersion` set to
  its migration number, so older backups still restore.
- Full-row updates write every column: when updating a transaction, spread
  the existing row so new columns are not reset.

---

## Tests and checks

Run these before opening a pull request:

```sh
npx tsc --noEmit                 # type check — must be clean
npm run lint                     # ESLint — 0 errors
npx jest --silent                # full test suite — must pass
# if you touched SMS rules:
node scripts/rules/validate_v2.js src/features/sms-sync/rules/rules.json
# Android build:
cd android && ./gradlew assembleDebug
```

While working, `npx jest --silent --onlyChanged` runs only the tests for the
files you changed.

- Every bug fix should come with a test that fails without the fix.
- Every new feature needs tests for its rules (in `src/domain/`) and, where
  it has UI, a component test.
- Tests must not depend on the current date or time zone — pass fixed
  timestamps.

---

## Testing on a real phone

Some bugs only appear in release builds on real devices (permissions, file
providers, signing, SMS/RCS storage differences between phone brands). For
changes that touch native code, permissions, SMS reading or startup, test a
release build on a physical phone and say which device and Android version
you used in the pull request.

The scripts in `scripts/device/` automate common checks. They are built to
be safe on a personal phone: they only touch the Chittaa app, never print
message text, names or amounts, and never delete or change your data. Read
`scripts/device/README.md` before running them.

---

## Branches, commits and pull requests

1. Fork the repository and create a branch from `main`:
   `fix/zero-balance-parsing`, `feat/bank-xyz-support`, `docs/setup-guide`.
2. Keep each pull request focused on one change.
3. Write commit messages in the
   [Conventional Commits](https://www.conventionalcommits.org/) style:

   ```
   fix(sms-sync): keep a zero "Avl Bal" instead of dropping it
   feat(accounts): dismiss a bank-balance difference
   ```

4. Open the pull request with:
   - what changed and why (link the issue),
   - how you tested it (commands run, device used),
   - screenshots for UI changes — **Private mode on or synthetic data only**.

**Pull request checklist**

- [ ] No real personal or financial data anywhere in the change
- [ ] No new network access, analytics or tracking
- [ ] Type check, lint and the full test suite pass
- [ ] Tests added or updated for the change
- [ ] Database changes are additive, with a migration test and backup entry
- [ ] `rules.json` regenerated (not hand-edited) and validated, if rules changed
- [ ] UI works in light and dark themes and in Private mode

A maintainer will review your pull request. Expect questions — especially on
anything that touches SMS parsing, balances, backups or the database, where
mistakes affect people's money records.

---

## Reporting bugs and security issues

**Bugs:** open an issue with the steps to reproduce, what you expected, what
happened, your phone model and Android version, the app version (Android
Settings → Apps → Chittaa) and the SMS rules version (Chittaa Settings →
About). Describe SMS formats with made-up values only — never paste a real
message.

**Security or privacy vulnerabilities:** please **do not** open a public
issue. Report them privately to **[security contact — to be added]** with
details and steps to reproduce. We will acknowledge your report and keep you
updated on the fix.

---

By contributing, you agree that your contributions will be licensed under the
project's [MIT License](LICENSE).

Thank you for helping keep personal finance private. 💚
