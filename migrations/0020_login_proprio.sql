-- Login próprio (usado na VPS, sem Cloudflare Access).
-- Estas tabelas não entram na cópia em JSON do sistema: nenhum hash de senha sai do banco.

CREATE TABLE credenciais (
  usuario_id TEXT PRIMARY KEY NOT NULL REFERENCES usuarios(id),
  senha_hash TEXT NOT NULL,
  definida_em TEXT NOT NULL,
  -- 1 = a pessoa precisa trocar a senha antes de usar o sistema (senha provisória)
  trocar_senha INTEGER NOT NULL DEFAULT 1 CHECK (trocar_senha IN (0, 1)),
  falhas INTEGER NOT NULL DEFAULT 0,
  bloqueado_ate TEXT
);

CREATE TABLE sessoes (
  -- SHA-256 do código que fica no cookie: roubar o banco não dá acesso às sessões
  id TEXT PRIMARY KEY NOT NULL,
  usuario_id TEXT NOT NULL REFERENCES usuarios(id),
  criada_em TEXT NOT NULL,
  ultimo_uso TEXT NOT NULL,
  expira_em TEXT NOT NULL,
  aparelho TEXT
);
CREATE INDEX sessoes_usuario ON sessoes (usuario_id);
CREATE INDEX sessoes_expira ON sessoes (expira_em);
