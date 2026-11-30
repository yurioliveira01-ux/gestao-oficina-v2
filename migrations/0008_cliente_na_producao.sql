-- O projeto da produção passa a guardar o cliente. O almoxarifado não vê os orçamentos (onde o cliente
-- estava ligado) e precisa saber de quem é cada projeto na saída de material.
ALTER TABLE producao ADD COLUMN cliente_id TEXT REFERENCES clientes(id);
CREATE INDEX producao_cliente_id ON producao (cliente_id);

-- Projetos que já existem: o cliente do orçamento ligado.
UPDATE producao SET cliente_id = (SELECT o.cliente_id FROM orcamentos o WHERE o.id = producao.orcamento_id)
 WHERE cliente_id IS NULL AND orcamento_id IS NOT NULL;

-- Projetos importados do v84 sem orçamento: o cliente que o v84 guardava no próprio projeto (clientId).
UPDATE producao SET cliente_id = (
  SELECT c.id FROM v84_originais op
  JOIN v84_originais oc ON oc.tipo = 'cliente' AND json_extract(oc.dados, '$.id') = json_extract(op.dados, '$.clientId')
  JOIN clientes c ON c.id = oc.registro_id
  WHERE op.tipo = 'producao' AND op.registro_id = producao.id
  LIMIT 1)
 WHERE cliente_id IS NULL AND id LIKE 'v84-%';
