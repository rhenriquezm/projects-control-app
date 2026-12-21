-- Subtareas (un nivel), fecha límite y prioridad en las tareas. ALTER idempotente: MySQL no tiene ADD COLUMN IF NOT EXISTS.
SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE tasks ADD COLUMN parent_id CHAR(16) NULL, ADD COLUMN due_date CHAR(10) NULL, ADD COLUMN priority TINYINT NOT NULL DEFAULT 0, ADD CONSTRAINT fk_tasks_parent FOREIGN KEY (parent_id) REFERENCES tasks (id) ON DELETE CASCADE',
  'DO 0')
  FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'tasks' AND COLUMN_NAME = 'parent_id');
PREPARE ddl_stmt FROM @ddl;
EXECUTE ddl_stmt;
DEALLOCATE PREPARE ddl_stmt;
