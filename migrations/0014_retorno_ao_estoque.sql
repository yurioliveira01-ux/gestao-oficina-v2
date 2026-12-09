-- Retorno ao estoque: material que saiu para um projeto (ou para uso geral) e voltou sem ser usado.
-- É uma entrada marcada como retorno: soma ao saldo, devolve a quantidade ao projeto de onde voltou e não conta como compra.
-- Coluna nova e vazia nos registros existentes; nenhum preço, custo ou saldo é tocado.
ALTER TABLE movimentacoes ADD COLUMN retorno INTEGER CHECK (retorno IS NULL OR retorno IN (0, 1));
