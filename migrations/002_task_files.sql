-- Archivos adjuntos de las tareas (el contenido vive en disco; aquí solo los metadatos).
CREATE TABLE IF NOT EXISTS task_files (
  id CHAR(16) NOT NULL,
  task_id CHAR(16) NOT NULL,
  name VARCHAR(255) NOT NULL,
  disk_key CHAR(32) NOT NULL,
  size INT UNSIGNED NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_task_files_disk_key (disk_key),
  KEY idx_task_files_task (task_id),
  CONSTRAINT fk_task_files_task FOREIGN KEY (task_id) REFERENCES tasks (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
