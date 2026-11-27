# Estrutura do backup do v84 (sem dados pessoais)

Formato: `oficina-v1`. Só nomes de campos, contagens e valores de listas fechadas.

| Coleção | Registros |
|---|---|
| projects (orçamentos) | 100 |
| operations.clients | 95 |
| operations.briefs | 6 |
| operations.jobs | 32 |
| operations.ledger | 0 |
| operations.stock | 1133 |
| operations.moves | 727 |
| operations.cut | 0 |
| operations.nps | 0 |

## Orçamentos (`projects`)

Campos: `id` (100), `name` (100), `client` (100), `items` (100), `payment` (100), `number` (95), `mode` (95), `pricingOverrides` (95), `clientId` (92), `rooms` (92), `status` (79), `fixedPrice` (77), `sourceId` (76), `validity` (74), `terms` (73), `delivery` (73), `marcenpro` (72), `description` (15), `createdAt` (13), `deletedAt` (8), `team` (8), `teamDays` (8), `teamNotBefore` (8), `teamEndOn` (7), `approvedSale` (7), `roomNotes` (4), `lastProposalSale` (4), `deliveryDays` (3), `approvedOn` (3), `actualFinances` (1), `teamStartedOn` (1), `roomPrices` (1), `roomApprovals` (1) 

Situação: Enviado (45), Aprovado (30), None (21), Recusado (4) 

Modo: Valor definido (77), Multiplicador (18), None (5) 

`payment`: `tax` (100), `referral` (100), `margin` (100), `discount` (100), `cardShare` (100), `cardRate` (100), `finance` (100), `installments` (100), `grace` (100), `seller` (95), `multiplier` (90), `method` (13), `cardInstallments` (12), `sellerName` (12), `referralName` (12), `composition` (2), `finalPrice` (1), `santanderRate` (1) 

Formato do pagamento: partes (composition) 2 · antigo 98 

`payment.composition[]`: `method` (4), `unit` (4), `value` (4), `rate` (4), `installments` (4), `grace` (4) 

Método: None (87), cartao (7), vista (3), dividido (1), misto (1), santander (1) 

`items[]` (406 itens): `id` (406), `kind` (406), `room` (406), `name` (406), `unit` (406), `qty` (406), `cost` (406), `loss` (406), `stockId` (289), `createdAt` (231), `description` (70), `category` (70), `materialCategory` (70) 

Tipo de item: Materiais (371), Despesas (35) 

`marcenpro`: `cliente_id` (72), `created_date` (72), `valor_final_prazo` (72), `ambientes` (72), `observacoes` (72), `pagamentos` (72) 

`actualFinances`: `days` (1), `groupedMaterialCosts` (1) 

`roomApprovals[]`: `key` (1), `name` (1), `sale` (1), `approvedOn` (1) 

Tipo de `rooms`: list (92), NoneType (8) 

Tipo de `roomNotes`: dict (4) 


## operations.clients (95)

Campos: `name` (95), `stage` (95), `id` (95), `phone` (91), `address` (91), `notes` (91), `email` (90), `document` (89), `sourceId` (79), `birthDate` (14), `cep` (14), `street` (14), `addressNumber` (14), `neighborhood` (14), `city` (14), `state` (14), `createdAt` (6), `deletedAt` (2) 

`stage`: Proposta enviada (39), Novo contato (24), Fechado (24), Perdido (6), Em atendimento (2) 


## operations.briefs (6)

Campos: `name` (6), `client` (6), `quote` (6), `room` (6), `dimensions` (6), `references` (6), `notes` (6), `id` (6), `createdAt` (3) 

`roomEntries` presentes: 0 


## operations.jobs (32)

Campos: `name` (32), `stage` (32), `due` (32), `id` (32), `quote` (30), `sourceId` (29), `startedOn` (29), `clientId` (26), `completedOn` (17), `completedDue` (17), `completedTeam` (17), `owner` (13), `notes` (13), `progress` (10), `completedTeamRooms` (1), `createdAt` (1) 

`stage`: Concluído (18), Corte de peças (5), Planejamento e projeto (3), Instalação (3), Montagem (2), Medição técnica (1) 

`completedTeam`:  (16), None (15), R (1) 


## operations.stock (1133)

Campos: `id` (1133), `name` (1133), `category` (1133), `unit` (1133), `cost` (1133), `min` (1133), `supplier` (1133), `description` (1133), `createdAt` (3) 

`category`: fita_de_borda (385), ferragens (350), mdf (290), insumos (81), verniz_tinta (10), cola_adesivo (8), outros (6), Ferragens (2), puxadores (1) 

`unit`: Unidade (1118), Caixa (12), Metro Quadrado (2), 0 (1) 


## operations.moves (727)

Campos: `id` (727), `stock` (727), `delta` (727), `quote` (727), `reason` (727), `date` (727), `job` (91), `projectName` (91), `createdAt` (90), `team` (81) 

`team`: None (646),  (32), R (15), AF&F (13), V&M (8), W&D (7), L&AS (6) 

`reason`: texto livre (623 são "Saldo inicial · MarcenPro"; os demais citam pessoas e projetos, não listados aqui).

`delta` positivo (entradas): 647 · negativo (saídas): 80 


## operations.ledger (0)


## operations.nps (0)


## operations.cut (0)


## operations.settings

Campos: `company`, `tax`, `referral`, `multiplier`, `margin`, `fixed`, `hours`, `teamMonthlyCosts`, `marcenProRepair20261125`, `marcenProProduction20261125` 

`teamMonthlyCosts`: dict ['2026-11'] 

`paymentRates` presente: False

## Observações para o importador (etapa 7)

- `mode` ausente (5) e `status` ausente (21) se comportam no v84 como "Tradicional" e "Rascunho".
- `payment.sellerName` e `payment.referralName` vão para vendedor e indicador; `terms` → condições; `validity` → validade; `delivery` → prazo em texto.
- `roomNotes` (objeto por ambiente) vai para as observações de cada ambiente.
- `settings.teamMonthlyCosts` guarda o custo das equipes **por mês** (`AAAA-MM` → equipe → valor).
- `moves.delta` tem sinal: positivo = entrada, negativo = saída; `moves.team` usa o nome da equipe.
- O registro original de cada item fica guardado no sistema novo, para consulta.
