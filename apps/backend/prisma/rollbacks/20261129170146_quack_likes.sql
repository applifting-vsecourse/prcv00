-- Rollback of 20261129170146_quack_likes. Run by hand, then delete the row
-- for that migration from "_prisma_migrations".
--
-- Drops every like there is; they can't be recovered (docs/adr/0004,
-- Consequences).
DROP TABLE IF EXISTS "quack_like";
