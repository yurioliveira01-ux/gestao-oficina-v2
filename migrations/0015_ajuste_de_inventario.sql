-- Ajuste de inventário: correção do saldo depois de contar o estoque (sobra entra, falta sai).
-- É uma movimentação marcada como ajuste: não é compra nem consumo de projeto. Coluna nova e vazia nos registros existentes;
-- nenhum preço, custo ou saldo é tocado.
ALTER TABLE movimentacoes ADD COLUMN ajuste INTEGER CHECK (ajuste IS NULL OR ajuste IN (0, 1));
