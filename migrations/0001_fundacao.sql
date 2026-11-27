-- Etapa 1 · Fundação: todas as tabelas do sistema.
-- Cada tabela tem os campos comuns (id, versão, criado/alterado por e em, excluído em).
-- A versão sobe a cada gravação e é o que detecta conflito.

-- Quem acessa o sistema.
CREATE TABLE usuarios (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  email TEXT NOT NULL COLLATE NOCASE UNIQUE,
  nome TEXT NOT NULL,
  perfil TEXT NOT NULL CHECK (perfil IN ('administrador', 'vendas', 'almoxarifado')),
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1)),
  ultimo_acesso TEXT
);

-- Cadastro de clientes.
CREATE TABLE clientes (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  nome TEXT NOT NULL,
  documento TEXT,
  nascimento TEXT,
  telefone TEXT,
  email TEXT,
  cep TEXT,
  rua TEXT,
  numero TEXT,
  complemento TEXT,
  bairro TEXT,
  cidade TEXT,
  estado TEXT,
  etapa TEXT NOT NULL DEFAULT 'Novo contato' CHECK (etapa IN ('Novo contato', 'Em atendimento', 'Proposta enviada', 'Fechado', 'Perdido')),
  observacoes TEXT
);

-- Briefing por projeto.
CREATE TABLE briefings (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  cliente_id TEXT REFERENCES clientes(id),
  orcamento_id TEXT REFERENCES orcamentos(id),
  nome_projeto TEXT NOT NULL,
  ambientes TEXT,
  medidas TEXT,
  referencias TEXT,
  necessidades TEXT
);

-- Anotações por ambiente, com data.
CREATE TABLE briefing_notas (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  briefing_id TEXT NOT NULL REFERENCES briefings(id),
  ambiente TEXT,
  texto TEXT NOT NULL,
  postado_em TEXT NOT NULL
);

-- Arquivos enviados (o conteúdo fica no R2).
CREATE TABLE anexos (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  briefing_id TEXT REFERENCES briefings(id),
  categoria TEXT NOT NULL CHECK (categoria IN ('briefing', 'detalhamento')),
  nome_arquivo TEXT NOT NULL,
  tamanho INTEGER CHECK (tamanho IS NULL OR tamanho >= 0),
  tipo_conteudo TEXT,
  chave_armazenamento TEXT NOT NULL
);

-- Cabeçalho da proposta. Guarda também o pagamento no formato antigo do v84.
CREATE TABLE orcamentos (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  numero TEXT,
  cliente_id TEXT REFERENCES clientes(id),
  nome_projeto TEXT NOT NULL,
  descricao TEXT,
  validade TEXT,
  prazo_dias_uteis INTEGER CHECK (prazo_dias_uteis IS NULL OR prazo_dias_uteis BETWEEN 1 AND 3650),
  prazo_texto TEXT,
  condicoes TEXT,
  modo_precificacao TEXT NOT NULL DEFAULT 'Tradicional' CHECK (modo_precificacao IN ('Multiplicador', 'Tradicional', '3× materiais', 'Estimado', 'Valor definido')),
  multiplicador REAL,
  margem REAL CHECK (margem IS NULL OR (margem >= 0 AND margem <= 100)),
  imposto REAL CHECK (imposto IS NULL OR (imposto >= 0 AND imposto <= 100)),
  indicador_nome TEXT,
  comissao_indicador REAL NOT NULL DEFAULT 0 CHECK (comissao_indicador IS NULL OR (comissao_indicador >= 0 AND comissao_indicador <= 100)),
  vendedor_nome TEXT,
  comissao_vendedor REAL NOT NULL DEFAULT 0 CHECK (comissao_vendedor IS NULL OR (comissao_vendedor >= 0 AND comissao_vendedor <= 100)),
  desconto REAL NOT NULL DEFAULT 0 CHECK (desconto IS NULL OR (desconto >= 0 AND desconto <= 100)),
  valor_final REAL,
  area_m2 REAL,
  valor_m2 REAL,
  preco_definido REAL,
  pagamento_formato TEXT NOT NULL DEFAULT 'partes' CHECK (pagamento_formato IN ('partes', 'antigo')),
  pagamento_metodo TEXT,
  cartao_percentual REAL NOT NULL DEFAULT 0 CHECK (cartao_percentual IS NULL OR (cartao_percentual >= 0 AND cartao_percentual <= 100)),
  cartao_taxa REAL NOT NULL DEFAULT 0 CHECK (cartao_taxa IS NULL OR (cartao_taxa >= 0 AND cartao_taxa <= 100)),
  cartao_parcelas INTEGER NOT NULL DEFAULT 1,
  santander_percentual REAL NOT NULL DEFAULT 0 CHECK (santander_percentual IS NULL OR (santander_percentual >= 0 AND santander_percentual <= 100)),
  santander_parcelas INTEGER NOT NULL DEFAULT 1,
  santander_carencia INTEGER NOT NULL DEFAULT 30 CHECK (santander_carencia IN (30, 60, 90)),
  santander_plano TEXT,
  santander_taxa REAL CHECK (santander_taxa IS NULL OR (santander_taxa >= 0 AND santander_taxa <= 100)),
  padroes_alterados TEXT,
  situacao TEXT NOT NULL DEFAULT 'Rascunho' CHECK (situacao IN ('Rascunho', 'Enviado', 'Aprovado', 'Parcialmente aprovado', 'Recusado')),
  situacao_antes_aprovacao_parcial TEXT,
  equipe_id TEXT REFERENCES equipes(id),
  agenda_dias_por_ambiente INTEGER,
  agenda_nao_antes_de TEXT,
  agenda_termino_pedido TEXT,
  data_aprovacao TEXT,
  venda_aprovada REAL,
  ultima_venda_proposta REAL
);

-- Ambientes da proposta.
CREATE TABLE orcamento_ambientes (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  orcamento_id TEXT NOT NULL REFERENCES orcamentos(id),
  nome TEXT NOT NULL,
  ordem INTEGER NOT NULL DEFAULT 0,
  observacoes TEXT,
  preco_ajustado REAL,
  aprovado INTEGER NOT NULL DEFAULT 0 CHECK (aprovado IN (0, 1)),
  data_aprovacao TEXT,
  venda_aprovada REAL
);

-- Itens de cada ambiente (ambiente vazio = custos gerais).
CREATE TABLE orcamento_itens (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  orcamento_id TEXT NOT NULL REFERENCES orcamentos(id),
  ambiente_id TEXT REFERENCES orcamento_ambientes(id),
  ordem INTEGER NOT NULL DEFAULT 0,
  tipo TEXT NOT NULL CHECK (tipo IN ('Materiais', 'Mão de obra', 'Despesas')),
  material_id TEXT REFERENCES materiais(id),
  nome TEXT,
  descricao TEXT,
  categoria TEXT,
  unidade TEXT,
  quantidade REAL,
  custo_unitario REAL,
  perda REAL NOT NULL DEFAULT 0 CHECK (perda IS NULL OR (perda >= 0 AND perda <= 100)),
  grupo_custo TEXT
);

-- Partes do pagamento (até 12).
CREATE TABLE orcamento_pagamentos (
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
  taxa REAL NOT NULL DEFAULT 0
);

-- Projetos em produção.
CREATE TABLE producao (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  orcamento_id TEXT REFERENCES orcamentos(id),
  nome_projeto TEXT NOT NULL,
  etapa TEXT NOT NULL DEFAULT 'Medição técnica' CHECK (etapa IN ('Medição técnica', 'Projeto executivo', 'Compra de materiais', 'Corte de peças', 'Fabricação', 'Montagem', 'Instalação', 'Concluído')),
  responsavel TEXT,
  equipe_id TEXT REFERENCES equipes(id),
  prazo TEXT,
  inicio_previsto TEXT,
  termino_previsto TEXT,
  inicio_real TEXT,
  data_conclusao TEXT,
  dias_trabalhados REAL,
  custo_real_mdf REAL,
  custo_real_ferragens REAL,
  ambientes_concluidos TEXT,
  observacoes TEXT
);

-- Gastos extras do projeto em produção.
CREATE TABLE despesas_extras (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  producao_id TEXT NOT NULL REFERENCES producao(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('hora-extra', 'alimentacao', 'compra-extra')),
  equipe_id TEXT REFERENCES equipes(id),
  material_id TEXT REFERENCES materiais(id),
  descricao TEXT,
  unidade TEXT,
  quantidade REAL,
  valor_unitario REAL,
  data TEXT
);

-- Cadastro do estoque e catálogo.
CREATE TABLE materiais (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  nome TEXT NOT NULL,
  tipo TEXT,
  fornecedor TEXT,
  descricao TEXT,
  unidade TEXT NOT NULL,
  custo_unitario REAL,
  estoque_minimo REAL,
  catalogo INTEGER NOT NULL DEFAULT 0 CHECK (catalogo IN (0, 1)),
  espessura_mm REAL,
  link TEXT
);

-- Entradas e saídas de material. O saldo é a soma destas linhas.
CREATE TABLE movimentacoes (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  material_id TEXT NOT NULL REFERENCES materiais(id),
  sentido TEXT NOT NULL CHECK (sentido IN ('entrada', 'saida')),
  quantidade REAL NOT NULL CHECK (quantidade > 0),
  data TEXT NOT NULL,
  fornecedor TEXT,
  nota_numero TEXT,
  nota_foto TEXT,
  custo_unitario REAL,
  integrante_id TEXT REFERENCES integrantes(id),
  equipe_id TEXT REFERENCES equipes(id),
  destino TEXT CHECK (destino IN ('geral', 'projeto')),
  producao_id TEXT REFERENCES producao(id),
  motivo TEXT
);

-- Equipes de produção.
CREATE TABLE equipes (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  nome TEXT NOT NULL UNIQUE,
  custo_diario REAL,
  custo_mensal REAL,
  ativa INTEGER NOT NULL DEFAULT 1 CHECK (ativa IN (0, 1))
);

-- Pessoas de cada equipe.
CREATE TABLE integrantes (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  equipe_id TEXT NOT NULL REFERENCES equipes(id),
  nome TEXT NOT NULL,
  ativo INTEGER NOT NULL DEFAULT 1 CHECK (ativo IN (0, 1))
);

-- Fluxo de caixa.
CREATE TABLE lancamentos (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  descricao TEXT NOT NULL,
  tipo TEXT NOT NULL CHECK (tipo IN ('Receita', 'Despesa')),
  categoria TEXT,
  valor REAL NOT NULL,
  vencimento TEXT NOT NULL,
  situacao TEXT NOT NULL DEFAULT 'Pendente' CHECK (situacao IN ('Pendente', 'Liquidado')),
  data_liquidacao TEXT,
  orcamento_id TEXT REFERENCES orcamentos(id)
);

-- Pesquisas de satisfação, manutenções e pós-vendas.
CREATE TABLE posvenda (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  nome TEXT NOT NULL,
  cliente_id TEXT REFERENCES clientes(id),
  orcamento_id TEXT REFERENCES orcamentos(id),
  tipo TEXT NOT NULL CHECK (tipo IN ('Pesquisa de satisfação', 'Manutenção', 'Pós-venda')),
  equipe_id TEXT REFERENCES equipes(id),
  situacao TEXT NOT NULL DEFAULT 'Pendente' CHECK (situacao IN ('Pendente', 'Realizado')),
  nota INTEGER CHECK (nota IS NULL OR nota BETWEEN 0 AND 10),
  data TEXT,
  descricao TEXT
);

-- Padrões da empresa (uma linha só, id = 'empresa').
CREATE TABLE configuracoes (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  nome_proposta TEXT NOT NULL,
  imposto_padrao REAL CHECK (imposto_padrao IS NULL OR (imposto_padrao >= 0 AND imposto_padrao <= 100)),
  comissao_padrao REAL NOT NULL DEFAULT 0 CHECK (comissao_padrao IS NULL OR (comissao_padrao >= 0 AND comissao_padrao <= 100)),
  multiplicador_padrao REAL NOT NULL DEFAULT 3,
  margem_padrao REAL NOT NULL DEFAULT 0 CHECK (margem_padrao IS NULL OR (margem_padrao >= 0 AND margem_padrao <= 100)),
  custos_fixos_mensais REAL NOT NULL DEFAULT 0,
  horas_produtivas REAL NOT NULL DEFAULT 0,
  dias_por_ambiente INTEGER NOT NULL DEFAULT 5 CHECK (dias_por_ambiente BETWEEN 1 AND 90)
);

-- Taxas de débito, crédito e boleto Santander (editáveis; referência = valor do v84).
CREATE TABLE taxas (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  forma TEXT NOT NULL CHECK (forma IN ('debito', 'credito', 'santander')),
  parcelas INTEGER NOT NULL,
  carencia INTEGER NOT NULL DEFAULT 0,
  taxa REAL NOT NULL CHECK (taxa >= 0 AND taxa < 100),
  referencia REAL,
  UNIQUE (forma, parcelas, carencia)
);

-- Dias que não contam no prazo. sistema = feriado nacional fixo, travado.
CREATE TABLE feriados (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  data TEXT NOT NULL,
  nome TEXT NOT NULL,
  repete_todo_ano INTEGER NOT NULL DEFAULT 0 CHECK (repete_todo_ano IN (0, 1)),
  sistema INTEGER NOT NULL DEFAULT 0 CHECK (sistema IN (0, 1))
);

-- Registro de cada alteração. O id é também o número sequencial das mudanças,
-- usado pelos aparelhos para pedir "tudo desde a mudança nº X" ao reconectar.
CREATE TABLE historico (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tabela TEXT NOT NULL,
  registro_id TEXT NOT NULL,
  acao TEXT NOT NULL CHECK (acao IN ('criar', 'alterar', 'excluir', 'restaurar', 'apagar')),
  versao INTEGER,
  usuario_id TEXT NOT NULL,
  usuario_nome TEXT NOT NULL,
  em TEXT NOT NULL,
  campos TEXT,
  antes TEXT,
  depois TEXT
);
CREATE INDEX historico_registro ON historico (tabela, registro_id, id);
CREATE INDEX historico_usuario ON historico (usuario_id, id);

-- Trava de conferência: uma gravação insere aqui uma linha com ok = 0 quando uma
-- condição falha (versão desatualizada, por exemplo). O CHECK recusa a linha e
-- desfaz a transação inteira, então o registro e o histórico nunca ficam pela metade.
CREATE TABLE _conferencia (
  motivo TEXT NOT NULL,
  ok INTEGER NOT NULL,
  CONSTRAINT versao_desatualizada CHECK (motivo <> 'versao' OR ok = 1),
  CONSTRAINT registro_travado CHECK (motivo <> 'travado' OR ok = 1),
  CONSTRAINT saldo_insuficiente CHECK (motivo <> 'saldo' OR ok = 1)
);

-- Índices das ligações mais usadas.
CREATE INDEX briefings_cliente_id ON briefings (cliente_id);
CREATE INDEX briefing_notas_briefing_id ON briefing_notas (briefing_id);
CREATE INDEX anexos_briefing_id ON anexos (briefing_id);
CREATE INDEX orcamentos_cliente_id ON orcamentos (cliente_id);
CREATE INDEX orcamento_ambientes_orcamento_id ON orcamento_ambientes (orcamento_id);
CREATE INDEX orcamento_itens_orcamento_id ON orcamento_itens (orcamento_id);
CREATE INDEX orcamento_pagamentos_orcamento_id ON orcamento_pagamentos (orcamento_id);
CREATE INDEX producao_orcamento_id ON producao (orcamento_id);
CREATE INDEX despesas_extras_producao_id ON despesas_extras (producao_id);
CREATE INDEX movimentacoes_material_id ON movimentacoes (material_id);
CREATE INDEX movimentacoes_producao_id ON movimentacoes (producao_id);
CREATE INDEX integrantes_equipe_id ON integrantes (equipe_id);
CREATE INDEX lancamentos_orcamento_id ON lancamentos (orcamento_id);
CREATE INDEX posvenda_orcamento_id ON posvenda (orcamento_id);

-- Índices da lixeira.
CREATE INDEX usuarios_excluido ON usuarios (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX clientes_excluido ON clientes (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX briefings_excluido ON briefings (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX briefing_notas_excluido ON briefing_notas (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX anexos_excluido ON anexos (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX orcamentos_excluido ON orcamentos (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX orcamento_ambientes_excluido ON orcamento_ambientes (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX orcamento_itens_excluido ON orcamento_itens (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX orcamento_pagamentos_excluido ON orcamento_pagamentos (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX producao_excluido ON producao (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX despesas_extras_excluido ON despesas_extras (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX materiais_excluido ON materiais (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX movimentacoes_excluido ON movimentacoes (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX equipes_excluido ON equipes (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX integrantes_excluido ON integrantes (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX lancamentos_excluido ON lancamentos (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX posvenda_excluido ON posvenda (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX configuracoes_excluido ON configuracoes (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX taxas_excluido ON taxas (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX feriados_excluido ON feriados (excluido_em) WHERE excluido_em IS NOT NULL;
