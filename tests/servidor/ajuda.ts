import { SELF, env } from 'cloudflare:test';
import { NOMES_TABELAS } from '../../src/shared/tabelas';

export const YURI = 'yuri@oficina.test';
export const TAINA = 'taina@oficina.test';
export const MATHEUS = 'matheus@oficina.test';
export const EMILLY = 'emilly@oficina.test';

export interface Resposta<T = any> {
  status: number;
  corpo: T;
}

/** Chama a API como se fosse a pessoa dona do e-mail. */
export async function chamar<T = any>(email: string | null, metodo: string, caminho: string, corpo?: unknown): Promise<Resposta<T>> {
  const cabecalhos: Record<string, string> = { 'Content-Type': 'application/json' };
  if (email) cabecalhos['X-Dev-Email'] = email;
  const resposta = await SELF.fetch(`https://oficina.test${caminho}`, {
    method: metodo,
    headers: cabecalhos,
    body: corpo === undefined ? undefined : JSON.stringify(corpo),
  });
  const texto = await resposta.text();
  return { status: resposta.status, corpo: texto ? JSON.parse(texto) : null };
}

/** Zera o banco e recoloca os dados iniciais (o simulador mantém os dados entre testes do mesmo arquivo). */
export async function reiniciarBanco() {
  const tabelas = [...NOMES_TABELAS, 'historico'];
  await env.DB.batch([
    env.DB.prepare('PRAGMA defer_foreign_keys = true'),
    ...tabelas.map((t) => env.DB.prepare(`DELETE FROM ${t}`)),
  ]);
  // Os dados que as migrações semeiam, como em produção: dados iniciais (0002) e o catálogo de MDF (0005).
  const dadosIniciais = env.TEST_MIGRATIONS.find((m) => m.name.includes('dados_iniciais'))!;
  await env.DB.batch(dadosIniciais.queries.map((q) => env.DB.prepare(q)));
  const catalogo = env.TEST_MIGRATIONS.find((m) => m.name.includes('catalogo_mdf'))!;
  await env.DB.batch(catalogo.queries.filter((q) => /INSERT\s+INTO/i.test(q)).map((q) => env.DB.prepare(q)));
}

/** Cadastra a equipe de teste: Yuri (admin inicial), Emilly (admin), Tainá (vendas) e Matheus (almoxarifado). */
export async function prepararEquipe() {
  await reiniciarBanco();
  await chamar(YURI, 'GET', '/api/eu');
  for (const [email, nome, perfil] of [
    [EMILLY, 'Emilly', 'administrador'],
    [TAINA, 'Tainá', 'vendas'],
    [MATHEUS, 'Matheus', 'almoxarifado'],
  ] as const) {
    const r = await chamar(YURI, 'POST', '/api/t/usuarios', { dados: { email, nome, perfil, ativo: true } });
    if (r.status !== 201) throw new Error(`falhou ao criar ${email}: ${JSON.stringify(r.corpo)}`);
  }
}

export const banco = () => env.DB;
