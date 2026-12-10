-- Equipe terceirizada cobra por projeto (sem custo diário): a equipe ganha a marca e o projeto, o valor combinado.
ALTER TABLE equipes ADD COLUMN terceirizada INTEGER NOT NULL DEFAULT 0 CHECK (terceirizada IN (0, 1));
ALTER TABLE producao ADD COLUMN custo_terceirizado REAL CHECK (custo_terceirizado IS NULL OR custo_terceirizado >= 0);
