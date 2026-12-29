# Human playtest archive

Open [the playtest history](index.html) or [the quick playtest form](Quick-Retest.html) in a desktop
browser. Both work offline from `file://`. No server, account or network is needed.

## Quick playtest workflow

1. Start the game and play a few matches.
2. Open `Quick-Retest.html`, fill in the session details you actually used (population, speed,
   seed, mode and build are shown in the game's Settings and URL), and grade honestly. Leave
   anything you did not test ungraded. Nothing is prefilled.
3. Choose **Save completed HTML** (or **Save draft HTML** to finish later). The browser saves the
   file to its Downloads folder.
4. Move the downloaded file into `tests_user_acceptance/`. Reopen it in a browser to review or
   continue; each saved copy keeps its answers, scores and original session date.

Filenames follow `{UTC time with ms}_{checkpoint}_{playtest}_{build}_{population}.html`, with
`_DRAFT` for drafts, for example `2026-12-29T14-36-27-425Z_1C.1-A.3_03A_f522d1a_100.html`.

## Scoring

A=4, B=3, C=2, D=1, F=0. Ungraded and N/A are left out of averages and are never failures.
Player experience is the average of the first seven grades, shown with the nearest letter;
an exact .50 tie goes down (the established convention from Playtest 01: 4.00 A, 3.87 A,
2.57 B, 2.50 C, 2.00 C, 1.43 D). Selection visibility is reported separately. Tactical
Engagement (Agency, Strategy, Replay appeal) is a diagnostic and does not change historical
scores.

## Three archive tiers

| Tier              | Files                                                            | In Git                 |
| ----------------- | ---------------------------------------------------------------- | ---------------------- |
| Tools             | `Quick-Retest.html`, `index.html`, `README.md`                   | committed              |
| Public reports    | Playtest 01 HTML and Markdown, listed statically in `index.html` | committed by the human |
| Local submissions | new review HTML files, listed in `local-reviews.js`              | not committed          |

`local-reviews.js` is optional and git-ignored. When it is missing (for example on a fresh
clone), `index.html` shows "No local submissions on this computer." Review files themselves
are not ignored; publishing stays the tester's decision.

To publish a review: check it for personal details, move its row from `local-reviews.js` into
the static table in `index.html`, and commit the review file. The Playtest 01 Markdown export is
retained for provenance; new sessions do not need Markdown.
