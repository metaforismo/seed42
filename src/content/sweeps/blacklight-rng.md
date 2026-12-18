---
name: Random-number fingerprints across a million papers
by: Derik Kauffman, Blacklight Science
published: 2026-12-15
signals: [rng-fingerprint]
scanned: About 1 million papers with machine-readable data
flagged: About 500 papers, 168 of them in Nature Communications, 47 in PLOS One and 20 in Nature
method: Generate number sequences from popular generators and seeds, then use Claude to search published data for matches, allowing for simple changes such as rescaling.
caveat: The method can only see papers that deposit machine-readable data, and only catches common generators and seeds. A match is not proof of intent; some are placeholder values that were never replaced.
sources:
  - label: Science news report, 15 December 2026
    url: https://www.science.org/content/article/ai-sniffs-out-hundreds-papers-data-cooked-random-number-generators
  - label: Coverage summarising the findings
    url: https://letsdatascience.com/news/blacklight-science-flags-500-papers-matching-random-number-g-113e1460
---

Every pseudo-random generator started from the same seed produces the same sequence. When a
"measurement" in a paper matches that sequence digit for digit, the number almost certainly came
from code rather than from an instrument. Among the flagged papers was one from a Nobel laureate's
lab, which acknowledged the problem and repeated the measurements, according to the reporting.
