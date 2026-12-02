-- Notas fiscais / comprovantes do custo real de cada projeto, guardados na Produção (o arquivo fica no R2).
-- Tabela nova e à parte: não toca em estoque, custos, orçamentos nem preços.
CREATE TABLE notas_fiscais (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  producao_id TEXT NOT NULL REFERENCES producao(id),
  cliente_id TEXT REFERENCES clientes(id),
  descricao TEXT,
  nome_arquivo TEXT NOT NULL,
  tamanho INTEGER CHECK (tamanho IS NULL OR tamanho >= 0),
  tipo_conteudo TEXT,
  chave_armazenamento TEXT NOT NULL
);
CREATE INDEX notas_fiscais_producao_id ON notas_fiscais (producao_id);
CREATE INDEX notas_fiscais_excluido ON notas_fiscais (excluido_em) WHERE excluido_em IS NOT NULL;
