-- Perfil del usuario: nombre, apellido y correo (opcionales). El nombre de usuario no cambia.
-- ALTER idempotente: MySQL no tiene ADD COLUMN IF NOT EXISTS.
SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE users ADD COLUMN first_name VARCHAR(100) NOT NULL DEFAULT \'\', ADD COLUMN last_name VARCHAR(100) NOT NULL DEFAULT \'\', ADD COLUMN email VARCHAR(254) NOT NULL DEFAULT \'\'',
  'DO 0')
  FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'first_name');
PREPARE ddl_stmt FROM @ddl;
EXECUTE ddl_stmt;
DEALLOCATE PREPARE ddl_stmt;
