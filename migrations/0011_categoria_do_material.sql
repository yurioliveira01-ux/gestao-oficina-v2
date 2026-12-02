-- Categoria do material, para a lista de compras: mdf, fita_de_borda, ferragens, puxadores, led ou outros.
-- É uma coluna NOVA e separada do "tipo": o tipo alimenta o agrupamento de custos dos orçamentos e não muda.
-- Nenhum preço ou custo é tocado. Fica vazia até a classificação do estoque (scripts/classificar-estoque.mjs);
-- enquanto estiver vazia, o sistema deduz a categoria pelo tipo e pelo nome.
ALTER TABLE materiais ADD COLUMN categoria TEXT CHECK (categoria IS NULL OR categoria IN ('mdf', 'fita_de_borda', 'ferragens', 'puxadores', 'led', 'outros'));
