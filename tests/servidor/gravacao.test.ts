import { beforeEach, describe, expect, it } from 'vitest';
import { env } from 'cloudflare:test';
import { chamar, prepararEquipe, YURI, EMILLY, TAINA } from './ajuda';

beforeEach(prepararEquipe);

const historicoDe = async (registro: string) =>
  (await env.DB.prepare('SELECT * FROM historico WHERE registro_id = ? ORDER BY id').bind(registro).all<any>()).results;

describe('gravação com versão e histórico', () => {
  it('criar grava o registro (versão 1) e o histórico juntos', async () => {
    const r = await chamar(TAINA, 'POST', '/api/t/clientes', { dados: { nome: 'Carlos Souza', etapa: 'Novo contato', cidade: 'Bragança Paulista' } });
    expect(r.status).toBe(201);
    expect(r.corpo.registro).toMatchObject({ nome: 'Carlos Souza', versao: 1, excluido_em: null });
    expect(r.corpo.seq).toBeGreaterThan(0);
    const h = await historicoDe(r.corpo.registro.id);
    expect(h).toHaveLength(1);
    expect(h[0]).toMatchObject({ acao: 'criar', versao: 1, usuario_nome: 'Tainá', antes: null, id: r.corpo.seq });
    expect(JSON.parse(h[0].depois)).toMatchObject({ nome: 'Carlos Souza', cidade: 'Bragança Paulista' });
  });

  it('alterar sobe a versão e registra quem, quando e o que mudou (antes e depois)', async () => {
    const c = (await chamar(TAINA, 'POST', '/api/t/clientes', { dados: { nome: 'Carlos', etapa: 'Novo contato' } })).corpo.registro;
    const r = await chamar(EMILLY, 'PATCH', `/api/t/clientes/${c.id}`, { versao: 1, dados: { etapa: 'Em atendimento', telefone: '11 99999-0000' } });
    expect(r.status).toBe(200);
    expect(r.corpo.registro).toMatchObject({ versao: 2, etapa: 'Em atendimento' });
    const h = (await historicoDe(c.id)).at(-1);
    expect(h).toMatchObject({ acao: 'alterar', versao: 2, usuario_nome: 'Emilly' });
    expect(JSON.parse(h.campos).sort()).toEqual(['etapa', 'telefone']);
    expect(JSON.parse(h.antes).etapa).toBe('Novo contato');
    expect(JSON.parse(h.depois).etapa).toBe('Em atendimento');
  });

  it('enviar os mesmos valores não cria versão nova', async () => {
    const c = (await chamar(TAINA, 'POST', '/api/t/clientes', { dados: { nome: 'Carlos', etapa: 'Novo contato' } })).corpo.registro;
    const r = await chamar(TAINA, 'PATCH', `/api/t/clientes/${c.id}`, { versao: 1, dados: { nome: 'Carlos' } });
    expect(r.corpo.registro.versao).toBe(1);
    expect(await historicoDe(c.id)).toHaveLength(1);
  });

  it('valida os campos: obrigatório, opção, data, número e campo desconhecido', async () => {
    const casos: [Record<string, unknown>, string][] = [
      [{ etapa: 'Novo contato' }, 'campo_invalido'],
      [{ nome: 'X', etapa: 'Inventada' }, 'campo_invalido'],
      [{ nome: 'X', etapa: 'Novo contato', nascimento: '2026-02-30' }, 'campo_invalido'],
      [{ nome: 'X', etapa: 'Novo contato', inventado: 1 }, 'campo_desconhecido'],
    ];
    for (const [dados, erro] of casos) {
      const r = await chamar(TAINA, 'POST', '/api/t/clientes', { dados });
      expect(r.status, JSON.stringify(dados)).toBe(erro === 'campo_desconhecido' ? 422 : 422);
      expect(r.corpo.erro).toBe(erro);
    }
    const pct = await chamar(YURI, 'PATCH', '/api/t/configuracoes/empresa', { versao: 1, dados: { imposto_padrao: 120 } });
    expect(pct.status).toBe(422);
  });
});

describe('conflito: mesmo registro, ao mesmo tempo', () => {
  it('recusa a segunda gravação e devolve campo a campo o que mudou, quem e quando', async () => {
    const c = (await chamar(TAINA, 'POST', '/api/t/clientes', { dados: { nome: 'Carlos', etapa: 'Novo contato' } })).corpo.registro;
    // Emilly e Tainá abriram a versão 1. Emilly salva primeiro.
    expect((await chamar(EMILLY, 'PATCH', `/api/t/clientes/${c.id}`, { versao: 1, dados: { telefone: '11 1111-1111' } })).status).toBe(200);
    const r = await chamar(TAINA, 'PATCH', `/api/t/clientes/${c.id}`, { versao: 1, dados: { telefone: '11 2222-2222' } });
    expect(r.status).toBe(409);
    expect(r.corpo.erro).toBe('conflito');
    expect(r.corpo.atual).toMatchObject({ versao: 2, telefone: '11 1111-1111' });
    expect(r.corpo.alterados).toEqual([{ campo: 'telefone', valor: '11 1111-1111', por: 'Emilly', em: expect.any(String) }]);
    // Nada da segunda gravação foi gravado.
    expect(await historicoDe(c.id)).toHaveLength(2);
    // Ela escolhe a própria versão e grava sobre a versão atual.
    const ok = await chamar(TAINA, 'PATCH', `/api/t/clientes/${c.id}`, { versao: 2, dados: { telefone: '11 2222-2222' } });
    expect(ok.corpo.registro).toMatchObject({ versao: 3, telefone: '11 2222-2222' });
  });

  it('duas gravações simultâneas na mesma versão: exatamente uma passa', async () => {
    const c = (await chamar(TAINA, 'POST', '/api/t/clientes', { dados: { nome: 'Carlos', etapa: 'Novo contato' } })).corpo.registro;
    const respostas = await Promise.all(
      Array.from({ length: 6 }, (_, i) => chamar(i % 2 ? TAINA : EMILLY, 'PATCH', `/api/t/clientes/${c.id}`, { versao: 1, dados: { observacoes: `versão ${i}` } })),
    );
    expect(respostas.map((r) => r.status).sort()).toEqual([200, 409, 409, 409, 409, 409]);
    const final = (await chamar(YURI, 'GET', `/api/t/clientes/${c.id}`)).corpo.registro;
    expect(final.versao).toBe(2);
    expect(await historicoDe(c.id)).toHaveLength(2);
  });

  it('itens de lista são linhas separadas: dois acréscimos ao mesmo tempo ficam os dois', async () => {
    const b = (await chamar(TAINA, 'POST', '/api/t/briefings', { dados: { nome_projeto: 'Cozinha' } })).corpo.registro;
    const nota = (texto: string, email: string) =>
      chamar(email, 'POST', '/api/t/briefing_notas', { dados: { briefing_id: b.id, ambiente: 'Cozinha', texto, postado_em: new Date().toISOString() } });
    const [a, c] = await Promise.all([nota('Ilha central', TAINA), nota('Torre quente', EMILLY)]);
    expect([a.status, c.status]).toEqual([201, 201]);
    expect((await chamar(YURI, 'GET', '/api/t/briefing_notas')).corpo.registros).toHaveLength(2);
  });
});

describe('lixeira', () => {
  it('excluir manda para a lixeira; restaurar traz de volta', async () => {
    const c = (await chamar(TAINA, 'POST', '/api/t/clientes', { dados: { nome: 'Carlos', etapa: 'Novo contato' } })).corpo.registro;
    const ex = await chamar(TAINA, 'POST', `/api/t/clientes/${c.id}/excluir`, { versao: 1 });
    expect(ex.status).toBe(200);
    expect((await chamar(TAINA, 'GET', '/api/t/clientes')).corpo.registros).toHaveLength(0);
    const lixeira = (await chamar(TAINA, 'GET', '/api/lixeira')).corpo.itens;
    expect(lixeira).toHaveLength(1);
    expect(lixeira[0]).toMatchObject({ tabela: 'clientes', titulo: 'Carlos', excluido_por: 'Tainá' });
    const volta = await chamar(TAINA, 'POST', `/api/t/clientes/${c.id}/restaurar`, { versao: 2 });
    expect(volta.corpo.registro).toMatchObject({ versao: 3, excluido_em: null });
    expect((await chamar(TAINA, 'GET', '/api/t/clientes')).corpo.registros).toHaveLength(1);
  });

  it('apagar de vez: só administradores e só o que já está na lixeira', async () => {
    const c = (await chamar(TAINA, 'POST', '/api/t/clientes', { dados: { nome: 'Carlos', etapa: 'Novo contato' } })).corpo.registro;
    expect((await chamar(YURI, 'POST', `/api/t/clientes/${c.id}/apagar`, { versao: 1 })).corpo.erro).toBe('fora_da_lixeira');
    await chamar(TAINA, 'POST', `/api/t/clientes/${c.id}/excluir`, { versao: 1 });
    expect((await chamar(TAINA, 'POST', `/api/t/clientes/${c.id}/apagar`, { versao: 2 })).status).toBe(403);
    const r = await chamar(YURI, 'POST', `/api/t/clientes/${c.id}/apagar`, { versao: 2 });
    expect(r.status).toBe(200);
    expect((await chamar(YURI, 'GET', `/api/t/clientes/${c.id}`)).status).toBe(404);
    const h = await historicoDe(c.id);
    expect(h.map((x: any) => x.acao)).toEqual(['criar', 'excluir', 'apagar']);
    // LGPD (decisão de 30/11/2026): apagar de vez também apaga os dados do histórico.
    expect(h.every((x: any) => x.antes === null && x.depois === null)).toBe(true);
  });

  it('não apaga de vez um registro que tem outros ligados a ele', async () => {
    const i = await chamar(YURI, 'POST', '/api/t/integrantes', { dados: { equipe_id: 'equipe-wd', nome: 'Wagner', ativo: true } });
    expect(i.status).toBe(201);
    await chamar(YURI, 'POST', '/api/t/equipes/equipe-wd/excluir', { versao: 1 });
    const r = await chamar(YURI, 'POST', '/api/t/equipes/equipe-wd/apagar', { versao: 2 });
    expect(r.status).toBe(409);
    expect(r.corpo.erro).toBe('ligacao');
  });
});

describe('regras de cada tabela', () => {
  it('feriados nacionais são travados; os cadastrados podem ser alterados', async () => {
    const r = await chamar(YURI, 'PATCH', '/api/t/feriados/feriado-12-25', { versao: 1, dados: { nome: 'Outro' } });
    expect(r.status).toBe(403);
    expect((await chamar(YURI, 'POST', '/api/t/feriados/feriado-12-25/excluir', { versao: 1 })).status).toBe(403);
    const municipal = await chamar(YURI, 'POST', '/api/t/feriados', { dados: { data: '2026-11-11', nome: 'Feriado municipal', repete_todo_ano: true } });
    expect(municipal.status).toBe(201);
    expect(municipal.corpo.registro.sistema).toBe(false);
    expect((await chamar(YURI, 'POST', '/api/t/feriados', { dados: { data: '2026-11-11', nome: 'X', sistema: true } })).status).toBe(403);
  });

  it('taxas: editáveis, mas sem criar nem excluir; a referência do v84 fica guardada', async () => {
    const r = await chamar(YURI, 'PATCH', '/api/t/taxas/taxa-credito-3', { versao: 1, dados: { taxa: 5.1 } });
    expect(r.corpo.registro).toMatchObject({ taxa: 5.1, referencia: 4.87 });
    expect((await chamar(YURI, 'PATCH', '/api/t/taxas/taxa-credito-3', { versao: 2, dados: { referencia: 1 } })).status).toBe(403);
    expect((await chamar(YURI, 'POST', '/api/t/taxas', { dados: { forma: 'credito', parcelas: 22, carencia: 0, taxa: 1 } })).status).toBe(403);
    expect((await chamar(YURI, 'POST', '/api/t/taxas/taxa-credito-3/excluir', { versao: 2 })).status).toBe(403);
    expect((await chamar(YURI, 'POST', '/api/t/configuracoes/empresa/excluir', { versao: 1 })).status).toBe(403);
  });

  it('usuários: e-mail em minúsculas, sem repetir, e nunca sem um administrador ativo', async () => {
    const novo = await chamar(YURI, 'POST', '/api/t/usuarios', { dados: { email: '  Marcelo@Oficina.TEST ', nome: 'Marcelo', perfil: 'administrador', ativo: true } });
    expect(novo.corpo.registro.email).toBe('marcelo@oficina.test');
    const repetido = await chamar(YURI, 'POST', '/api/t/usuarios', { dados: { email: 'marcelo@oficina.test', nome: 'M', perfil: 'vendas' } });
    expect(repetido.status).toBe(409);
    expect((await chamar(YURI, 'POST', '/api/t/usuarios', { dados: { email: 'sem-arroba', nome: 'X', perfil: 'vendas' } })).status).toBe(422);

    const usuarios = (await chamar(YURI, 'GET', '/api/t/usuarios')).corpo.registros;
    const admins = usuarios.filter((u: any) => u.perfil === 'administrador');
    // Desativa todos os administradores menos o último: o último é recusado.
    const [ultimo, ...outros] = admins;
    for (const u of outros) expect((await chamar(ultimo.email, 'PATCH', `/api/t/usuarios/${u.id}`, { versao: u.versao, dados: { ativo: false } })).status).toBe(200);
    const r = await chamar(ultimo.email, 'PATCH', `/api/t/usuarios/${ultimo.id}`, { versao: ultimo.versao, dados: { perfil: 'vendas' } });
    expect(r.status).toBe(409);
    expect(r.corpo.erro).toBe('ultimo_administrador');
  });
});

describe('histórico e backup', () => {
  it('administrador filtra o histórico por registro e por pessoa', async () => {
    const c = (await chamar(TAINA, 'POST', '/api/t/clientes', { dados: { nome: 'Carlos', etapa: 'Novo contato' } })).corpo.registro;
    await chamar(EMILLY, 'PATCH', `/api/t/clientes/${c.id}`, { versao: 1, dados: { nome: 'Carlos S.' } });
    const porRegistro = (await chamar(YURI, 'GET', `/api/historico?tabela=clientes&registro=${c.id}`)).corpo.entradas;
    expect(porRegistro.map((e: any) => [e.acao, e.usuario_nome, e.titulo])).toEqual([
      ['alterar', 'Emilly', 'Carlos S.'],
      ['criar', 'Tainá', 'Carlos'],
    ]);
    const taina = (await chamar(YURI, 'GET', '/api/t/usuarios')).corpo.registros.find((u: any) => u.email === TAINA);
    const porPessoa = (await chamar(YURI, 'GET', `/api/historico?usuario=${taina.id}`)).corpo.entradas;
    expect(porPessoa.length).toBeGreaterThan(0);
    expect(porPessoa.every((e: any) => e.usuario_nome === 'Tainá')).toBe(true);
  });

  it('exporta a base completa e guarda a cópia semanal no armazenamento', async () => {
    await chamar(TAINA, 'POST', '/api/t/clientes', { dados: { nome: 'Carlos', etapa: 'Novo contato' } });
    const copia = await chamar(YURI, 'GET', '/api/backup');
    expect(copia.status).toBe(200);
    expect(copia.corpo.tabelas.clientes).toHaveLength(1);
    expect(copia.corpo.tabelas.taxas).toHaveLength(94);
    const { guardarCopiaSemanal } = await import('../../src/worker/backup');
    const nome = await guardarCopiaSemanal(env);
    const lista = (await chamar(YURI, 'GET', '/api/backups')).corpo.copias;
    expect(lista.map((c: any) => 'backups/' + c.nome)).toEqual([nome]);
  });
});
