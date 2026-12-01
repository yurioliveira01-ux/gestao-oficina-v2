# Agente de compras e estoque — desenho

Aprovado pelo Yuri em 30/11/2026, na conversa.

## Intenção
A Oficina quer um ecossistema de agentes de IA. O primeiro é o de compras e estoque, porque usa dados que já
estão estruturados no sistema e tem pouco risco de erro. O objetivo é que ninguém monte a lista de compras
na mão: o sistema mostra o que falta comprar, por fornecedor, e o Matheus confere.

## Objetivos
- Tela "Lista de compras", calculada na hora a partir dos dados do sistema, sem salvar a lista.
- Aprovar a venda cria o projeto em produção, na etapa "Projeto executivo", e já dispara o agente: a IA sugere o material de cada item digitado à mão e a sugestão fica guardada para o Matheus confirmar. Vale só para aprovações feitas depois da publicação, não para os orçamentos já aprovados (decisão do Yuri em 30/11).
- O Matheus (almoxarifado) confere e corrige a lista, sem ver valores. Administradores veem os custos.
- Texto pronto por fornecedor, para copiar e enviar no WhatsApp.

## Fora do escopo
- O agente não compra, não altera estoque e não envia mensagens sozinho.
- Conferência de projeto com contrato (próximo agente, desenho à parte).
- Os outros agentes (mídias sociais, agenda, atendimento no WhatsApp).

## Regras
1. **Projetos considerados:** orçamento aprovado (total ou parcial, só ambientes aprovados) com produção na
   etapa "Projeto executivo" ou "Compra de materiais".
2. **Necessidade por material:** soma dos itens do tipo "Materiais" com `material_id`, quantidade × (1 + perda/100).
3. **Saldo:** o saldo atual do estoque (soma das movimentações, mesma regra de `src/regras/estoque.ts`) é
   descontado. Com dois projetos disputando o mesmo material, o de prazo mais curto reserva primeiro.
4. **Reposição:** o que falta para o saldo voltar ao estoque mínimo entra na lista, mesmo sem projeto.
5. **Saída:** lista agrupada por `materiais.fornecedor`; cada linha mostra material, quantidade, unidade e
   os projetos de origem. Administradores veem também o custo estimado (`custo_unitario`).
6. **Itens sem cadastro** (digitados à mão, sem `material_id`) não entram nas contas. Vão para a seção "Revisar".
7. **Aprovação cria produção:** ao aprovar o orçamento, se ainda não existe cartão de produção ligado a ele,
   cria um na etapa "Projeto executivo", com o prazo calculado como hoje. Se já existe, não muda nada.

## Papel da IA
As contas são feitas por código, para não errarem. A IA (API da Anthropic, chamada pelo servidor) faz duas coisas:
- Sugerir o material do catálogo para cada item da seção "Revisar". Com dúvida, o item fica em "Revisar", sem chute.
  Quem confirma a ligação é o Matheus.
- Escrever a mensagem de cada fornecedor.

A chave da API fica em segredo do Worker. Sem ela, a IA fica desligada e a lista, as contas e a seção "Revisar"
continuam funcionando; o texto ao fornecedor sai num modelo fixo.

## Permissões
- Administrador: lista completa, com custos.
- Almoxarifado: lista sem valores, e confirma ou corrige as ligações da seção "Revisar".
- Vendas: sem acesso.
Aplicadas pelo servidor, na mesma matriz de `src/shared/permissoes.ts`. Os orçamentos continuam invisíveis
para o almoxarifado: o servidor devolve a ele só os dados da lista, sem valores.

## Abordagens consideradas
- A) Dentro do sistema, como tela nova. **Escolhida.**
- B) Soltos, via Claude, com planilhas exportadas: funciona já, mas é manual e não conversa com o sistema.
- C) Híbrido: perdeu o sentido quando se confirmou que o sistema já está todo publicado.

## Decisões tomadas ao montar o plano (a confirmar com o Yuri)
- O que já saiu do estoque para o projeto (saídas com destino "projeto") abate a necessidade dele.
- A ordem de reserva usa as datas guardadas no cartão (término previsto, prazo); sem datas, vale quem foi aprovado primeiro.
- A aprovação não é retroativa (confirmado pelo Yuri): orçamentos já aprovados sem cartão continuam na lista "sem produção" do Painel.
- A lista e a mensagem ao fornecedor seguem calculadas na hora, porque dependem do estoque de agora; só o cartão e as sugestões de ligação são adiantados e guardados na aprovação (coluna nova `orcamento_itens.material_sugerido_id`).
- Item com unidade diferente da do material, ou sem quantidade, vai para "Revisar".

## Fica para quem constrói
Nome e posição da tela no menu, formato exato do texto ao fornecedor, modelo de IA e limite de chamadas,
testes e roteiros, em linha com o que o repositório já faz (`src/regras`, `tests`).
