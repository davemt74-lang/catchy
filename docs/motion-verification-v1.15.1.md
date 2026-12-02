# VP3 Vision Lab v1.15.1 verification

## Delivered change

The logo on Pinch Canvas, Motion capture, Hand training and Compare movements opens the same workspace dropdown. Pinch Canvas is Home, followed by the three Vision Lab editors. Links use the current release filenames in the existing installation folder. The current page is highlighted; selecting it keeps the page and current work in place.

Mouse hover opens the menu. Moving into the panel keeps it open, and moving away closes an unpinned menu after a short delay. Click/tap toggles it; a first click after hovering keeps it available. Arrow keys move among destinations; Enter follows a link. Escape closes the menu and restores logo focus. Native links retain standard modified-click behavior.

## Verification

- 1,656 existing Node tests passed with four workers; no failures, skips or cancellations.
- 14 packaging tests passed. JavaScript syntax and current generated assets passed.
- Actual pages verified at 1363 × 936, 320 × 568 and 390 × 844: 12 page/viewport combinations. Each menu is inside the viewport with no document overflow; phone links are 46 pixels tall.
- Browser Back and Forward were exercised across all four pages: six history restores retained working menus with cameras off. Canvas preserves menu listeners in a cached page; Motion and Hand rerun their normal startup when restoring a previously disposed page.
- All four destinations were followed through the logo menu. Desktop native hover, pointer travel, delayed dismissal, click, keyboard opening/navigation and Escape were verified.
- Dismissing the menu on the drawing canvas preserved its 9 existing items and did not begin a drawing.
- Opening the logo menu during a phone hand review paused playback and left Save disabled. The unsaved simulated QA example was discarded. The same host interruption rule is connected to motion and comparison review.
- All 161 reusable module, contract and vendor files are byte-identical to the previous release. Camera and training contracts, storage formats, recognition thresholds and models remain unchanged.

The evidence is in [the result folder](results/v1.15.1/README.md). An earlier unconstrained test run hit an existing 20 ms processing-test setup timeout under concurrent load; the unchanged focused suite passed 17/17 and the full suite passed with four workers. No timing-related application or test changes were made.

## Scope

This is a standalone navigation update. The main VP3 repository/menu is unchanged. No physical camera was used; real-camera acceptance remains in the existing device test plan. v1.15.0's full editor redesign verification remains available in the prior release report.
