-- 016: PostgreSQL storage for monthly tariff usage and fair-use unlocks
CREATE TABLE IF NOT EXISTS seller_usage_counters (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action TEXT NOT NULL,
  month_key CHAR(7) NOT NULL,
  used INTEGER NOT NULL DEFAULT 0 CHECK (used >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, action, month_key)
);

CREATE INDEX IF NOT EXISTS seller_usage_counters_month_idx
  ON seller_usage_counters (month_key, action);

CREATE TABLE IF NOT EXISTS seller_fair_use_unlocks (
  user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  unlocked_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  via TEXT NOT NULL DEFAULT 'manual_support'
);
