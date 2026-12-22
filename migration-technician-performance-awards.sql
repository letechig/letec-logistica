-- Premiação por desempenho técnico.
-- Migração aditiva: preserva serviços, eventos e ciclos anteriores.

ALTER TABLE technician_events
  ADD COLUMN IF NOT EXISTS technician_id UUID REFERENCES technicians(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_technician_events_technician_id_date
  ON technician_events(technician_id, date);

CREATE TABLE IF NOT EXISTS technician_performance_cycles (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  period DATE NOT NULL UNIQUE,
  mode TEXT NOT NULL DEFAULT 'pilot' CHECK (mode IN ('pilot', 'official')),
  status TEXT NOT NULL DEFAULT 'rascunho' CHECK (status IN ('rascunho', 'em_revisao', 'aprovado', 'rejeitado', 'reaberto')),
  formula JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_by_id TEXT,
  created_by_name TEXT,
  submitted_at TIMESTAMP WITH TIME ZONE,
  submitted_by_id TEXT,
  submitted_by_name TEXT,
  approved_at TIMESTAMP WITH TIME ZONE,
  approved_by_id TEXT,
  approved_by_name TEXT,
  rejection_reason TEXT,
  reopened_at TIMESTAMP WITH TIME ZONE,
  reopened_by_id TEXT,
  reopened_by_name TEXT,
  reopen_reason TEXT,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_technician_performance_cycles_period
  ON technician_performance_cycles(period);
CREATE INDEX IF NOT EXISTS idx_technician_performance_cycles_status_period
  ON technician_performance_cycles(status, period DESC);

CREATE TABLE IF NOT EXISTS technician_performance_results (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  cycle_id UUID NOT NULL REFERENCES technician_performance_cycles(id) ON DELETE CASCADE,
  technician_id UUID NOT NULL REFERENCES technicians(id) ON DELETE RESTRICT,
  technician_name TEXT NOT NULL,
  eligible_service_count INTEGER NOT NULL DEFAULT 0,
  eligible_credit NUMERIC(12,4) NOT NULL DEFAULT 0,
  completed_credit NUMERIC(12,4) NOT NULL DEFAULT 0,
  on_time_credit NUMERIC(12,4) NOT NULL DEFAULT 0,
  recorded_credit NUMERIC(12,4) NOT NULL DEFAULT 0,
  execution_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  punctuality_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  records_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  quality_score NUMERIC(5,2),
  quality_comment TEXT,
  evaluated_by_id TEXT,
  evaluated_by_name TEXT,
  evaluated_at TIMESTAMP WITH TIME ZONE,
  automatic_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  final_score NUMERIC(6,2) NOT NULL DEFAULT 0,
  has_open_serious_issue BOOLEAN NOT NULL DEFAULT false,
  eligible BOOLEAN NOT NULL DEFAULT false,
  ineligible_reasons JSONB NOT NULL DEFAULT '[]'::jsonb,
  formula_version TEXT NOT NULL DEFAULT 'v1',
  metrics JSONB NOT NULL DEFAULT '{}'::jsonb,
  evidence JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  updated_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
  UNIQUE(cycle_id, technician_id),
  CHECK (quality_score IS NULL OR (quality_score >= 0 AND quality_score <= 15))
);

CREATE INDEX IF NOT EXISTS idx_technician_performance_results_cycle_score
  ON technician_performance_results(cycle_id, final_score DESC);
CREATE INDEX IF NOT EXISTS idx_technician_performance_results_technician
  ON technician_performance_results(technician_id, cycle_id);

CREATE TABLE IF NOT EXISTS technician_performance_audits (
  id BIGSERIAL PRIMARY KEY,
  cycle_id UUID NOT NULL REFERENCES technician_performance_cycles(id) ON DELETE CASCADE,
  result_id UUID REFERENCES technician_performance_results(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  reason TEXT,
  actor_id TEXT,
  actor_name TEXT,
  before_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  after_data JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_technician_performance_audits_cycle_created
  ON technician_performance_audits(cycle_id, created_at DESC);

-- A API Node usa service_role. Bloqueia qualquer acesso direto do navegador.
ALTER TABLE technician_performance_cycles ENABLE ROW LEVEL SECURITY;
ALTER TABLE technician_performance_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE technician_performance_audits ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE technician_performance_cycles, technician_performance_results, technician_performance_audits FROM anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE technician_performance_cycles, technician_performance_results, technician_performance_audits TO service_role;
REVOKE ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
GRANT ALL PRIVILEGES ON ALL SEQUENCES IN SCHEMA public TO service_role;
