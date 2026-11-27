-- Registro original de cada item importado do v84 (o JSON como estava no backup), para consulta.
CREATE TABLE v84_originais (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  tipo TEXT NOT NULL,
  tabela TEXT,
  registro_id TEXT,
  dados TEXT NOT NULL
);
CREATE INDEX v84_originais_registro ON v84_originais (registro_id);
CREATE INDEX v84_originais_excluido ON v84_originais (excluido_em) WHERE excluido_em IS NOT NULL;
