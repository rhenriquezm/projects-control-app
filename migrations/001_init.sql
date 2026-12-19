-- Esquema inicial (MySQL 8 / MariaDB). Se aplica automáticamente al arrancar con STORAGE=mysql.
CREATE TABLE IF NOT EXISTS users (
  id CHAR(16) NOT NULL,
  username VARCHAR(100) NOT NULL,
  password_hash VARCHAR(100) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY uq_users_username (username)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS projects (
  id CHAR(16) NOT NULL,
  name VARCHAR(120) NOT NULL,
  description TEXT NOT NULL,
  status ENUM('idea','desarrollo','pausado','produccion','terminado') NOT NULL DEFAULT 'idea',
  progress TINYINT UNSIGNED NOT NULL DEFAULT 0,
  repo_url VARCHAR(500) NOT NULL DEFAULT '',
  prod_url VARCHAR(500) NOT NULL DEFAULT '',
  staging_url VARCHAR(500) NOT NULL DEFAULT '',
  notes MEDIUMTEXT NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS tasks (
  id CHAR(16) NOT NULL,
  project_id CHAR(16) NOT NULL,
  text VARCHAR(300) NOT NULL,
  status ENUM('todo','doing','done') NOT NULL DEFAULT 'todo',
  position INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_tasks_project (project_id, position),
  CONSTRAINT fk_tasks_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- name en utf8mb4_bin: Git distingue mayúsculas (Main <> main)
CREATE TABLE IF NOT EXISTS branches (
  id CHAR(16) NOT NULL,
  project_id CHAR(16) NOT NULL,
  name VARCHAR(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NOT NULL,
  status VARCHAR(30) NOT NULL DEFAULT 'activa',
  note VARCHAR(500) NOT NULL DEFAULT '',
  position INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  UNIQUE KEY uq_branches_project_name (project_id, name),
  CONSTRAINT fk_branches_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS credentials (
  id CHAR(16) NOT NULL,
  project_id CHAR(16) NOT NULL,
  type VARCHAR(20) NOT NULL DEFAULT 'otro',
  label VARCHAR(120) NOT NULL,
  host VARCHAR(300) NOT NULL DEFAULT '',
  port VARCHAR(8) NOT NULL DEFAULT '',
  username VARCHAR(200) NOT NULL DEFAULT '',
  secret TEXT NOT NULL,
  notes VARCHAR(1000) NOT NULL DEFAULT '',
  position INT NOT NULL DEFAULT 0,
  PRIMARY KEY (id),
  KEY idx_credentials_project (project_id, position),
  CONSTRAINT fk_credentials_project FOREIGN KEY (project_id) REFERENCES projects (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
