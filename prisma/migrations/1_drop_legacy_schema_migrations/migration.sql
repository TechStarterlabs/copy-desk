-- The old hand-written migration runner kept its own version table. Prisma Migrate tracks migrations in
-- _prisma_migrations now, so the old table is no longer used.
DROP TABLE IF EXISTS schema_migrations;
