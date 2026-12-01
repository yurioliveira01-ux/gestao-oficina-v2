-- Conferência da lista de compras de cada projeto: quem conferiu, quando, e a "assinatura" da lista naquele momento
-- (para saber se ela mudou depois). Campos automáticos: ninguém edita à mão. Não toca em preço nem em custo.
ALTER TABLE producao ADD COLUMN compras_conferida_em TEXT;
ALTER TABLE producao ADD COLUMN compras_conferida_por TEXT;
ALTER TABLE producao ADD COLUMN compras_conferida_assinatura TEXT;
