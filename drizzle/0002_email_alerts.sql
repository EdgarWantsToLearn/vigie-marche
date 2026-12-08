CREATE TABLE IF NOT EXISTS vigie_email_subscriptions (
  token TEXT PRIMARY KEY NOT NULL,
  email TEXT NOT NULL,
  watches TEXT NOT NULL,
  origin TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS vigie_email_deliveries (
  id TEXT PRIMARY KEY NOT NULL,
  email_hash TEXT NOT NULL,
  subject TEXT NOT NULL,
  body TEXT NOT NULL,
  published_at INTEGER,
  attempted_at INTEGER NOT NULL,
  retry_at INTEGER NOT NULL,
  sent_at INTEGER
);

CREATE INDEX IF NOT EXISTS vigie_email_sent ON vigie_email_deliveries (email_hash, sent_at DESC);
