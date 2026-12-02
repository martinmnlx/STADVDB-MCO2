-- Check 3 (no key on both shards). Run on Node 2 and on Node 3:
--   sudo mysql -N -B < check3_key_export.sql > keys_node2.txt     (use keys_node3.txt on Node 3)
-- Copy both files to your laptop (scp):
--   scp -P <ssh-port> <admin-user>@<node-host>:~/mco2/checks/keys_node2.txt . (use keys_node3.txt on Node 3)
-- Then,
--   LC_ALL=C sort keys_node2.txt > a.txt ; LC_ALL=C sort keys_node3.txt > b.txt
--   LC_ALL=C comm -12 a.txt b.txt   # keys on BOTH shards: must print nothing
--   wc -l a.txt b.txt           # the two line counts must add up to Node 1's total_rows
USE stadvdb_mco2;
SELECT stop_id FROM services ORDER BY stop_id;
