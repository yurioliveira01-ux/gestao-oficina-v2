-- Dados que o contrato de compra pede e o cadastro do cliente ainda não tinha. Colunas novas e vazias: nada existente é alterado.
ALTER TABLE clientes ADD COLUMN estado_civil TEXT;
ALTER TABLE clientes ADD COLUMN nacionalidade TEXT;
ALTER TABLE clientes ADD COLUMN profissao TEXT;
ALTER TABLE clientes ADD COLUMN rg TEXT;
