-- Bitácora de actividad (project_id NULL = evento global) y seguimiento de credenciales (rotación y revelados).
CREATE TABLE IF NOT EXISTS activity_log (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  project_id CHAR(16) NULL,
  kind VARCHAR(30) NOT NULL,
  message VARCHAR(300) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  KEY idx_activity_project (project_id, id),
  CONSTRAINT fk_activity_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- ALTER idempotente: MySQL no tiene ADD COLUMN IF NOT EXISTS, así que se comprueba antes (permite repetir el script).
SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE credentials ADD COLUMN rotated_at DATETIME(3) NULL, ADD COLUMN reveal_count INT NOT NULL DEFAULT 0, ADD COLUMN last_revealed_at DATETIME(3) NULL',
  'DO 0')
  FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'credentials' AND COLUMN_NAME = 'rotated_at');
PREPARE ddl_stmt FROM @ddl;
EXECUTE ddl_stmt;
DEALLOCATE PREPARE ddl_stmt;
