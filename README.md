<p align="center">
  <img src="android/app/src/main/res/mipmap-xxxhdpi/ic_launcher_round.png" width="96" alt="Chittaa logo" />
</p>

<h1 align="center">Chittaa</h1>

<p align="center">
  <b>Private, automatic money tracking for Android — built from the bank SMS already on your phone.</b><br/>
  No bank login. No cloud. No sign-up. Your data never leaves your device.
</p>

---

## What is Chittaa?

In India, almost every bank transfer, card swipe, UPI payment and wallet top-up
sends an SMS. Chittaa reads those messages **on your phone**, turns them into
clean transactions, and builds a complete picture of your accounts, spending,
bills and budgets — without ever sending your data anywhere.

Chittaa is also honest about what it is unsure of. New items land in a
**Pending** queue with a confidence score and an explanation; nothing changes a
balance until you approve it.

## Features

- **Automatic detection** — bank, credit card, UPI and wallet SMS (and RCS
  business messages) become transactions, each with a confidence score.
- **Every account in one place** — bank, card, wallet, cash and pay-later, with
  the balance after every transaction.
- **Bank balance check** — compares Chittaa's balance with the balance your bank
  reports by SMS, explains any difference, and offers one-tap fixes (or dismiss).
- **Understands money movement** — transfers between your own accounts,
  refunds, card bill payments, ATM withdrawals and duplicate alerts, always as
  suggestions you confirm, with undo.
- **Bills and budgets** — upcoming bills, monthly spending caps, optional
  reminders.
- **IOUs** — split an expense and see who owes you and whom you owe.
- **Tags and receipts** — automatic and custom tags, receipt photos.
- **Insights** — spending by category, trends over time, merchant history.
- **Security** — app lock (fingerprint / screen lock), Private mode that masks
  amounts, screenshot blocking, encrypted backup and restore.
- **Light and dark themes.**

## Privacy by design

| Promise | How |
| --- | --- |
| Nothing leaves the device | No backend, no analytics, no crash-reporting service, no network calls. |
| SMS text is never stored | Messages are read live; only parsed fields and a one-way SHA-256 fingerprint (for de-duplication) are kept. |
| Your backups are yours | Encrypted with your password, saved where you choose. |
| Logs reveal nothing | Audit history keeps ids and numbers only — never message text, merchants or account numbers. |
| You stay in control | Inferred items are suggestions; every change can be reviewed and undone. |

## How it works

```
 Bank SMS / RCS on the phone
            │  (read live, never stored)
            ▼
 ┌─────────────────────────┐    ┌──────────────────────────┐
 │ Heuristic reader        │    │ Rules engine (templates) │
 └────────────┬────────────┘    └─────────────┬────────────┘
              └──────────► combine ◄──────────┘
                     (disagreement → flagged)
                              ▼
        de-duplicate (content fingerprint + reference)
                              ▼
          Pending queue ──(you approve)──► Ledger
                                              ▼
        Accounts · balances · bills · budgets · insights
                    (local SQLite database)
```

## Tech stack

- **React Native** (New Architecture) + **TypeScript**
- **SQLite** via `op-sqlite`, with additive, numbered migrations
- **Zustand** for state, **React Navigation**, **React Hook Form**
- **Kotlin** native modules for SMS/RCS reading, backup encryption,
  notifications and app lock
- **Jest** — close to 3,000 automated tests

## Getting started

Chittaa is **Android only** (it needs Android SMS access).

**Requirements:** Node.js 22.11+, JDK 17, Android SDK (compile 37 / target 36 /
min 24), and an Android phone with USB debugging or an emulator. New to React
Native? Follow the official
[environment setup guide](https://reactnative.dev/docs/set-up-your-environment)
for Android first.

```sh
git clone [repository link]
cd [repository folder]
npm install

npm start          # Metro bundler
npm run android    # build and install the debug app (in a second terminal)
```

Release build signed with the debug key (for your own phone):

```sh
cd android && ./gradlew assembleRelease -PtrackerDebugSigning
```

> An emulator has no bank SMS. To see SMS features, use a real phone — or the
> synthetic messages used by the test suite.

### Checks

```sh
npx tsc --noEmit     # type check
npm run lint         # lint (0 errors expected)
npx jest --silent    # tests
```

## Project structure

```
src/
  app/          app root, navigation
  data/         SQLite schema, migrations, repositories
  domain/       pure business rules (balances, transfers, duplicates, …)
  features/     one folder per feature (accounts, transactions, sms-sync, …)
  shared/       shared UI, formatting, privacy helpers
  theme/        colours (light + dark), typography, spacing
android/        native code (SMS/RCS, backup crypto, notifications)
scripts/rules/  SMS rules generator and validator
scripts/device/ safe test scripts for a real phone
```

## Contributing

Contributions are welcome — bank coverage, bug fixes, performance,
accessibility, design, docs and translations. Please read
**[CONTRIBUTING.md](CONTRIBUTING.md)** first, especially the privacy rules:
never put real names, numbers or SMS text in code, tests, issues or commits.

Good places to start: issues labelled **good first issue** and **help wanted**.

## Security

Found a security or privacy problem? Please **do not** open a public issue.
Report it privately to **[security contact — to be added]**.

## License

Chittaa is released under the [MIT License](LICENSE).

---

<p align="center">Made with 💚 for people who believe their financial data should stay theirs.</p>
