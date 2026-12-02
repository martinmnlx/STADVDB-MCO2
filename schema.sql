CREATE DATABASE IF NOT EXISTS stadvdb_mco2;
USE stadvdb_mco2;

DROP TABLE IF EXISTS services;

CREATE TABLE services (
  stop_id INT,
  service_date DATE NOT NULL,
  service_type VARCHAR(20) NOT NULL,
  station_code VARCHAR(10) NOT NULL,
  departure_delay INT UNSIGNED NOT NULL,
  PRIMARY KEY (stop_id)
);