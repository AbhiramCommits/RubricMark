-- Runs once when the Postgres volume is first created.
-- The Vitest suite uses a separate database so it can drop and recreate its schema freely.
CREATE DATABASE rubricmark_test;
