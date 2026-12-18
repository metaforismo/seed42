---
name: Image reuse in the 200 most-cited Alzheimer's groups
by: Casey Handmer
published: 2026-12-10
signals: [image-reuse]
scanned: About 14,700 papers with figure files, 86,000 images, 1995 to 2025
flagged: Reused images in 17 of 200 research groups; a December update lists 77 image cases and 35 table cases
method: GPU image-region matching across each group's papers on PubMed Central, tolerant to cropping, rotation, mirroring and recolouring. Under $100 in tokens on one desktop GPU.
caveat: The author is explicit that an image match is not a finding of misconduct, and cannot say who reused an image or why. The estimate that most image problems remain undiscovered is an extrapolation, not a result of the scan.
sources:
  - label: Write-up by Casey Handmer
    url: https://science.caseyhandmer.com/alzheimers/
  - label: Summary of the audit and its caveats
    url: https://ai-tldr.dev/releases/casey-handmer-alzheimers-image-reuse-screen/
---

In six groups the reuse touches a paper's central claims, in three it matters less to the
conclusions, and in the remaining eight the labels are consistent but readers are not told the
image had been published before, according to summaries of the write-up.
