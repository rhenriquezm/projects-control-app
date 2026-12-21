-- Los archivos adjuntos pasan de las tareas al proyecto: se retira task_files y se crea project_files.
-- (el contenido vive en disco; aquí solo los metadatos)
DROP TABLE IF EXISTS task_files;
CREATE TABLE IF NOT EXISTS project_files (
  id CHAR(16) NOT NULL,
  project_id CHAR(16) NOT NULL,
  name VARCHAR(255) NOT NULL,
  disk_key CHAR(32) NOT NULL,
  size INT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_project_files_disk_key (disk_key),
  KEY idx_project_files_project (project_id),
  CONSTRAINT fk_project_files_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
