// Rotas da API (serve tanto o Worker da Cloudflare quanto o servidor da VPS).
// O app (arquivos estáticos) é servido direto pela Cloudflare; só /api/* chega aqui.

import { Hono, type Context } from 'hono';
import type { AppEnv, Env } from './env';
import { exigirAdministrador, exigirLogin, exigirPerfil } from './auth';
import { ajustarLista, carregarEntrada, conferirLista, desfazerAjuste, ligarItem, montarCompras } from './compras';
import { iaConfigurada, redigirMensagem, sugerirLigacoesComStatus } from './compras-ia';
import { calcularCompras, semValores } from '../regras/compras';
import { ErroApi } from './conversao';
import { alterar, apagar, criar, excluir, gravarJunto, listarComoTexto, nomeTabela, obter, restaurar, ultimaSeq, type Contexto } from './registros';
import { consultarHistorico, itensDaLixeira, mudancasDesde } from './consultas';
import { abrirCopia, exportarBase, guardarCopiaSemanal, listarCopias } from './backup';
import { sincronizarAccess } from './usuarios';
import { definirSenhaDeUsuario, entrar, sair, trocarMinhaSenha } from './login-proprio';
import { baixarAnexo, enviarAnexo } from './anexos';
import { enviarNotaFiscal } from './notas-fiscais';
import { baixarNota, enviarNota, importarMarcenPro, usoDosMateriais } from './estoque';
import { importarLinhas, limparRemovidosNoV84, originalDoV84 } from './importacao';
import { duplicarAmbiente, duplicarOrcamento } from './duplicar';
import './producao'; // ganchos: cliente do projeto da produção
import './financeiro'; // ganchos: valor líquido dos lançamentos e despesas automáticas
import './orcamentos'; // ganchos: número do orçamento, cliente que acompanha a produção
import type { RespostaCompras, RespostaEu } from '../shared/api';

const app = new Hono<AppEnv>();

app.onError((erro, c) => {
  if (erro instanceof ErroApi) return c.json({ erro: erro.codigo, mensagem: erro.message, ...erro.extra }, erro.status);
  console.error(erro);
  return c.json({ erro: 'interno', mensagem: 'Algo deu errado no servidor. Tente de novo.' }, 500);
});

app.notFound((c) => c.json({ erro: 'rota_inexistente', mensagem: 'Endereço não encontrado.' }, 404));

app.use('/api/*', async (c, next) => {
  await next();
  c.header('Cache-Control', 'no-store');
  c.header('X-Content-Type-Options', 'nosniff');
});

/**
 * Proteção contra pedido forjado por outro site (CSRF): quando o navegador informa a origem (Origin),
 * ela tem de ser este mesmo endereço; e quem grava manda JSON — formulários de outro site (texto,
 * form-urlencoded, multipart) são recusados. As rotas de envio de arquivo ficam só com a conferência da origem.
 */
const ROTA_DE_ARQUIVO = /^\/api\/(briefings\/[^/]+\/anexos\/[^/]+|producao\/[^/]+\/notas-fiscais|movimentacoes\/[^/]+\/nota)$/;
const TIPOS_DE_FORMULARIO = new Set(['application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain']);
export function conferirOrigem(req: Request) {
  const origem = req.headers.get('Origin');
  if (origem && origem !== new URL(req.url).origin) throw new ErroApi(403, 'origem_invalida', 'Pedido recusado: veio de outro endereço.');
}
app.use('/api/*', async (c, next) => {
  if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
    conferirOrigem(c.req.raw);
    const tipo = (c.req.header('Content-Type') ?? '').split(';')[0]!.trim().toLowerCase();
    if (!ROTA_DE_ARQUIVO.test(c.req.path) && (TIPOS_DE_FORMULARIO.has(tipo) || (tipo && tipo !== 'application/json')))
      throw new ErroApi(415, 'tipo_invalido', 'Envie os dados em JSON.');
  }
  await next();
});

// Login próprio (só faz sentido no modo "vps"; nos outros modos o Access cuida da entrada).
app.post('/api/login', (c) => {
  if (c.env.MODO !== 'vps') throw new ErroApi(404, 'rota_inexistente', 'Endereço não encontrado.');
  return entrar(c);
});
app.post('/api/sair', (c) => (c.env.MODO === 'vps' ? sair(c) : c.json({ ok: true })));

app.use('/api/*', exigirLogin);

app.post('/api/minha-senha', (c) => {
  if (c.env.MODO !== 'vps') throw new ErroApi(404, 'rota_inexistente', 'Endereço não encontrado.');
  return trocarMinhaSenha(c);
});
app.post('/api/usuarios/:id/senha', exigirAdministrador, (c) => {
  if (c.env.MODO !== 'vps') throw new ErroApi(404, 'rota_inexistente', 'Endereço não encontrado.');
  return definirSenhaDeUsuario(c, c.req.param('id') ?? '');
});

const contexto = (c: Context<AppEnv>): Contexto => ({
  env: c.env,
  usuario: c.get('usuario'),
  esperar: (p) => c.executionCtx.waitUntil(p),
});

async function corpo(c: Context<AppEnv>): Promise<Record<string, unknown>> {
  try {
    const dados = await c.req.json();
    return dados && typeof dados === 'object' ? dados : {};
  } catch {
    throw new ErroApi(400, 'json_invalido', 'Conteúdo da requisição inválido.');
  }
}

// ---------------------------------------------------------------- sessão

app.get('/api/eu', async (c) => {
  const proprio = c.env.MODO === 'vps';
  const trocar = proprio
    ? (await c.env.DB.prepare('SELECT trocar_senha FROM credenciais WHERE usuario_id = ?').bind(c.get('usuario').id).first<{ trocar_senha: number }>())?.trocar_senha === 1
    : false;
  return c.json({
    usuario: c.get('usuario'),
    modo: c.env.MODO,
    sincroniaAccess: Boolean(c.env.CF_API_TOKEN && c.env.CF_CONTA_ID && c.env.ACCESS_GRUPO_ID),
    loginProprio: proprio,
    trocarSenha: trocar,
  } satisfies RespostaEu);
});

// ---------------------------------------------------------------- tempo real

app.get('/api/tempo-real', async (c) => {
  if (c.req.header('Upgrade') !== 'websocket') throw new ErroApi(400, 'esperava_websocket', 'Use uma conexão WebSocket.');
  // O navegador sempre manda a origem no WebSocket: de outro site, recusa (o cookie do Access iria junto).
  conferirOrigem(c.req.raw);
  const usuario = c.get('usuario');
  const cabecalhos = new Headers(c.req.raw.headers);
  cabecalhos.set('X-Usuario-Id', usuario.id);
  cabecalhos.set('X-Perfil', usuario.perfil);
  cabecalhos.set('X-Seq', String(await ultimaSeq(c.env.DB)));
  const sala = c.env.SALA.get(c.env.SALA.idFromName('oficina'));
  return sala.fetch(new Request(c.req.url, { headers: cabecalhos }));
});

app.get('/api/mudancas', async (c) => c.json(await mudancasDesde(contexto(c), Number(c.req.query('desde') ?? 0))));

// ---------------------------------------------------------------- lixeira, histórico e backup

app.get('/api/lixeira', async (c) => c.json({ itens: await itensDaLixeira(contexto(c)) }));

app.get('/api/compras', exigirPerfil('administrador', 'almoxarifado'), async (c) => {
  const ctx = contexto(c);
  const lista = await montarCompras(ctx);
  const resposta: RespostaCompras = {
    ...(ctx.usuario.perfil === 'almoxarifado' ? semValores(lista) : lista),
    geradoEm: new Date().toISOString(),
    iaDisponivel: iaConfigurada(c.env),
  };
  return c.json(resposta);
});

app.post('/api/compras/ligar', exigirPerfil('administrador', 'almoxarifado'), async (c) => {
  const dados = await corpo(c);
  if (typeof dados.itemId !== 'string' || typeof dados.materialId !== 'string') throw new ErroApi(400, 'pedido_invalido', 'Informe o item e o material.');
  await ligarItem(contexto(c), dados.itemId, dados.materialId);
  return c.json({ ok: true });
});

app.post('/api/compras/ajustar/desfazer', exigirPerfil('administrador', 'almoxarifado'), async (c) => {
  const dados = await corpo(c);
  if (typeof dados.ajusteId !== 'string') throw new ErroApi(400, 'pedido_invalido', 'Informe o ajuste.');
  await desfazerAjuste(contexto(c), dados.ajusteId);
  return c.json({ ok: true });
});

app.post('/api/compras/ajustar', exigirPerfil('administrador', 'almoxarifado'), async (c) => {
  await ajustarLista(contexto(c), await corpo(c));
  return c.json({ ok: true });
});

app.post('/api/compras/conferir', exigirPerfil('administrador', 'almoxarifado'), async (c) => {
  const dados = await corpo(c);
  if (typeof dados.producaoId !== 'string') throw new ErroApi(400, 'pedido_invalido', 'Informe o projeto.');
  await conferirLista(contexto(c), dados.producaoId);
  return c.json({ ok: true });
});

// Só sugere: não grava nada. Quem confirma a ligação é uma pessoa (/api/compras/ligar).
app.post('/api/compras/sugestoes', exigirPerfil('administrador', 'almoxarifado'), async (c) => {
  const dados = await corpo(c);
  const entrada = await carregarEntrada(contexto(c));
  const todos = calcularCompras(entrada).revisar;
  // Com producaoId, só os itens daquele projeto; sem ele, os de todos os projetos.
  const producaoId = typeof dados.producaoId === 'string' ? dados.producaoId : null;
  const revisar = producaoId ? todos.filter((r) => r.producaoId === producaoId) : todos;
  if (producaoId && revisar.length === 0) throw new ErroApi(404, 'sem_itens', 'Este projeto não tem itens para revisar agora.');
  const comuns = entrada.materiais.filter((m) => !m.catalogo);
  return c.json(await sugerirLigacoesComStatus(c.env, revisar, comuns));
});

// As linhas vêm do servidor, nunca do pedido.
app.post('/api/compras/mensagem', exigirPerfil('administrador', 'almoxarifado'), async (c) => {
  const dados = await corpo(c);
  if (dados.fornecedor !== null && typeof dados.fornecedor !== 'string') throw new ErroApi(400, 'pedido_invalido', 'Informe o fornecedor (ou null para "sem fornecedor").');
  const lista = await montarCompras(contexto(c));
  if (typeof dados.producaoId === 'string') {
    // Mensagem de um projeto: só o que falta comprar dele, deste fornecedor (sem o nome do projeto no texto).
    const linhas = lista.projetos
      .find((p) => p.producaoId === dados.producaoId)
      ?.linhas.filter((l) => l.comprar > 0 && (l.fornecedor !== null || (l.grupo !== 'mdf' && l.grupo !== 'fita_de_borda')) && l.fornecedor === dados.fornecedor)
      .map((l) => ({ materialId: l.materialId, nome: l.nome, unidade: l.unidade, necessario: l.precisa, saldo: l.saldo, comprar: l.comprar, reposicao: 0, projetos: [], custoEstimado: null }));
    if (!linhas?.length) throw new ErroApi(404, 'sem_itens', 'Não há nada para comprar deste fornecedor neste projeto agora.');
    return c.json(await redigirMensagem(c.env, dados.fornecedor, linhas));
  }
  if (dados.reposicao === true) {
    // Mensagem de reposição: só o que falta para o estoque mínimo, deste fornecedor.
    const linhas = lista.reposicao
      .filter((l) => l.fornecedor === dados.fornecedor)
      .map((l) => ({ materialId: l.materialId, nome: l.nome, unidade: l.unidade, necessario: 0, saldo: l.saldo, comprar: 0, reposicao: l.reposicao, projetos: [], custoEstimado: null }));
    if (!linhas.length) throw new ErroApi(404, 'sem_itens', 'Não há reposição de estoque deste fornecedor agora.');
    return c.json(await redigirMensagem(c.env, dados.fornecedor, linhas));
  }
  const grupo = lista.grupos.find((g) => g.fornecedor === dados.fornecedor && !g.categoria);
  if (!grupo) throw new ErroApi(404, 'sem_itens', 'Não há nada para comprar deste fornecedor agora.');
  return c.json(await redigirMensagem(c.env, grupo.fornecedor, grupo.linhas));
});

app.post('/api/estoque/uso', exigirPerfil('administrador', 'almoxarifado'), async (c) => c.json(await usoDosMateriais(contexto(c), await corpo(c))));

app.get('/api/historico', exigirAdministrador, async (c) => {
  const q = c.req.query();
  return c.json(
    await consultarHistorico(contexto(c), {
      tabela: q.tabela || undefined,
      registro: q.registro || undefined,
      usuario: q.usuario || undefined,
      antesDe: q.antes ? Number(q.antes) : undefined,
      limite: q.limite ? Number(q.limite) : undefined,
    }),
  );
});

app.get('/api/backup', exigirAdministrador, async (c) => {
  const copia = await exportarBase(c.env);
  return new Response(copia.texto, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="oficina-${copia.gerado_em.slice(0, 10)}.json"`,
      'Cache-Control': 'no-store',
    },
  });
});

app.get('/api/backups', exigirAdministrador, async (c) => c.json({ copias: await listarCopias(c.env) }));

app.get('/api/backups/:nome', exigirAdministrador, async (c) => {
  const nome = c.req.param('nome') ?? '';
  const objeto = await abrirCopia(c.env, nome);
  if (!objeto) throw new ErroApi(404, 'nao_encontrado', 'Cópia não encontrada.');
  return new Response(objeto.body, {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${nome}"`,
    },
  });
});

app.post('/api/usuarios/sincronizar-access', exigirAdministrador, async (c) => c.json(await sincronizarAccess(c.env)));

// ---------------------------------------------------------------- anexos (arquivos no R2)

app.post('/api/briefings/:id/anexos/:categoria', async (c) =>
  c.json(await enviarAnexo(contexto(c), c.req.raw, c.req.param('id') ?? '', c.req.param('categoria') ?? ''), 201),
);
app.post('/api/producao/:id/notas-fiscais', async (c) => c.json(await enviarNotaFiscal(contexto(c), c.req.raw, c.req.param('id') ?? ''), 201));
app.get('/api/notas-fiscais/:id/arquivo', async (c) => baixarAnexo(contexto(c), c.req.param('id') ?? '', c.req.query('abrir') === '1', 'notas_fiscais'));
app.get('/api/anexos/:id/arquivo', async (c) => baixarAnexo(contexto(c), c.req.param('id') ?? '', c.req.query('abrir') === '1'));

// ---------------------------------------------------------------- estoque

app.post('/api/movimentacoes/:id/nota', async (c) => c.json(await enviarNota(contexto(c), c.req.raw, c.req.param('id') ?? '')));
app.get('/api/movimentacoes/:id/nota', async (c) => baixarNota(contexto(c), c.req.param('id') ?? ''));
app.post('/api/estoque/importar-marcenpro', exigirAdministrador, async (c) => c.json(await importarMarcenPro(contexto(c), await corpo(c))));

// ---------------------------------------------------------------- várias gravações numa transação

app.post('/api/lote', async (c) => c.json(await gravarJunto(contexto(c), await corpo(c))));

// ---------------------------------------------------------------- orçamentos: duplicar

app.post('/api/orcamentos/:id/duplicar', async (c) => c.json(await duplicarOrcamento(contexto(c), c.req.param('id') ?? '', await corpo(c)), 201));
app.post('/api/orcamento_ambientes/:id/duplicar', async (c) => c.json(await duplicarAmbiente(contexto(c), c.req.param('id') ?? '', await corpo(c)), 201));

// ---------------------------------------------------------------- importação do v84

app.post('/api/importacao/limpar', exigirAdministrador, async (c) => c.json(await limparRemovidosNoV84(contexto(c), await corpo(c))));
app.post('/api/importacao/:tabela', exigirAdministrador, async (c) => c.json(await importarLinhas(contexto(c), c.req.param('tabela') ?? '', await corpo(c))));
app.get('/api/v84/original/:registro', exigirAdministrador, async (c) => c.json({ registro: await originalDoV84(contexto(c), c.req.param('registro') ?? '') }));

// ---------------------------------------------------------------- registros (todas as tabelas)

app.get('/api/t/:tabela', async (c) =>
  c.body(await listarComoTexto(contexto(c), nomeTabela(c.req.param('tabela')), { lixeira: c.req.query('lixeira') === '1' }), 200, {
    'Content-Type': 'application/json; charset=utf-8',
  }),
);
app.get('/api/t/:tabela/:id', async (c) => c.json({ registro: await obter(contexto(c), nomeTabela(c.req.param('tabela')), c.req.param('id')) }));
app.post('/api/t/:tabela', async (c) => c.json(await criar(contexto(c), nomeTabela(c.req.param('tabela')), await corpo(c)), 201));
app.patch('/api/t/:tabela/:id', async (c) =>
  c.json(await alterar(contexto(c), nomeTabela(c.req.param('tabela')), c.req.param('id'), await corpo(c))),
);
app.post('/api/t/:tabela/:id/excluir', async (c) =>
  c.json(await excluir(contexto(c), nomeTabela(c.req.param('tabela')), c.req.param('id'), await corpo(c))),
);
app.post('/api/t/:tabela/:id/restaurar', async (c) =>
  c.json(await restaurar(contexto(c), nomeTabela(c.req.param('tabela')), c.req.param('id'), await corpo(c))),
);
app.post('/api/t/:tabela/:id/apagar', async (c) =>
  c.json(await apagar(contexto(c), nomeTabela(c.req.param('tabela')), c.req.param('id'), await corpo(c))),
);

export { app };
