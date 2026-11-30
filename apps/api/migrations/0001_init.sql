-- @author      Leonardo Lima (KREV)
-- @email       leonardomalvesg@gmail.com
-- @github      https://github.com/leonardomalves
--
-- @project     polling-vs-events
-- @file        0001_init.sql
-- @description Initial schema: tickets table, change_seq sequence, touch trigger and least-privilege grants for pve_app.
--
-- Copyright (c) 2026 Leonardo Lima

CREATE SEQUENCE tickets_change_seq AS bigint;

CREATE TABLE tickets (
  id          uuid        PRIMARY KEY DEFAULT gen_random_uuid(),
  title       text        NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  description text        NOT NULL DEFAULT '' CHECK (char_length(description) <= 2000),
  status      text        NOT NULL DEFAULT 'open'
                          CHECK (status IN ('open', 'in_progress', 'resolved', 'closed')),
  priority    text        NOT NULL DEFAULT 'normal'
                          CHECK (priority IN ('low', 'normal', 'high')),
  version     integer     NOT NULL DEFAULT 1 CHECK (version >= 1),
  change_seq  bigint      NOT NULL DEFAULT nextval('tickets_change_seq'),
  created_at  timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at  timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER SEQUENCE tickets_change_seq OWNED BY tickets.change_seq;
CREATE UNIQUE INDEX tickets_change_seq_key ON tickets (change_seq);

CREATE FUNCTION tickets_touch() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.version    := OLD.version + 1;
  NEW.change_seq := nextval('tickets_change_seq');
  NEW.updated_at := clock_timestamp();
  RETURN NEW;
END
$$;

CREATE TRIGGER tickets_touch_bu
  BEFORE UPDATE ON tickets
  FOR EACH ROW EXECUTE FUNCTION tickets_touch();

GRANT SELECT, INSERT, UPDATE ON tickets TO pve_app;
GRANT USAGE, SELECT ON SEQUENCE tickets_change_seq TO pve_app;
