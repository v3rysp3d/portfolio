-- Server-side browser sessions (express-session). Previously this table was
-- created at runtime by a third-party store; it now belongs to the schema like
-- every other table. The shape is unchanged, so existing sessions survive.
CREATE TABLE IF NOT EXISTS sessions (
  sid    TEXT NOT NULL PRIMARY KEY,
  sess   JSON NOT NULL,
  expire TEXT NOT NULL            -- ISO-8601 UTC
);

CREATE INDEX IF NOT EXISTS idx_sessions_expire ON sessions(expire);
