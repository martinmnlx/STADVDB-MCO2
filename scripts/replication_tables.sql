USE stadvdb_mco2;

CREATE TABLE IF NOT EXISTS replication_outbox (
  seq BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  op_id CHAR(36) NOT NULL,
  source_node TINYINT UNSIGNED NOT NULL,
  dest_node TINYINT UNSIGNED NOT NULL,
  op_type ENUM('upsert', 'delete') NOT NULL,
  stop_id INT NOT NULL,
  service_date DATE NULL,
  service_type VARCHAR(20) NULL,
  station_code VARCHAR(10) NULL,
  departure_delay INT UNSIGNED NULL,
  version_ts BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  acked_at TIMESTAMP(6) NULL DEFAULT NULL,
  attempts INT UNSIGNED NOT NULL DEFAULT 0,
  last_error VARCHAR(255) NULL DEFAULT NULL,
  UNIQUE KEY uq_outbox_op_id (op_id),
  KEY idx_outbox_pending (dest_node, acked_at, seq)
);

CREATE TABLE IF NOT EXISTS replication_applied (
  op_id CHAR(36) NOT NULL PRIMARY KEY,
  source_node TINYINT UNSIGNED NOT NULL,
  stop_id INT NOT NULL,
  op_type ENUM('upsert', 'delete') NOT NULL,
  version_ts BIGINT UNSIGNED NOT NULL,
  applied_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
  KEY idx_applied_stop (stop_id, version_ts)
);

CREATE TABLE IF NOT EXISTS row_versions (
  stop_id INT NOT NULL PRIMARY KEY,
  last_version_ts BIGINT UNSIGNED NOT NULL,
  last_op_id CHAR(36) NOT NULL,
  updated_at TIMESTAMP(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6) ON UPDATE CURRENT_TIMESTAMP(6)
);
