import argparse
import pandas as pd

KEY = "Stop:RDT-ID"
DATE = "Service:Date"
TYPE = "Service:Type"
STATION = "Stop:Station code"
DELAY = "Stop:Departure delay"
CANCELLED = "Stop:Departure cancelled"
DEP_TIME = "Stop:Departure time"

READ_COLS = [KEY, DATE, TYPE, STATION, DELAY, CANCELLED, DEP_TIME]
WRITE_COLS = [KEY, DATE, TYPE, STATION, DELAY]

MIN_ROWS = 21000
OUTLIER_MIN = 1380 # 1380 minutes (23hrs)

FORCED_KEYS = ["169557224", "169557087"]  # Sprinter, Intercity test keys

EXPECT_WITH_DEP_TIME =1_746_207
EXPECT_AFTER_CANCEL_RULE = 1_646_933
EXPECT_AFTER_OUTLIER = 1_646_638

def load(path: str) -> pd.DataFrame:
    return pd.read_csv(path, usecols=READ_COLS, dtype=str, keep_default_na=False, na_values=[""])

def keep_departures(rows: pd.DataFrame) -> pd.DataFrame:
    return rows[rows[DEP_TIME].notna()]

def drop_cancelled(rows: pd.DataFrame) -> pd.DataFrame:
    return rows[rows[CANCELLED] != "true"]

def drop_outliers(rows: pd.DataFrame) -> pd.DataFrame:
    rows = rows.copy()
    rows["delay_num"] = pd.to_numeric(rows[DELAY], errors="raise")
    if rows["delay_num"].isna().any():
        raise SystemExit(f"{rows['delay_num'].isna().sum()} rows have an empty {DELAY}.")
    return rows[rows["delay_num"] < OUTLIER_MIN].drop(columns=["delay_num"])

def pick_rows(rows: pd.DataFrame, target: int, seed: int) -> pd.DataFrame:
    forced = rows[rows[KEY].isin(FORCED_KEYS)]

    missing = set(FORCED_KEYS) - set(forced[KEY])  # forced keys that are absent from the data
    if missing:
        raise SystemExit(f"Forced test keys not in the filtered data: {sorted(missing)}")
    
    rest = rows.drop(index=forced.index).sample(n=target - len(forced), random_state=seed) # sample the rest to meet MIN_ROWS or above
    return pd.concat([forced, rest])


def check_full_month(after_dep, after_cancel, after_outlier) -> None:
    steps = [
        ("keep departures", len(after_dep), EXPECT_WITH_DEP_TIME),
        ("drop cancelled", len(after_cancel), EXPECT_AFTER_CANCEL_RULE),
        ("drop outliers", len(after_outlier), EXPECT_AFTER_OUTLIER),
    ]

    for name, actual, expected in steps:
        if actual != expected:
            raise SystemExit(
                f"Row count mismatch after '{name}': got {actual}, expected {expected} "
                f"(off by {actual - expected:+d}). Fix this filter before sampling."
            )

def check_extract(extract: pd.DataFrame) -> None:
    if len(extract) < MIN_ROWS:
        raise SystemExit(f"Extract has {len(extract)} rows, need at least {MIN_ROWS}.")

    # PRIMARY KEY (stop_id) rejects duplicates
    dupes = extract[KEY].duplicated().sum()
    if dupes:
        raise SystemExit(f"Extract has {dupes} duplicate {KEY} values.")

    # Same shard rules as scripts/checks/check4_shard_rule.sql
    is_sprinter = extract[TYPE] == "Sprinter"
    if not is_sprinter.any():
        raise SystemExit("Node 2 shard (Sprinter) would be empty.")
    if is_sprinter.all():
        raise SystemExit("Node 3 shard (non-Sprinter) would be empty.")

    blanks = extract[WRITE_COLS].isna().sum()
    blanks = blanks[blanks > 0]
    if not blanks.empty:
        raise SystemExit(f"Blank values in extract columns: {blanks.to_dict()}")

    not_whole = ~extract[DELAY].str.fullmatch(r"\d+")
    if not_whole.any():
        raise SystemExit(f"{not_whole.sum()} delays are not whole numbers >= 0, e.g. {extract.loc[not_whole, DELAY].iloc[0]!r}")
    
    too_big = (extract[DELAY].astype(int) >= OUTLIER_MIN).sum()
    if too_big:
        raise SystemExit(f"{too_big} delays are >= {OUTLIER_MIN}; the outlier rule did not apply.")

def main() -> None:
    parser = argparse.ArgumentParser(description="Build the MCO2 extract from the full-month CSV.")
    parser.add_argument("input")
    parser.add_argument("output")
    parser.add_argument("--target", type=int, default=MIN_ROWS)
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    rows = load(args.input)
    after_dep = keep_departures(rows)
    after_cancel = drop_cancelled(after_dep)
    after_outlier = drop_outliers(after_cancel)
    check_full_month(after_dep, after_cancel, after_outlier)

    extract = pick_rows(after_outlier, args.target, args.seed)[WRITE_COLS]
    check_extract(extract)
    extract.to_csv(args.output, index=False, lineterminator="\n")

    n_sprinter = (extract[TYPE] == "Sprinter").sum()
    print(f"Wrote {len(extract)} rows to {args.output} (seed={args.seed})")
    print(f"Node 2 shard (Sprinter): {n_sprinter}; Node 3 shard (other): {len(extract) - n_sprinter}")

if __name__ == "__main__":
    main()