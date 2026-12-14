-- TECH_SPEC T2 + T4 amendments. Plain SQL so reviewers can read the constraints.
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE user_role AS ENUM ('BROKER', 'POLICYHOLDER');
CREATE TYPE policy_status AS ENUM ('DRAFT', 'PAYMENT_PENDING', 'BOUND', 'CANCELLED');
CREATE TYPE line_state AS ENUM ('QUOTED', 'ACTIVE', 'CORRECTED', 'VOIDED');
CREATE TYPE txn_type AS ENUM ('ISSUE', 'BIND', 'ENDORSEMENT', 'CORRECTION', 'CANCELLATION', 'VOID', 'REVISE');
CREATE TYPE attestation AS ENUM ('NONE', 'NO_KNOWN_LOSS', 'INSURED_AGREES');
CREATE TYPE actor_type AS ENUM ('USER', 'STRIPE', 'SYSTEM');
CREATE TYPE entry_type AS ENUM ('CHARGE', 'REVERSAL', 'RETURN_PREMIUM', 'PAYMENT', 'REFUND');
CREATE TYPE payment_status AS ENUM ('CREATED', 'PROCESSING', 'SUCCEEDED', 'FAILED', 'EXPIRED');
CREATE TYPE refund_status AS ENUM ('PENDING', 'SUCCEEDED', 'FAILED');

CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  legal_name text NOT NULL,
  contact_name text NOT NULL,
  email text NOT NULL,
  phone text,
  street text NOT NULL,
  city text NOT NULL,
  state char(2) NOT NULL,
  zip text NOT NULL CHECK (zip ~ '^[0-9]{5}$'),
  industry text NOT NULL,
  stripe_customer_id text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE CHECK (email = lower(email)),
  name text NOT NULL,
  role user_role NOT NULL,
  customer_id uuid REFERENCES customers(id),
  password_hash text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((role = 'POLICYHOLDER') = (customer_id IS NOT NULL))
);

CREATE SEQUENCE policy_number_seq START 42;

CREATE TABLE policies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_number text UNIQUE,
  customer_id uuid NOT NULL REFERENCES customers(id),
  status policy_status NOT NULL DEFAULT 'DRAFT',
  start_date date NOT NULL,
  end_date date NOT NULL,
  term_days int NOT NULL,
  timezone text NOT NULL,
  fee_cents bigint NOT NULL,
  no_known_loss_at_issue boolean NOT NULL DEFAULT false,
  bound_at timestamptz,
  cancel_effective_date date,
  cancel_reason text,
  cancelled_at timestamptz,
  created_by uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date > start_date)
);

CREATE TABLE policy_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id uuid NOT NULL REFERENCES policies(id),
  seq int NOT NULL,
  type txn_type NOT NULL,
  effective_date date,
  corrects_txn_id uuid REFERENCES policy_transactions(id),
  details jsonb NOT NULL DEFAULT '{}',
  reason_code text,
  reason_text text,
  customer_label text NOT NULL,
  attestation attestation NOT NULL DEFAULT 'NONE',
  actor_type actor_type NOT NULL,
  actor_user_id uuid REFERENCES users(id),
  request_id uuid UNIQUE,
  booked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (policy_id, seq)
);

CREATE TABLE coverage_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id uuid NOT NULL REFERENCES policies(id),
  coverage_code text NOT NULL,
  limit_cents bigint NOT NULL,
  annual_rate_cents bigint NOT NULL,
  effective_date date NOT NULL,
  end_date date NOT NULL,
  state line_state NOT NULL,
  replaces_line_id uuid REFERENCES coverage_lines(id),
  created_by_txn_id uuid REFERENCES policy_transactions(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
-- At most one live version of each coverage on a policy.
CREATE UNIQUE INDEX one_live_line ON coverage_lines (policy_id, coverage_code) WHERE state IN ('QUOTED', 'ACTIVE');

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id uuid NOT NULL REFERENCES policies(id),
  purpose text NOT NULL CHECK (purpose IN ('BIND', 'BALANCE')),
  source text NOT NULL DEFAULT 'CHECKOUT' CHECK (source IN ('CHECKOUT', 'SEED')),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  status payment_status NOT NULL DEFAULT 'CREATED',
  method text,
  method_label text,
  stripe_checkout_session_id text UNIQUE,
  stripe_payment_intent_id text UNIQUE,
  failure_reason text,
  created_by_user_id uuid REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- The database enforces one payment attempt in flight per policy (BUSINESS_SPEC 3 I5).
CREATE UNIQUE INDEX one_payment_in_flight ON payments (policy_id) WHERE status IN ('CREATED', 'PROCESSING');

CREATE TABLE refunds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id uuid NOT NULL REFERENCES policies(id),
  payment_id uuid NOT NULL REFERENCES payments(id),
  txn_id uuid NOT NULL REFERENCES policy_transactions(id),
  amount_cents bigint NOT NULL CHECK (amount_cents > 0),
  status refund_status NOT NULL DEFAULT 'PENDING',
  stripe_refund_id text UNIQUE,
  idempotency_key text NOT NULL UNIQUE,
  failure_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ord bigserial NOT NULL,
  policy_id uuid NOT NULL REFERENCES policies(id),
  type entry_type NOT NULL,
  amount_cents bigint NOT NULL,
  txn_id uuid REFERENCES policy_transactions(id),
  coverage_line_id uuid REFERENCES coverage_lines(id),
  payment_id uuid REFERENCES payments(id),
  refund_id uuid REFERENCES refunds(id),
  reverses_entry_id uuid UNIQUE REFERENCES ledger_entries(id),
  kind text NOT NULL,
  description text NOT NULL,
  period_start date,
  period_end date,
  calc jsonb,
  actor_type actor_type NOT NULL,
  actor_user_id uuid REFERENCES users(id),
  booked_at timestamptz NOT NULL DEFAULT now(),
  CHECK (txn_id IS NOT NULL OR payment_id IS NOT NULL OR refund_id IS NOT NULL),
  CHECK (
    (type IN ('CHARGE', 'REFUND') AND amount_cents > 0) OR
    (type IN ('REVERSAL', 'RETURN_PREMIUM', 'PAYMENT') AND amount_cents < 0)
  )
);
CREATE UNIQUE INDEX one_cash_entry_per_payment ON ledger_entries (payment_id) WHERE type = 'PAYMENT';
CREATE UNIQUE INDEX one_cash_entry_per_refund ON ledger_entries (refund_id) WHERE type = 'REFUND';
CREATE INDEX ledger_by_policy ON ledger_entries (policy_id, booked_at);

-- Append-only ledger: history can never be rewritten, even by a bug.
CREATE FUNCTION ledger_is_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries is append-only (% blocked)', TG_OP;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER ledger_no_update BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ledger_is_append_only();

CREATE TABLE stripe_events (
  id text PRIMARY KEY,
  type text NOT NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

CREATE TABLE integration_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  direction text NOT NULL CHECK (direction IN ('IN', 'OUT')),
  provider text NOT NULL CHECK (provider IN ('STRIPE', 'RESEND')),
  operation text NOT NULL,
  external_id text,
  policy_id uuid REFERENCES policies(id),
  outcome text NOT NULL CHECK (outcome IN ('OK', 'DUPLICATE_IGNORED', 'ERROR')),
  summary jsonb NOT NULL DEFAULT '{}',
  at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  policy_id uuid REFERENCES policies(id),
  template text NOT NULL,
  to_email text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  status text NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SENT', 'FAILED')),
  resend_id text,
  attempts int NOT NULL DEFAULT 0,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz
);
