CREATE TABLE IF NOT EXISTS accounts (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  kind TEXT NOT NULL CHECK (kind IN ('credit_card','checking','savings')),
  source TEXT NOT NULL CHECK (source IN ('boa_deposit','boa_card','robinhood_card')),
  color TEXT NOT NULL,
  hidden INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS account_numbers (
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  last4 TEXT NOT NULL CHECK (length(last4) = 4),
  PRIMARY KEY (account_id, last4)
);
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  sort INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rules (
  id INTEGER PRIMARY KEY,
  pattern TEXT NOT NULL,
  category_id INTEGER REFERENCES categories(id) ON DELETE CASCADE,
  exclude INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL CHECK (source IN ('builtin','user')),
  created_at TEXT NOT NULL,
  UNIQUE (pattern, source)
);
CREATE TABLE IF NOT EXISTS statements (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  file_name TEXT NOT NULL,
  sha256 TEXT NOT NULL UNIQUE,
  stored_path TEXT NOT NULL,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  imported_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS people (
  id INTEGER PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS txns (
  id INTEGER PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id),
  txn_date TEXT NOT NULL,
  amount_cents INTEGER NOT NULL,
  raw_desc TEXT NOT NULL,
  merchant TEXT NOT NULL,
  desc_key TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('charge','refund','payment','transfer','income')),
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  category_source TEXT NOT NULL DEFAULT 'none' CHECK (category_source IN ('rule','manual','none')),
  excluded INTEGER NOT NULL DEFAULT 0,
  exclude_reason TEXT,
  note TEXT,
  created_at TEXT NOT NULL,
  split_ways INTEGER NOT NULL DEFAULT 1,
  person_id INTEGER REFERENCES people(id)
);
CREATE INDEX IF NOT EXISTS txns_match ON txns(account_id, txn_date, amount_cents);
CREATE TABLE IF NOT EXISTS txn_sources (
  txn_id INTEGER NOT NULL REFERENCES txns(id) ON DELETE CASCADE,
  statement_id INTEGER NOT NULL REFERENCES statements(id) ON DELETE CASCADE,
  page INTEGER,
  line INTEGER,
  ordinal INTEGER NOT NULL,
  PRIMARY KEY (txn_id, statement_id)
);
