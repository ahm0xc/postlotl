CREATE TABLE spool_cursor (
  id UTINYINT PRIMARY KEY CHECK (id = 1),
  last_spool_id BIGINT NOT NULL
);

INSERT INTO spool_cursor (id, last_spool_id) VALUES (1, 0);
