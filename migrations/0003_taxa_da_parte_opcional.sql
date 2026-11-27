-- Etapa 3 · A taxa de uma parte do pagamento pode ficar em branco (como no v84):
-- cartão ou boleto sem taxa informada bloqueia a proposta até alguém preencher.
PRAGMA defer_foreign_keys = true;

CREATE TABLE orcamento_pagamentos_nova (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  orcamento_id TEXT NOT NULL REFERENCES orcamentos(id),
  ordem INTEGER NOT NULL,
  forma TEXT NOT NULL CHECK (forma IN ('entrada', 'vista', 'entrega', 'cartao', 'debito', 'santander', 'cheque')),
  tipo_valor TEXT NOT NULL CHECK (tipo_valor IN ('percentual', 'valor', 'saldo')),
  valor REAL,
  parcelas INTEGER NOT NULL DEFAULT 1,
  carencia INTEGER NOT NULL DEFAULT 30 CHECK (carencia IN (30, 60, 90)),
  taxa REAL CHECK (taxa IS NULL OR (taxa >= 0 AND taxa < 100))
);
INSERT INTO orcamento_pagamentos_nova SELECT * FROM orcamento_pagamentos;
DROP TABLE orcamento_pagamentos;
ALTER TABLE orcamento_pagamentos_nova RENAME TO orcamento_pagamentos;
CREATE INDEX orcamento_pagamentos_orcamento_id ON orcamento_pagamentos (orcamento_id);
CREATE INDEX orcamento_pagamentos_excluido ON orcamento_pagamentos (excluido_em) WHERE excluido_em IS NOT NULL;
