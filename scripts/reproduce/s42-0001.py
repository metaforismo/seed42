"""
Reproduce Seed42 case S42-0001.

Paper: Yang W. et al., Nature Communications 11, 4457 (2020)
       doi:10.1038/s41467-020-18262-6
Data:  the paper's Source Data file (Supplementary Data, MOESM4), published by the journal.

Compares the body-weight values in sheet "Figure 7a" with the right-hand block
of sheet "Supplementary Figure 14a" (columns L-O and Q-T), day by day and mouse by mouse.

Usage:
    pip install openpyxl
    python s42-0001.py            # downloads the Source Data file
    python s42-0001.py path.xlsx  # or uses a local copy
"""
import collections
import io
import sys
import urllib.request

import openpyxl

URL = (
    "https://static-content.springer.com/esm/art%3A10.1038%2Fs41467-020-18262-6/"
    "MediaObjects/41467_2020_18262_MOESM4_ESM.xlsx"
)


def load(path=None):
    if path:
        return openpyxl.load_workbook(path, read_only=True, data_only=True)
    req = urllib.request.Request(URL, headers={"User-Agent": "Mozilla/5.0 (seed42 reproduction)"})
    data = urllib.request.urlopen(req, timeout=60).read()
    return openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)


def rows_by_day(ws, cols):
    """Return {day: [values in the given 0-based columns]} for rows whose first cell is a day 0-10."""
    out = {}
    for row in ws.iter_rows(values_only=True):
        if isinstance(row[0], (int, float)) and 0 <= row[0] <= 10:
            out[int(row[0])] = [row[c] for c in cols]
    return out


def frac(v):
    """Fractional part to 5 decimals, as printed in the file (values are stored with <= 5 decimals)."""
    return round(v - int(v), 5)


def main():
    wb = load(sys.argv[1] if len(sys.argv) > 1 else None)
    # Figure 7a: Ctrl in columns B-E, Butyrate in G-J
    fig7a = rows_by_day(wb["Figure 7a"], [1, 2, 3, 4, 6, 7, 8, 9])
    # Supplementary Figure 14a, right-hand block: Ctrl in L-O, Butyrate in Q-T
    s14a = rows_by_day(wb["Supplementary Figure 14a"], [11, 12, 13, 14, 16, 17, 18, 19])
    labels = ["Ctrl 1", "Ctrl 2", "Ctrl 3", "Ctrl 4", "Butyrate 1", "Butyrate 2", "Butyrate 3", "Butyrate 4"]

    total = same_frac = identical = 0
    shifts = collections.Counter()
    print(f"{'day':>3}  {'mouse':<11} {'Fig 7a':>10} {'Supp 14a':>10} {'diff':>9}  same decimals")
    for day in range(1, 11):
        for i, (a, b) in enumerate(zip(fig7a[day], s14a[day])):
            total += 1
            diff = round(a - b, 5)
            match = frac(a) == frac(b)
            same_frac += match
            identical += a == b
            if match:
                shifts[int(round(diff))] += 1
            print(f"{day:>3}  {labels[i]:<11} {a:>10} {b:>10} {diff:>9}  {'yes' if match else 'NO'}")

    print()
    print(f"Values compared (days 1-10, 8 mice):     {total}")
    print(f"Same five decimal digits:                {same_frac}")
    print(f"  of which exactly identical values:     {identical}")
    print(f"  of which shifted by a whole number:    {same_frac - identical}")
    print("Whole-number shifts (Fig 7a minus Supp 14a), with counts:")
    for k in sorted(shifts):
        print(f"  {k:+d}: {shifts[k]}")
    # Chance baseline: two independent 5-decimal values share their decimals with probability 1e-5.
    print("Expected matches by chance for 80 independent pairs: about 0.0008")


if __name__ == "__main__":
    main()
