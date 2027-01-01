CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL DEFAULT '',
  picture TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  user_id TEXT PRIMARY KEY,
  rate_bp INTEGER NOT NULL DEFAULT 1000,
  currency TEXT NOT NULL DEFAULT 'ILS',
  currency_chosen INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shares (
  id TEXT PRIMARY KEY,
  owner_user_id TEXT NOT NULL,
  target_email TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL,
  accepted_at TEXT,
  accepted_by TEXT,
  revoked_at TEXT,
  left_at TEXT
);

CREATE INDEX IF NOT EXISTS shares_owner ON shares (owner_user_id);
CREATE INDEX IF NOT EXISTS shares_target ON shares (accepted_by);

CREATE TABLE IF NOT EXISTS currencies (
  user_id TEXT NOT NULL,
  code TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (user_id, code)
);

CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  color TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  UNIQUE (user_id, name)
);

CREATE TABLE IF NOT EXISTS entries (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('income','donation')),
  amount INTEGER NOT NULL,
  date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('confirmed','planned')),
  title TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  rate_bp INTEGER,
  maaser INTEGER,
  currency TEXT NOT NULL DEFAULT '',
  rate REAL NOT NULL DEFAULT 1,
  amount_primary INTEGER NOT NULL DEFAULT 0,
  series_id TEXT,
  occurrence_key TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  deleted_at TEXT
);

CREATE UNIQUE INDEX IF NOT EXISTS entries_occurrence
  ON entries (user_id, series_id, occurrence_key)
  WHERE series_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS entries_user_date ON entries (user_id, date DESC);

CREATE TABLE IF NOT EXISTS entry_tags (
  entry_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  PRIMARY KEY (entry_id, tag_id)
);

CREATE TABLE IF NOT EXISTS series (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('income','donation')),
  amount INTEGER NOT NULL,
  title TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  freq TEXT NOT NULL CHECK (freq IN ('daily','weekly','monthly')),
  interval_n INTEGER NOT NULL DEFAULT 1,
  weekday INTEGER,
  day_of_month INTEGER,
  start_date TEXT NOT NULL,
  end_date TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'planned' CHECK (status IN ('planned','confirmed')),
  currency TEXT NOT NULL DEFAULT '',
  rate_mode TEXT NOT NULL DEFAULT 'current',
  rate_bp INTEGER,
  last_generated TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS series_tags (
  series_id TEXT NOT NULL,
  tag_id TEXT NOT NULL,
  PRIMARY KEY (series_id, tag_id)
);

/* Stored totals: kept current by triggers so the page never has to add up every record. */
CREATE TABLE IF NOT EXISTS totals (
  user_id TEXT PRIMARY KEY,
  income INTEGER NOT NULL DEFAULT 0,
  income_maaser INTEGER NOT NULL DEFAULT 0,
  planned_maaser INTEGER NOT NULL DEFAULT 0,
  given INTEGER NOT NULL DEFAULT 0,
  allocated INTEGER NOT NULL DEFAULT 0,
  entry_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS month_totals (
  user_id TEXT NOT NULL,
  month TEXT NOT NULL,
  income INTEGER NOT NULL DEFAULT 0,
  donation INTEGER NOT NULL DEFAULT 0,
  entry_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, month)
);

CREATE TRIGGER IF NOT EXISTS entries_totals_ins
AFTER INSERT ON entries
WHEN NEW.deleted_at IS NULL
BEGIN
  INSERT INTO totals (user_id) VALUES (NEW.user_id) ON CONFLICT(user_id) DO NOTHING;
  UPDATE totals SET
    income = income + (CASE WHEN NEW.kind = 'income' AND NEW.status = 'confirmed' THEN NEW.amount_primary ELSE 0 END),
    income_maaser = income_maaser + (CASE WHEN NEW.kind = 'income' AND NEW.status = 'confirmed' THEN IFNULL(NEW.maaser, 0) ELSE 0 END),
    planned_maaser = planned_maaser + (CASE WHEN NEW.kind = 'income' AND NEW.status = 'planned' THEN IFNULL(NEW.maaser, 0) ELSE 0 END),
    given = given + (CASE WHEN NEW.kind = 'donation' AND NEW.status = 'confirmed' THEN NEW.amount_primary ELSE 0 END),
    allocated = allocated + (CASE WHEN NEW.kind = 'donation' AND NEW.status = 'planned' THEN NEW.amount_primary ELSE 0 END),
    entry_count = entry_count + 1,
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE user_id = NEW.user_id;
  INSERT INTO month_totals (user_id, month, income, donation, entry_count)
  VALUES (NEW.user_id, substr(NEW.date, 1, 7),
          CASE WHEN NEW.kind = 'income' AND NEW.status = 'confirmed' THEN NEW.amount_primary ELSE 0 END,
          CASE WHEN NEW.kind = 'donation' THEN NEW.amount_primary ELSE 0 END, 1)
  ON CONFLICT(user_id, month) DO UPDATE SET
    income = income + excluded.income,
    donation = donation + excluded.donation,
    entry_count = entry_count + 1;
END;

CREATE TRIGGER IF NOT EXISTS entries_totals_upd
AFTER UPDATE ON entries
BEGIN
  UPDATE totals SET
    income = income - (CASE WHEN OLD.deleted_at IS NULL AND OLD.kind = 'income' AND OLD.status = 'confirmed' THEN OLD.amount_primary ELSE 0 END),
    income_maaser = income_maaser - (CASE WHEN OLD.deleted_at IS NULL AND OLD.kind = 'income' AND OLD.status = 'confirmed' THEN IFNULL(OLD.maaser, 0) ELSE 0 END),
    planned_maaser = planned_maaser - (CASE WHEN OLD.deleted_at IS NULL AND OLD.kind = 'income' AND OLD.status = 'planned' THEN IFNULL(OLD.maaser, 0) ELSE 0 END),
    given = given - (CASE WHEN OLD.deleted_at IS NULL AND OLD.kind = 'donation' AND OLD.status = 'confirmed' THEN OLD.amount_primary ELSE 0 END),
    allocated = allocated - (CASE WHEN OLD.deleted_at IS NULL AND OLD.kind = 'donation' AND OLD.status = 'planned' THEN OLD.amount_primary ELSE 0 END),
    entry_count = entry_count - (CASE WHEN OLD.deleted_at IS NULL THEN 1 ELSE 0 END),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE user_id = OLD.user_id;
  UPDATE month_totals SET
    income = income - (CASE WHEN OLD.deleted_at IS NULL AND OLD.kind = 'income' AND OLD.status = 'confirmed' THEN OLD.amount_primary ELSE 0 END),
    donation = donation - (CASE WHEN OLD.deleted_at IS NULL AND OLD.kind = 'donation' THEN OLD.amount_primary ELSE 0 END),
    entry_count = entry_count - (CASE WHEN OLD.deleted_at IS NULL THEN 1 ELSE 0 END)
  WHERE user_id = OLD.user_id AND month = substr(OLD.date, 1, 7);
  DELETE FROM month_totals WHERE user_id = OLD.user_id AND month = substr(OLD.date, 1, 7) AND entry_count <= 0;

  INSERT INTO totals (user_id) VALUES (NEW.user_id) ON CONFLICT(user_id) DO NOTHING;
  UPDATE totals SET
    income = income + (CASE WHEN NEW.deleted_at IS NULL AND NEW.kind = 'income' AND NEW.status = 'confirmed' THEN NEW.amount_primary ELSE 0 END),
    income_maaser = income_maaser + (CASE WHEN NEW.deleted_at IS NULL AND NEW.kind = 'income' AND NEW.status = 'confirmed' THEN IFNULL(NEW.maaser, 0) ELSE 0 END),
    planned_maaser = planned_maaser + (CASE WHEN NEW.deleted_at IS NULL AND NEW.kind = 'income' AND NEW.status = 'planned' THEN IFNULL(NEW.maaser, 0) ELSE 0 END),
    given = given + (CASE WHEN NEW.deleted_at IS NULL AND NEW.kind = 'donation' AND NEW.status = 'confirmed' THEN NEW.amount_primary ELSE 0 END),
    allocated = allocated + (CASE WHEN NEW.deleted_at IS NULL AND NEW.kind = 'donation' AND NEW.status = 'planned' THEN NEW.amount_primary ELSE 0 END),
    entry_count = entry_count + (CASE WHEN NEW.deleted_at IS NULL THEN 1 ELSE 0 END),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE user_id = NEW.user_id;
  INSERT INTO month_totals (user_id, month, income, donation, entry_count)
  VALUES (NEW.user_id, substr(NEW.date, 1, 7),
          CASE WHEN NEW.deleted_at IS NULL AND NEW.kind = 'income' AND NEW.status = 'confirmed' THEN NEW.amount_primary ELSE 0 END,
          CASE WHEN NEW.deleted_at IS NULL AND NEW.kind = 'donation' THEN NEW.amount_primary ELSE 0 END,
          CASE WHEN NEW.deleted_at IS NULL THEN 1 ELSE 0 END)
  ON CONFLICT(user_id, month) DO UPDATE SET
    income = income + excluded.income,
    donation = donation + excluded.donation,
    entry_count = entry_count + excluded.entry_count;
  DELETE FROM month_totals WHERE user_id = NEW.user_id AND month = substr(NEW.date, 1, 7) AND entry_count <= 0;
END;

CREATE TRIGGER IF NOT EXISTS entries_totals_del
AFTER DELETE ON entries
BEGIN
  UPDATE totals SET
    income = income - (CASE WHEN OLD.deleted_at IS NULL AND OLD.kind = 'income' AND OLD.status = 'confirmed' THEN OLD.amount_primary ELSE 0 END),
    income_maaser = income_maaser - (CASE WHEN OLD.deleted_at IS NULL AND OLD.kind = 'income' AND OLD.status = 'confirmed' THEN IFNULL(OLD.maaser, 0) ELSE 0 END),
    planned_maaser = planned_maaser - (CASE WHEN OLD.deleted_at IS NULL AND OLD.kind = 'income' AND OLD.status = 'planned' THEN IFNULL(OLD.maaser, 0) ELSE 0 END),
    given = given - (CASE WHEN OLD.deleted_at IS NULL AND OLD.kind = 'donation' AND OLD.status = 'confirmed' THEN OLD.amount_primary ELSE 0 END),
    allocated = allocated - (CASE WHEN OLD.deleted_at IS NULL AND OLD.kind = 'donation' AND OLD.status = 'planned' THEN OLD.amount_primary ELSE 0 END),
    entry_count = entry_count - (CASE WHEN OLD.deleted_at IS NULL THEN 1 ELSE 0 END),
    updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
  WHERE user_id = OLD.user_id;
  UPDATE month_totals SET
    income = income - (CASE WHEN OLD.deleted_at IS NULL AND OLD.kind = 'income' AND OLD.status = 'confirmed' THEN OLD.amount_primary ELSE 0 END),
    donation = donation - (CASE WHEN OLD.deleted_at IS NULL AND OLD.kind = 'donation' THEN OLD.amount_primary ELSE 0 END),
    entry_count = entry_count - (CASE WHEN OLD.deleted_at IS NULL THEN 1 ELSE 0 END)
  WHERE user_id = OLD.user_id AND month = substr(OLD.date, 1, 7);
  DELETE FROM month_totals WHERE user_id = OLD.user_id AND month = substr(OLD.date, 1, 7) AND entry_count <= 0;
END;
