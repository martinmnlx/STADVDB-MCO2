-- Load the extract made by make_extract.py into services
-- Run from the folder holding extract.csv, on the node's own shell:
--   mysql --local-infile=1 < load_extract.sql      (add -u/-p as for your node)
--
-- the column list maps each CSV field, in order, to a table column:
--   Stop:RDT-ID -> stop_id, Service:Date -> service_date, Service:Type -> service_type,
--   Stop:Station code -> station_code, Stop:Departure delay -> departure_delay

USE stadvdb_mco2;

LOAD DATA LOCAL INFILE 'extract.csv'
INTO TABLE services
FIELDS TERMINATED BY ',' OPTIONALLY ENCLOSED BY '"'
LINES TERMINATED BY '\n'
IGNORE 1 LINES -- skips header row with source names
(stop_id, service_date, service_type, station_code, departure_delay);

SHOW WARNINGS;

-- the row count == the extract's row count
SELECT COUNT(*) AS rows_loaded FROM services;