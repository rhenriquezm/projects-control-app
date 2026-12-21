-- Segundo factor (TOTP) del usuario. El secreto va cifrado con ENCRYPTION_KEY; los códigos de recuperación, como hash SHA-256.
-- ALTER idempotente: MySQL no tiene ADD COLUMN IF NOT EXISTS.
SET @ddl = (SELECT IF(COUNT(*) = 0,
  'ALTER TABLE users ADD COLUMN totp_secret TEXT NULL, ADD COLUMN totp_enabled TINYINT NOT NULL DEFAULT 0, ADD COLUMN totp_last_step BIGINT NOT NULL DEFAULT 0, ADD COLUMN totp_fail_count INT NOT NULL DEFAULT 0, ADD COLUMN totp_locked_until DATETIME(3) NULL, ADD COLUMN recovery_hashes TEXT NULL',
  'DO 0')
  FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'users' AND COLUMN_NAME = 'totp_secret');
PREPARE ddl_stmt FROM @ddl;
EXECUTE ddl_stmt;
DEALLOCATE PREPARE ddl_stmt;
