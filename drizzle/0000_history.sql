CREATE TABLE vigie_disclosures (
  market text NOT NULL,
  accession text NOT NULL,
  published text NOT NULL,
  detail integer NOT NULL,
  payload text NOT NULL,
  PRIMARY KEY (market, accession)
);
--> statement-breakpoint
CREATE INDEX vigie_disclosures_by_publication ON vigie_disclosures (market, published);
