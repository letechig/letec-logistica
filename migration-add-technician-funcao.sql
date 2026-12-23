-- Funcao profissional do tecnico. Coluna aditiva e nullable.
ALTER TABLE technicians ADD COLUMN IF NOT EXISTS funcao TEXT;
