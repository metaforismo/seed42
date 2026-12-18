---
name: Independent random-number scan of Europe PMC
by: Dan Elton, Metascience Observatory
published: 2026-12-10
signals: [rng-fingerprint]
scanned: Millions of papers on Europe PMC
flagged: About 380 papers, 147 of them also on Blacklight's list
method: The same seed-matching idea as Blacklight's scan, run separately on a different corpus.
caveat: Counts differ between reports and change as matches are reviewed. The overlap with Blacklight is a useful cross-check, but each match still needs a human to look at it. The detection code is open source.
sources:
  - label: Dan Elton's write-up, 10 December 2026
    url: https://moreisdifferent.blog/p/detecting-random-number-generator
  - label: Metascience Observatory
    url: https://metascienceobservatory.org/
  - label: Science news report, 15 December 2026
    url: https://www.science.org/content/article/ai-sniffs-out-hundreds-papers-data-cooked-random-number-generators
---

Two teams working separately and reaching overlapping lists is the strongest evidence that the
signal is real, not an artefact of one pipeline. Dan Elton's explanation for why Nature
Communications ranks so high is that it has among the strictest requirements for depositing the
data behind figures, which makes its papers easier to check.
