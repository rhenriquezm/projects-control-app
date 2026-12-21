-- Cliente y etiquetas del proyecto (tags: arreglo JSON serializado). ALTER idempotente.
SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE projects ADD COLUMN client VARCHAR(120) NOT NULL DEFAULT '''', ADD COLUMN tags VARCHAR(600) NOT NULL DEFAULT ''[]''',
  'DO 0')
  FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'projects' AND COLUMN_NAME = 'client');
PREPARE ddl_stmt FROM @ddl;
EXECUTE ddl_stmt;
DEALLOCATE PREPARE ddl_stmt;
