-- Ajuste manual da lista de compras de cada projeto (quantidade a comprar, trocar material, adicionar, remover).
-- Tabela à parte: não toca em orçamento, itens, custos nem preços. Um ajuste ativo por projeto e material.
CREATE TABLE compras_ajustes (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  producao_id TEXT NOT NULL REFERENCES producao(id),
  material_id TEXT NOT NULL REFERENCES materiais(id),
  acao TEXT NOT NULL CHECK (acao IN ('quantidade', 'trocar', 'adicionar', 'remover')),
  material_novo_id TEXT REFERENCES materiais(id),
  quantidade REAL CHECK (quantidade IS NULL OR quantidade >= 0),
  observacao TEXT
);
CREATE UNIQUE INDEX compras_ajustes_um_por_material ON compras_ajustes (producao_id, material_id) WHERE excluido_em IS NULL;
CREATE INDEX compras_ajustes_producao ON compras_ajustes (producao_id);
