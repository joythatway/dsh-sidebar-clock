# Changelog

All notable changes to this project are documented here. Versions follow
[Semantic Versioning](https://semver.org/).

## [1.1.2] - 2027-01-01

### Fixed

- Match DSH's balance formatting exactly: two decimals rounded down, thousands
  separators, `¥0.00` for zero, and `<¥0.01` for a positive balance below one
  cent. Version 1.1.1 incorrectly exposed all raw decimal places in the UI.
- Keep full numeric precision internally for observation and warning logic;
  only the displayed string follows DSH's two-decimal rule.

## [1.1.1] - 2027-01-01

### Fixed

- Show the full balance precision instead of rounding to two decimals. The
  observed value `9.71504016` was previously rounded to `9.72`, while DSH's
  two-decimal settings card showed `9.71`; both hid part of the balance.
- Keep DeepSeek's top-up balance, granted (bonus) balance, and total separate.
  The main clock value now uses the top-up balance, matching DSH's 充值余额;
  the tooltip lists all three components.
- Observe daily usage from the total wallet balance while applying the low
  balance warning and display to the top-up balance.
- Add a wallet-balance parser and tests for API-key and DSH-account sources.

## [1.1.0] - 2027-01-01

### Added

- Show the DeepSeek balance in the left sidebar footer, using either the
  configured `DEEPSEEK_API_KEY` or the DSH DeepSeek account session.
- Show today's observed usage from balance decreases, with `≈` / `≥` markers
  and an observation-start time in the tooltip.
- Show peak/off-peak status and the next switch time. The 2027 statutory
  holiday calendar is included.
- Warn in the sidebar below ¥5 and optionally send one browser notification per
  low-balance episode when notification permission is already granted.
- Refresh every minute, on returning to the window, and on click.
- Migrate today's data from the retired `dsh-whale-widget` ledger, keeping a
  backup of the old file.

### Changed

- The package now works as a standalone checkout: it uses the schedule module
  from `offpeak-board` when installed next to it, and otherwise falls back to
  the bundled schedule snapshot.
- Added repository metadata, MIT license, changelog, and CI test workflow.

## [1.0.0] - 2026-11-26

### Added

- Initial local sidebar clock with 24-hour time, date tooltip and a compact
  narrow-sidebar layout.
