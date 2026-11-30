// Importa o backup do v84 direto no banco de produção (D1), com o MESMO código do servidor
// (src/worker/importacao.ts: validação, pular o que já existe, atualizar o que mudou, histórico).
// Serve para quando não dá para usar a tela "Importar do v84" (ex.: de um computador sem o login do Access).
//
// Uso (precisa da credencial da Cloudflare para api.cloudflare.com):
//   npx esbuild scripts/importar-v84.ts --bundle --platform=node --format=esm --outfile=dist/importar-v84.mjs
//   NODE_USE_ENV_PROXY=1 node dist/importar-v84.mjs <backup-oficina.json> <email-do-administrador>            (só confere)
//   NODE_USE_ENV_PROXY=1 node dist/importar-v84.mjs <backup-oficina.json> <email-do-administrador> --gravar   (grava)
//   NODE_USE_ENV_PROXY=1 node dist/importar-v84.mjs <backup-oficina.json> <email-do-administrador> --acertar-ordem
//     (só para registros já importados e nunca editados: acerta a ordem "mais recente primeiro" como no v84)
// Só imprime contagens e totais, nunca dados de clientes.

import { readFileSync } from 'node:fs';
import { codigosDoBackup, converterBackup, ORDEM_IMPORTACAO } from '../src/regras/importacao';
import { importarLinhas, limparRemovidosNoV84 } from '../src/worker/importacao';
import { atualizarEmLote, type Contexto } from '../src/worker/registros';
import { deBanco } from '../src/worker/conversao';
import { calcularOrcamento } from '../src/regras/orcamento';
import { approvedQuoteSale } from '../src/regras/nucleo/custos';
import { hojeEmSaoPaulo, tabelaSantander } from '../src/regras';
import type { NomeTabela, Registro } from '../src/shared/tabelas';

const CONTA = '8f22defae2029a3bb225b81a99fa4642';
const BANCO = 'b6f66297-7f30-425e-a7f4-08ac16636b48';
let chamadas = 0;

async function consultar(sql: string, params: unknown[] = []): Promise<Record<string, unknown>[]> {
  for (let tentativa = 0; ; tentativa++) {
    chamadas++;
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${CONTA}/d1/database/${BANCO}/query`, {
      method: 'POST',
      headers: { Authorization: 'Bearer proxy-injected', 'Content-Type': 'application/json' },
      body: JSON.stringify({ sql, params }),
    });
    const corpo = (await r.json().catch(() => null)) as { success?: boolean; errors?: { code: number; message: string }[]; result?: { results: Record<string, unknown>[] }[] } | null;
    const limite = r.status === 429 || corpo?.errors?.some((e) => e.code === 971);
    if (limite || r.status >= 500) {
      if (tentativa >= 8) throw new Error(`API da Cloudflare indisponível (${r.status})`);
      await new Promise((ok) => setTimeout(ok, limite ? 30_000 : 3_000));
      continue;
    }
    if (!r.ok || !corpo?.success) throw new Error(corpo?.errors?.map((e) => e.message).join('; ') || `erro ${r.status}`);
    return corpo.result?.[0]?.results ?? [];
  }
}

/** O mínimo da interface do D1 que o código do servidor usa. Um "batch" roda comando a comando, em ordem. */
function d1(): D1Database {
  const preparar = (sql: string, params: unknown[] = []) => ({
    sql,
    params,
    bind: (...p: unknown[]) => preparar(sql, p),
    all: async () => ({ results: await consultar(sql, params), success: true, meta: {} }),
    first: async () => (await consultar(sql, params))[0] ?? null,
    run: async () => ({ results: await consultar(sql, params), success: true, meta: {} }),
  });
  return {
    prepare: (sql: string) => preparar(sql),
    batch: async (comandos: ReturnType<typeof preparar>[]) => {
      const saida = [];
      for (const c of comandos) saida.push({ results: await consultar(c.sql, c.params), success: true, meta: {} });
      return saida;
    },
  } as unknown as D1Database;
}

async function main() {
  const [arquivo, email, opcao] = process.argv.slice(2);
  if (!arquivo || !email) throw new Error('Uso: importar-v84.mjs <backup.json> <email-do-administrador> [--gravar]');
  const gravar = opcao === '--gravar';
  const acertarOrdem = opcao === '--acertar-ordem';
  const DB = d1();
  const usuarios = (await DB.prepare('SELECT id, nome, email, perfil, ativo FROM usuarios WHERE excluido_em IS NULL').all()).results as Registro[];
  const admin = usuarios.find((u) => String(u.email).toLowerCase() === email.toLowerCase());
  if (!admin || admin.perfil !== 'administrador' || !admin.ativo) throw new Error('O e-mail informado não é de um administrador ativo.');
  const ctx: Contexto = {
    env: { DB, SALA: { idFromName: () => 'oficina', get: () => ({ recarregar: async () => 0, avisar: async () => 0 }) } } as never,
    usuario: { id: admin.id, email: String(admin.email), nome: String(admin.nome), perfil: 'administrador' },
    esperar: (p) => void p.catch(() => {}),
  };
  const equipes = (await DB.prepare('SELECT id, nome FROM equipes WHERE excluido_em IS NULL').all()).results as { id: string; nome: string }[];
  const taxas = (await DB.prepare('SELECT forma, parcelas, carencia, taxa, referencia FROM taxas').all()).results;
  const tabela = tabelaSantander(taxas as never, 'referencia');
  const r = converterBackup(JSON.parse(readFileSync(arquivo, 'utf8')), { equipes, tabela, hoje: hojeEmSaoPaulo() });

  console.log('\n== Conferência antes de gravar');
  const c = r.conferencia;
  console.log(`orçamentos iguais ao v84: ${c.orcamentos.filter((o) => o.igual).length} de ${c.orcamentos.length}`);
  console.log(`aprovados: ${c.aprovados.quantidade} · v84 ${c.aprovados.valorV84} · novo ${c.aprovados.valorNovo}`);
  console.log(`estoque: ${c.estoque.materiais} materiais · ${c.estoque.entradas} entradas · ${c.estoque.saidas} saídas · soma v84 ${c.estoque.somaV84} · novo ${c.estoque.somaNova}`);
  console.log(`caixa: receitas ${c.caixa.receitasV84}/${c.caixa.receitasNovas} · despesas ${c.caixa.despesasV84}/${c.caixa.despesasNovas}`);
  for (const a of r.avisos) console.log('aviso:', a.replace(/: .*$/, ''));
  console.log('linhas:', Object.fromEntries(ORDEM_IMPORTACAO.map((t) => [t, r.tabelas[t].length])));
  if (c.orcamentos.some((o) => !o.igual)) throw new Error('Há orçamentos com cálculo diferente do v84: nada foi gravado.');
  if (acertarOrdem) {
    // Só o momento de ordenação (alterado_em) e, nos orçamentos, a data de criação do MarcenPro.
    // Registros editados no sistema novo (versão > 1) ficam como estão.
    const lit = (v: unknown) => (v === null || v === undefined ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`);
    for (const t of ORDEM_IMPORTACAO.filter((x) => x !== 'v84_originais' && x !== 'custos_mensais_equipe')) {
      const linhas = r.tabelas[t].filter((l) => typeof l.alterado_em === 'string');
      let acertados = 0;
      for (let i = 0; i < linhas.length; i += 100) {
        const parte = linhas.slice(i, i + 100);
        const casos = (campo: string) => `CASE id ${parte.map((l) => `WHEN ${lit(l.id)} THEN ${lit(l[campo])}`).join(' ')} ELSE ${campo} END`;
        const criado = t === 'orcamentos' ? `, criado_em = COALESCE(${casos('criado_em')}, criado_em)` : '';
        const res = await consultar(
          `UPDATE ${t} SET alterado_em = ${casos('alterado_em')}${criado} WHERE versao = 1 AND id IN (${parte.map((l) => lit(l.id)).join(', ')}) RETURNING id`,
        );
        acertados += res.length;
      }
      console.log(`${t}: ordem acertada em ${acertados} de ${linhas.length}`);
    }
    return;
  }
  if (!gravar) {
    console.log('\nSó conferência (use --gravar para gravar).');
    return;
  }

  console.log('\n== Gravando em produção');
  const inicio = Date.now();
  for (const t of ORDEM_IMPORTACAO) {
    const linhas = r.tabelas[t];
    const total = { inseridas: 0, ja_existiam: 0, atualizadas: 0, mantidas: 0 };
    for (let i = 0; i < linhas.length; i += 300) {
      const parte = await importarLinhas(ctx, t, { linhas: linhas.slice(i, i + 300) });
      for (const k of Object.keys(total) as (keyof typeof total)[]) total[k] += parte[k];
    }
    console.log(`${t}: novos ${total.inseridas} · atualizados ${total.atualizadas} · iguais ${total.ja_existiam} · editados no sistema novo ${total.mantidas}`);
  }
  // O que foi apagado no v84 desde a última importação vai para a lixeira (só o nunca editado aqui).
  const limpeza = await limparRemovidosNoV84(ctx, codigosDoBackup(r));
  console.log(`apagados no v84 → lixeira: ${JSON.stringify(limpeza.removidos)} · orçamentos com partes editadas aqui (conferir): ${limpeza.orcamentos_para_conferir.length}`);
  // Padrões da empresa: só se ninguém editou as Configurações no sistema novo.
  if (Object.keys(r.configuracoes).length) {
    const cfg = await atualizarEmLote(ctx, 'configuracoes', [{ id: 'empresa', ...r.configuracoes }], 'importação do v84');
    console.log(`configurações: ${cfg.atualizadas ? 'padrões do v84 aplicados' : cfg.mantidas ? 'mantidas (já editadas no sistema novo)' : 'já iguais'}`);
  }
  console.log(`tempo: ${Math.round((Date.now() - inicio) / 1000)} s · chamadas ao banco: ${chamadas}`);

  console.log('\n== Conferência depois de gravar (lido de volta do banco de produção)');
  const lerIds = async (t: NomeTabela) =>
    new Set(((await DB.prepare(`SELECT id FROM ${t} WHERE id LIKE 'v84-%' AND excluido_em IS NULL`).all()).results as { id: string }[]).map((x) => x.id));
  let tudoOk = true;
  for (const t of ORDEM_IMPORTACAO.filter((x) => x !== 'v84_originais' && x !== 'custos_mensais_equipe')) {
    const noBanco = await lerIds(t);
    const esperado = r.tabelas[t].filter((l) => !l.excluido_em);
    const faltam = esperado.filter((l) => !noBanco.has(l.id as string)).length;
    if (faltam) tudoOk = false;
    console.log(`${faltam ? '✗' : '✓'} ${t}: ${esperado.length - faltam} de ${esperado.length}`);
  }
  const originais = Number((await DB.prepare("SELECT COUNT(*) AS n FROM v84_originais WHERE id LIKE 'v84-%'").first())?.n);
  console.log(`${originais >= r.tabelas.v84_originais.length ? '✓' : '✗'} originais do v84: ${originais} de ${r.tabelas.v84_originais.length}`);
  // Orçamentos: recalculados a partir do que ficou gravado.
  const ler = async (t: NomeTabela, sql: string) => ((await DB.prepare(sql).all()).results as Record<string, unknown>[]).map((x) => deBanco(t, x));
  const orcs = await ler('orcamentos', "SELECT * FROM orcamentos WHERE id LIKE 'v84-%' AND excluido_em IS NULL");
  const ambs = await ler('orcamento_ambientes', "SELECT * FROM orcamento_ambientes WHERE id LIKE 'v84-%' AND excluido_em IS NULL");
  const itens = await ler('orcamento_itens', "SELECT * FROM orcamento_itens WHERE id LIKE 'v84-%' AND excluido_em IS NULL");
  const partes = await ler('orcamento_pagamentos', "SELECT * FROM orcamento_pagamentos WHERE id LIKE 'v84-%' AND excluido_em IS NULL");
  const nomeEquipe = new Map(equipes.map((e) => [e.id, e.nome]));
  let iguais = 0;
  for (const o of orcs) {
    const de = (l: Registro[]) => l.filter((x) => x.orcamento_id === o.id);
    const calc = calcularOrcamento({ orcamento: o, ambientes: de(ambs), itens: de(itens), partes: de(partes), equipe: nomeEquipe.get(String(o.equipe_id)) }, tabela, { allowMissingLabels: true });
    const venda = calc.resultado.error ? undefined : calc.resultado.sale;
    const esperado = c.orcamentos.find((x) => x.id === o.id);
    if (esperado && esperado.vendaV84 === venda && esperado.aprovadoV84 === approvedQuoteSale(calc.projeto, venda)) iguais++;
  }
  if (iguais !== orcs.length) tudoOk = false;
  console.log(`${iguais === orcs.length ? '✓' : '✗'} orçamentos recalculados com o valor do v84: ${iguais} de ${orcs.length}`);
  const saldo = Number(
    (await DB.prepare("SELECT COALESCE(SUM(CASE WHEN sentido = 'saida' THEN -quantidade ELSE quantidade END), 0) AS s FROM movimentacoes WHERE id LIKE 'v84-%' AND excluido_em IS NULL").first())?.s,
  );
  const saldoOk = Math.abs(saldo - c.estoque.somaV84) < 1e-6;
  if (!saldoOk) tudoOk = false;
  console.log(`${saldoOk ? '✓' : '✗'} soma dos saldos do estoque: ${saldo} (v84: ${c.estoque.somaV84})`);
  console.log(tudoOk ? '\nTUDO CONFERE.' : '\nATENÇÃO: há diferenças acima.');
}

main().catch((e) => {
  console.error('ERRO:', e instanceof Error ? e.message : e);
  process.exit(1);
});
