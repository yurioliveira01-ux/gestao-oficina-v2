-- Financeiro por projeto: o recebido já vem líquido (taxa de cartão/boleto descontada), o imposto só é
-- descontado se a pessoa pedir, e o cheque guarda número, emissor e fornecedor. Colunas novas e vazias.
ALTER TABLE lancamentos ADD COLUMN forma TEXT;
ALTER TABLE lancamentos ADD COLUMN parcela TEXT;
ALTER TABLE lancamentos ADD COLUMN valor_bruto REAL;
ALTER TABLE lancamentos ADD COLUMN taxa_valor REAL;
ALTER TABLE lancamentos ADD COLUMN imposto_percentual REAL CHECK (imposto_percentual IS NULL OR (imposto_percentual >= 0 AND imposto_percentual < 100));
ALTER TABLE lancamentos ADD COLUMN imposto_valor REAL;
ALTER TABLE lancamentos ADD COLUMN cheque_numero TEXT;
ALTER TABLE lancamentos ADD COLUMN cheque_emissor TEXT;
ALTER TABLE lancamentos ADD COLUMN cheque_fornecedor TEXT;
ALTER TABLE lancamentos ADD COLUMN chave TEXT;
ALTER TABLE lancamentos ADD COLUMN automatico INTEGER NOT NULL DEFAULT 0 CHECK (automatico IN (0, 1));
-- Um lançamento automático por origem (recebimento do projeto, material, hora extra…): nunca duplica.
CREATE UNIQUE INDEX lancamentos_chave_unica ON lancamentos (chave) WHERE chave IS NOT NULL;
CREATE INDEX lancamentos_orcamento ON lancamentos (orcamento_id);
