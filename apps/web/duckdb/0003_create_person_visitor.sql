CREATE TABLE person_visitor (
  project_id VARCHAR NOT NULL,
  visitor_id VARCHAR NOT NULL,
  distinct_id VARCHAR NOT NULL,
  person_id VARCHAR,
  linked_at TIMESTAMPTZ NOT NULL,
  PRIMARY KEY (project_id, visitor_id)
);

INSERT INTO person_visitor (project_id, visitor_id, distinct_id, person_id, linked_at)
SELECT project_id, visitor_id, distinct_id, NULL, occurred_at
FROM events
WHERE type = 'identify' AND distinct_id IS NOT NULL
QUALIFY row_number() OVER (
  PARTITION BY project_id, visitor_id
  ORDER BY received_at DESC, rowid DESC
) = 1;
