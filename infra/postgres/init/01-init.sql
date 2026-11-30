-- @author      Leonardo Lima (KREV)
-- @email       leonardomalvesg@gmail.com
-- @github      https://github.com/leonardomalves
--
-- @project     polling-vs-events
-- @file        01-init.sql
-- @description Creates the extension and the application and monitoring roles at first database init.
--
-- Copyright (c) 2026 Leonardo Lima

-- Development-only passwords (public, not secrets). pve_admin is the bootstrap superuser (POSTGRES_USER).
CREATE EXTENSION IF NOT EXISTS pg_stat_statements;

CREATE ROLE pve_app     LOGIN PASSWORD 'pve_app_dev';
CREATE ROLE pve_monitor LOGIN PASSWORD 'pve_monitor_dev';
GRANT pg_monitor TO pve_monitor;

GRANT CONNECT ON DATABASE pve TO pve_app, pve_monitor;
GRANT USAGE ON SCHEMA public TO pve_app;
