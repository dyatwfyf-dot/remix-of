# Tasks

## Current: direct PDF download
- [x] Replace the print-only PDF button with a real download and bounded, row-aware page rendering.
- [x] Exercise short and multi-page downloads, inspect for blank pages and clipped rows, run targeted tests and check the build.

## Trainee authorization and table layout
- [ ] Correct financial authorization markup, exam options, spacing, and approval layout.
- [ ] Stabilize trainee table column widths while preserving horizontal scrolling and sticky headers.
- [ ] Verify the authorization preview and trainee table in the browser, then inspect the build.

## Excel import
- [ ] Restore the November 4 Hafiza Excel parser, button messages, and worker limits in an isolated legacy path.
- [ ] Add legacy Hafiza parser and append-behavior regression tests without weakening other tabs' coverage.
- [ ] Run targeted and full tests, inspect the build, and verify real single-sheet and multi-sheet imports on mobile.
- [ ] Confirm account, journal, monthly, installments, and other import call sites remain unchanged.

- [ ] Fix the installments font import blocking the preview.
- [ ] Unify Save as PDF through the shared browser preview, with resource readiness and retry handling.
- [ ] Normalize short/long report pagination and first-page headings without changing calculations.
- [ ] Verify real report export flows, short/long PDFs, settings, and popup blocking; run tests.
## Current: trainee report preview controls
- [x] Preserve report designs while unifying typography, spacing, and paper controls for the three trainee reports.
- [x] Exercise the three previews and Hafiza in the browser and resolve reported build errors.

## Current: shared Hafiza theme for trainee previews
- [x] Apply the shared green report theme to the three trainee previews without changing their data or on-screen controls.
- [x] Check the three previews against Hafiza, exercise print settings, and save the verified changes.
