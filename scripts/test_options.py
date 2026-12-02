"""Read-only viability tests for column options #1, #6 and #8.

Usage: python3 test_options.py services-YYYY-MM.csv.gz YYYY-MM-DD
The second argument is the candidate date cutoff for splitting the shards.
"""
import sys

import pandas as pd

SERVICE = "Service:RDT-ID"
KEY = "Stop:RDT-ID"
DATE = "Service:Date"
TYPE = "Service:Type"
COMPANY = "Service:Company"
STATION = "Stop:Station code"
DELAY = "Stop:Departure delay"
CANCELLED = "Stop:Departure cancelled"
DEP_TIME = "Stop:Departure time"

OPTIONS = {
    "#1": [KEY, DATE, COMPANY, STATION, DELAY],
    "#6": [KEY, COMPANY, STATION, DELAY, CANCELLED],
    "#8": [KEY, DATE, TYPE, STATION, DELAY],
}
LOADED = [SERVICE, KEY, DATE, TYPE, COMPANY, STATION, DELAY, CANCELLED, DEP_TIME]
MIN_ROWS = 20_000


def heading(title: str) -> None:
    print(f"\n=== {title} ===")


def load(path: str) -> pd.DataFrame:
    # Only an empty field counts as missing, so a literal "NA" stays text.
    return pd.read_csv(path, usecols=LOADED, dtype=str, keep_default_na=False, na_values=[""])


def share(part: int, whole: int) -> str:
    return f"{part:,} ({part / whole:.2%})"


def show_counts(title: str, column: pd.Series, top: int = 20) -> None:
    counts = column.fillna("<blank>").value_counts()
    table = pd.DataFrame({"rows": counts, "percent": (counts / len(column) * 100).round(2)})
    heading(f"{title}: {len(counts)} distinct values, top {min(top, len(counts))}")
    print(table.head(top).to_string())


def keep_departures(rows: pd.DataFrame) -> pd.DataFrame:
    has_departure = rows[DEP_TIME].notna()
    heading("Departure filter")
    print(f"All rows: {len(rows):,}")
    print(f"Rows with a departure time: {share(int(has_departure.sum()), len(rows))}")
    show_counts("Departure delay on rows with NO departure", rows.loc[~has_departure, DELAY], top=5)
    return rows[has_departure]


def test_option(name: str, columns: list[str], rows: pd.DataFrame) -> None:
    heading(f"Option {name}")
    blank_ids = int(rows[KEY].isna().sum())
    repeated = int(rows[KEY].dropna().duplicated().sum())
    print(f"[{'PASS' if blank_ids + repeated == 0 else 'FAIL'}] key: {blank_ids} blank, {repeated} repeated")
    for column in columns[1:]:
        blank = int(rows[column].isna().sum())
        print(f"[{'PASS' if blank == 0 else 'FAIL'}] no blanks in {column}: {blank:,} blank")
    complete = len(rows.dropna(subset=columns))
    print(f"[{'PASS' if complete >= MIN_ROWS else 'FAIL'}] complete rows: {complete:,}, need {MIN_ROWS:,}")


def check_date_split(rows: pd.DataFrame, cutoff: str) -> None:
    if not rows[DATE].dropna().str.fullmatch(r"\d{4}-\d{2}-\d{2}").all():
        sys.exit(f"{DATE} is not YYYY-MM-DD, so text comparison with the cutoff would be wrong.")
    heading(f"Date split at {cutoff} (options #1 and #8)")
    print(f"First date: {rows[DATE].min()}, last date: {rows[DATE].max()}")
    print(f"Before cutoff: {share(int((rows[DATE] < cutoff).sum()), len(rows))}")
    print(f"On or after:   {share(int((rows[DATE] >= cutoff).sum()), len(rows))}")


def check_delay(rows: pd.DataFrame) -> None:
    delay = pd.to_numeric(rows[DELAY], errors="raise")
    heading("Departure delay values, in the source's units (all options)")
    print(f"Min {delay.min():.0f}, median {delay.median():.0f}, max {delay.max():.0f}")
    print(f"Zero: {share(int((delay == 0).sum()), len(rows))}")
    print(f"Above zero: {share(int((delay > 0).sum()), len(rows))}")
    print(f"Below zero: {share(int((delay < 0).sum()), len(rows))}")
    print(f"1380 or more (about a day, if minutes): {share(int((delay >= 1380).sum()), len(rows))}")


def check_cancelled(rows: pd.DataFrame) -> None:
    show_counts("Departure cancelled (options #1 and #8 drop this column)", rows[CANCELLED])
    show_counts("Delay recorded on CANCELLED departures", rows.loc[rows[CANCELLED] == "true", DELAY], top=5)


def check_journeys(rows: pd.DataFrame) -> None:
    heading("Can one journey land on two shards?")
    for column in (DATE, COMPANY, TYPE):
        mixed = int((rows.groupby(SERVICE)[column].nunique() > 1).sum())
        print(f"Journeys with more than one {column}: {mixed:,}")

def main() -> None:
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    path, cutoff = sys.argv[1], sys.argv[2]
    pd.to_datetime(cutoff, format="%Y-%m-%d")

    rows = keep_departures(load(path))
    if rows.empty:
        sys.exit("No rows have a departure time.")

    for name, columns in OPTIONS.items():
        test_option(name, columns, rows)
    show_counts("Company (split for #1 and #6)", rows[COMPANY], top=40)
    show_counts("Train type (split for #8)", rows[TYPE], top=40)
    check_date_split(rows, cutoff)
    check_delay(rows)
    check_cancelled(rows)
    check_journeys(rows)
    print(f"\nRows with station code 'NA': {int((rows[STATION] == 'NA').sum()):,}")


if __name__ == "__main__":
    main()
