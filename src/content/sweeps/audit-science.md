---
name: Automated audit of open-access papers
by: Audit Science
published: 2026-12-18
signals: [image-reuse, duplicated-data, impossible-statistics]
scanned: 782,663 papers, according to the project's counter on 18 December 2026
flagged: 9,534 findings, of which the project lists 2,020 as confirmed by its review step
method: Deterministic scanners (image matching, duplicated values, statistical consistency checks) propose findings; AI models (Codex and Claude) then review each one and grade how much it matters to the paper's results.
caveat: Both the detection and the review are automated. The project does not state that a person checked each finding, so "confirmed" means confirmed by its pipeline. The counts change as the scan runs.
sources:
  - label: Audit Science
    url: https://audit.science/
  - label: Methodology and code
    url: https://github.com/marcusbuffett/science-audit
---

The largest scan in the registry by number of papers, and the most automated. Two of its featured
findings are tracked here as cases (S42-0013 and S42-0014), still marked as flagged because nobody
outside the pipeline has rerun them yet.
