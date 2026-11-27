-- Custo regular de cada equipe por mês (no v84: settings.teamMonthlyCosts['AAAA-MM'][equipe]).
-- As horas extras do mês vêm das despesas extras dos projetos; o total é a soma das duas.
CREATE TABLE custos_mensais_equipe (
  id TEXT PRIMARY KEY NOT NULL,
  versao INTEGER NOT NULL DEFAULT 1 CHECK (versao > 0),
  criado_em TEXT NOT NULL,
  criado_por TEXT NOT NULL,
  alterado_em TEXT NOT NULL,
  alterado_por TEXT NOT NULL,
  excluido_em TEXT,
  equipe_id TEXT NOT NULL REFERENCES equipes(id),
  mes TEXT NOT NULL CHECK (mes GLOB '[0-9][0-9][0-9][0-9]-[01][0-9]' AND substr(mes, 6, 2) BETWEEN '01' AND '12'),
  valor REAL NOT NULL CHECK (valor >= 0)
);
CREATE UNIQUE INDEX custos_mensais_equipe_mes ON custos_mensais_equipe (equipe_id, mes) WHERE excluido_em IS NULL;
CREATE INDEX custos_mensais_equipe_excluido ON custos_mensais_equipe (excluido_em) WHERE excluido_em IS NOT NULL;
CREATE INDEX lancamentos_vencimento ON lancamentos (vencimento);
CREATE INDEX posvenda_data ON posvenda (data);
