-- Check 5 (row contents match Node 1). Run on all three nodes:
--   sudo mysql -N -B < check5_row_hashes.sql > hashes_node1.txt   (node2 / node3 likewise)
-- Copy the three files to your laptop (scp):
--   scp -P <ssh-port> <admin-user>@<node-host>:~/hashes_node1.txt . (use hashes_node2.txt on Node 2, hashes_node3.txt on Node 3)
-- Then,
--   sort hashes_node2.txt hashes_node3.txt > shards.txt
--   sort hashes_node1.txt > central.txt
--   comm -23 shards.txt central.txt   # shard rows missing or different on Node 1: must print nothing
--   comm -13 shards.txt central.txt   # Node 1 rows missing from the shards: must print nothing

USE stadvdb_mco2;
SELECT stop_id,
       MD5(CONCAT_WS('|', stop_id, service_date, service_type, station_code, departure_delay)) AS row_hash
FROM services
ORDER BY stop_id;
