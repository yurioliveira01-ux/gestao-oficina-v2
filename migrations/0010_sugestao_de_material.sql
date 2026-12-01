-- Lista de compras: a IA sugere o material de um item digitado à mão, e a sugestão fica guardada para
-- uma pessoa confirmar. A sugestão NUNCA vale como ligação: só material_id entra nas contas.
ALTER TABLE orcamento_itens ADD COLUMN material_sugerido_id TEXT REFERENCES materiais(id);
