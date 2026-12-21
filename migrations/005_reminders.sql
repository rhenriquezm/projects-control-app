-- Vencimientos y recordatorios por proyecto (dominio, SSL, hosting, licencia, otro). due_date: 'YYYY-MM-DD'.
CREATE TABLE IF NOT EXISTS reminders (
  id CHAR(16) NOT NULL,
  project_id CHAR(16) NOT NULL,
  kind VARCHAR(20) NOT NULL DEFAULT 'otro',
  label VARCHAR(120) NOT NULL,
  due_date CHAR(10) NOT NULL,
  notify_days SMALLINT NOT NULL DEFAULT 30,
  notes VARCHAR(500) NOT NULL DEFAULT '',
  position INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_reminders_project (project_id, position),
  CONSTRAINT fk_reminders_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
