-- 019: постоянное хранилище платежей и финансовых документов.
-- DEV JSON-хранилище не затрагивается.

CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  kind TEXT NOT NULL,
  legal_type TEXT NOT NULL DEFAULT '',
  amount BIGINT NOT NULL CHECK (amount >= 0),
  method TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending',
  provider TEXT NOT NULL DEFAULT 'mock',
  provider_payment_id TEXT,
  provider_status TEXT,
  idempotence_key TEXT NOT NULL UNIQUE,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  paid_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS payments_provider_payment_id_uidx
  ON payments(provider_payment_id)
  WHERE provider_payment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS payments_user_kind_status_idx
  ON payments(user_id, kind, status);

CREATE TABLE IF NOT EXISTS finance_ledger (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  payment_id UUID NOT NULL UNIQUE REFERENCES payments(id) ON DELETE RESTRICT,
  entry JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS finance_ledger_account_created_idx
  ON finance_ledger(account_id, created_at DESC);

CREATE TABLE IF NOT EXISTS finance_receipts (
  id UUID PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  payment_id UUID NOT NULL UNIQUE REFERENCES payments(id) ON DELETE RESTRICT,
  receipt JSONB NOT NULL,
  issued_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS finance_receipts_account_issued_idx
  ON finance_receipts(account_id, issued_at DESC);
