-- Bloqueio progressivo do PIN do Portal do Técnico.
-- Compatível com dados existentes: adiciona contadores sem remover ou reescrever cadastros.

ALTER TABLE technicians
  ADD COLUMN IF NOT EXISTS portal_failed_attempts INTEGER NOT NULL DEFAULT 0;

ALTER TABLE technicians
  ADD COLUMN IF NOT EXISTS portal_locked_until TIMESTAMP WITH TIME ZONE;

ALTER TABLE technicians
  ADD COLUMN IF NOT EXISTS portal_last_attempt_at TIMESTAMP WITH TIME ZONE;

CREATE INDEX IF NOT EXISTS idx_technicians_portal_locked_until
  ON technicians(portal_locked_until)
  WHERE portal_locked_until IS NOT NULL;
