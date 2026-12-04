-- Connect directly to the node being checked. Use the same stop ID on both nodes.
-- In that MySQL session, set @test_stop_id to the chosen stop ID before sourcing this file.
SELECT UTC_TIMESTAMP(6) AS observed_at_utc, @@hostname AS database_host,
       @@server_id AS server_id, @test_stop_id AS requested_stop_id;

SELECT stop_id, service_date, service_type, station_code, departure_delay
FROM stadvdb_mco2.services
WHERE stop_id = @test_stop_id;
