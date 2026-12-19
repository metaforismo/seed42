---
name: Automated audit of open-access papers
by: Audit Science
published: 2026-12-18
signals: [image-reuse, duplicated-data, derived-values, rng-fingerprint, reporting-error, impossible-statistics, reagent-mismatch]
scanned: 938,770 papers, according to the project's API on 18 December 2026 (782,663 earlier the same day)
flagged: 9,760 findings, of which 2,264 are rated critical or high and confirmed by the project's review step, across 2,101 papers
method: Deterministic scanners (image matching, duplicated values, statistical consistency checks) propose findings; AI models (Codex and Claude) then review each one and grade how much it matters to the paper's results.
caveat: Both the detection and the review are automated. The project does not state that a person checked each finding, so "confirmed" means confirmed by its pipeline. The counts change as the scan runs.
sources:
  - label: Audit Science
    url: https://audit.science/
  - label: Methodology and code
    url: https://github.com/marcusbuffett/science-audit
---

The largest scan in the registry by number of papers, and the most automated. Its public findings
are imported into Seed42 as flags every week: 2,097 papers on 18 December 2026 (four were left out
because they only cite a retracted source, which is not an anomaly in the paper itself, or have no
DOI). Each flag is restated by Seed42 editors in the registry's format, checked against the
project's own text, and links to the project's report with its headline quoted.

Two of its featured findings are tracked here as cases (S42-0013 and S42-0014), still marked as
flagged because nobody outside the pipeline has rerun them yet. The rest wait in the
[work queue](https://seed42.vercel.app/api/v2/queue.json) for an independent reproduction.
