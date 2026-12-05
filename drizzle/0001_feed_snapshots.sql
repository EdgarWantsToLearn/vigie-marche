CREATE TABLE vigie_feed_snapshots (
  market text PRIMARY KEY NOT NULL,
  payload text,
  checked_at integer,
  attempted_at integer NOT NULL,
  last_error text
);
