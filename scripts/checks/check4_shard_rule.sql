-- Check 4 (every row satisfies its node's rule). Run on Node 2 and Node 3:
--   sudo mysql < check4_shard_rule.sql
-- Node 2: rows_that_do_not_belong_on_node_2 must be 0.
-- Node 3: rows_that_do_not_belong_on_node_3 must be 0.
USE stadvdb_mco2;

SELECT COUNT(*) AS rows_that_do_not_belong_on_node_2
FROM services WHERE service_type <> 'Sprinter';

SELECT COUNT(*) AS rows_that_do_not_belong_on_node_3
FROM services WHERE service_type = 'Sprinter';
