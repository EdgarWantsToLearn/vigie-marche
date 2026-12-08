CREATE TABLE IF NOT EXISTS vigie_beta_events (
  browser TEXT NOT NULL,
  kind TEXT NOT NULL,
  day TEXT NOT NULL,
  PRIMARY KEY (browser, kind, day)
);

CREATE INDEX IF NOT EXISTS vigie_beta_events_by_day ON vigie_beta_events (day);
