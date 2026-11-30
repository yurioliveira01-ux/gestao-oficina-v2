-- Dois orçamentos nunca com o mesmo número. Antes, o próximo número era calculado fora da transação
-- (na tela ou na duplicação) e duas pessoas ao mesmo tempo podiam gerar o mesmo número.

-- Números já repetidos: o mais antigo fica com o número; os mais novos recebem os próximos números livres.
WITH repetidos AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY criado_em, id) AS n
  FROM (
    SELECT id, criado_em, ROW_NUMBER() OVER (PARTITION BY numero ORDER BY criado_em, id) AS posicao
    FROM orcamentos WHERE numero IS NOT NULL AND numero <> ''
  )
  WHERE posicao > 1
)
UPDATE orcamentos
SET numero = CAST((SELECT COALESCE(MAX(CAST(numero AS INTEGER)), 0) FROM orcamentos WHERE numero GLOB '[0-9]*') + (SELECT n FROM repetidos WHERE repetidos.id = orcamentos.id) AS TEXT)
WHERE id IN (SELECT id FROM repetidos);

CREATE UNIQUE INDEX orcamentos_numero_unico ON orcamentos (numero) WHERE numero IS NOT NULL AND numero <> '';
