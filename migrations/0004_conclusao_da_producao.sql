-- Etapa 4 · Ao concluir um projeto, guarda o prazo e a equipe daquele momento
-- (usados nos relatórios de equipe: entregas e pontualidade), como no v84.
ALTER TABLE producao ADD COLUMN prazo_na_conclusao TEXT;
ALTER TABLE producao ADD COLUMN equipe_na_conclusao TEXT;
