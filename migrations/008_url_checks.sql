-- Último resultado de la comprobación manual de las URL de producción y staging (una fila por proyecto y destino).
CREATE TABLE IF NOT EXISTS url_checks (
  project_id CHAR(16) NOT NULL,
  target VARCHAR(10) NOT NULL,
  http_code SMALLINT NULL,
  ms INT NULL,
  error_kind VARCHAR(20) NULL,
  ssl_expires CHAR(10) NULL,
  checked_at DATETIME(3) NOT NULL,
  PRIMARY KEY (project_id, target),
  CONSTRAINT fk_url_checks_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
