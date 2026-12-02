-- Check 2 (counts) plus two guards. Run on EACH node:
--   sudo mysql < check2_counts.sql
USE stadvdb_mco2;

SELECT COUNT(*) AS total_rows FROM services;

SELECT COALESCE(SUM(service_type = 'Sprinter'), 0)  AS sprinter_rows,
       COALESCE(SUM(service_type <> 'Sprinter'), 0) AS other_rows
FROM services;

-- Guard 1: the outlier rule. Expect 0 on every node.
SELECT COUNT(*) AS delay_at_or_above_1380 FROM services WHERE departure_delay >= 1380;

-- Guard 2: reserved id blocks start above the highest July id. Expect 0 on every node.
SELECT COUNT(*) AS stop_id_above_171699761 FROM services WHERE stop_id > 171699761;
