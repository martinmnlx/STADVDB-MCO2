# Data extract: report wording

## Extract sampling

- The extract has 21,000 rows, about 1.3% of the 1,646,638 July 2026 departures that remain after the agreed filters (departure time present, not cancelled, delay under 1,380 minutes).
- Rows were sampled at random by stop.
- The sample is repeatable: seed 42.
- Sprinter = 46.2% of the extract (9,700 rows to Node 2, 11,300 to Node 3). The cost is that a journey's stops are split up. This is acceptable for punctuality by train type, because each row stands alone. It would not suit any analysis that follows one journey end to end.
- The sample is not purely random. Stops 169557224 (Sprinter) and 169557087 (Intercity) were forced in, so the recovery tests and demos have real rows to work on.

## Size of the extract

- The extract has 21,000 rows: the 20,000-row minimum plus a 5% margin. The margin keeps the database at or above the minimum if some rows are rejected on load or removed in cleanup.

## Header row

`extract.csv` has a header row with the source names (`Stop:RDT-ID`, `Service:Date`, and so on), not the schema names. The load skips it with `IGNORE 1 LINES` and maps the five fields by position to `stop_id, service_date, service_type, station_code, departure_delay` (`scripts/load_extract.sql`). The load script prints the loaded row count and `SHOW WARNINGS`. The count must equal the 21,000 data rows, not 21,001.

## test_options.py

`test_options.py` was run on the full July month to choose the column option, where option #8 passed every check. It cannot run on the extract. The extract has only the 5 schema columns, and the script needs 9, including company, cancelled and departure time. We did not adapt it. The extract is validated by `check_extract` in `make_extract.py` instead. That check covers the row minimum, duplicate keys, both shards being non-empty, blanks, and delays that are whole numbers from 0 to 1,379.