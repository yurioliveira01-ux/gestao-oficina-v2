// Todo projeto finalizado (etapa "Concluído") precisa ter equipe: sem equipe marcada, o sistema não deixa finalizar.
import { beforeEach, describe, expect, it } from 'vitest';
import { chamar, prepararEquipe, YURI, TAINA } from './ajuda';

beforeEach(prepararEquipe);

async function novaEquipe(nome = 'Equipe Teste') {
  const r = await chamar(YURI, 'POST', '/api/t/equipes', { dados: { nome } });
  expect(r.status, JSON.stringify(r.corpo)).toBe(201);
  return r.corpo.registro.id as string;
}
async function novoProjeto(extra: Record<string, unknown> = {}) {
  const r = await chamar(YURI, 'POST', '/api/t/producao', { dados: { nome_projeto: 'Cozinha Ana', etapa: 'Montagem', ...extra } });
  expect(r.status, JSON.stringify(r.corpo)).toBe(201);
  return r.corpo.registro as { id: string; versao: number };
}

describe('equipe obrigatória ao finalizar o projeto', () => {
  it('não deixa finalizar sem equipe, com mensagem clara, e o projeto continua na etapa anterior', async () => {
    const p = await novoProjeto();
    const r = await chamar(YURI, 'PATCH', `/api/t/producao/${p.id}`, { versao: p.versao, dados: { etapa: 'Concluído' } });
    expect(r.status).toBe(422);
    expect(r.corpo.mensagem).toMatch(/equipe/i);
    const atual = (await chamar(YURI, 'GET', `/api/t/producao/${p.id}`)).corpo.registro;
    expect(atual.etapa).toBe('Montagem');
  });

  it('finaliza quando a equipe vem junto ou já estava marcada', async () => {
    const equipe = await novaEquipe();
    const p = await novoProjeto();
    const r = await chamar(YURI, 'PATCH', `/api/t/producao/${p.id}`, { versao: p.versao, dados: { etapa: 'Concluído', equipe_id: equipe } });
    expect(r.status, JSON.stringify(r.corpo)).toBe(200);
    const q = await novoProjeto({ equipe_id: equipe });
    expect((await chamar(YURI, 'PATCH', `/api/t/producao/${q.id}`, { versao: q.versao, dados: { etapa: 'Concluído' } })).status).toBe(200);
  });

  it('não deixa criar já finalizado sem equipe, nem tirar a equipe de um projeto finalizado', async () => {
    const equipe = await novaEquipe();
    const semEquipe = await chamar(YURI, 'POST', '/api/t/producao', { dados: { nome_projeto: 'X', etapa: 'Concluído' } });
    expect(semEquipe.status).toBe(422);
    const p = await novoProjeto({ equipe_id: equipe, etapa: 'Concluído' });
    const tirar = await chamar(YURI, 'PATCH', `/api/t/producao/${p.id}`, { versao: p.versao, dados: { equipe_id: null } });
    expect(tirar.status).toBe(422);
  });

  it('projeto em andamento continua podendo ficar sem equipe', async () => {
    const p = await novoProjeto();
    expect((await chamar(YURI, 'PATCH', `/api/t/producao/${p.id}`, { versao: p.versao, dados: { etapa: 'Instalação' } })).status).toBe(200);
  });

  it('projeto já finalizado sem equipe (antigo) pode receber outras edições', async () => {
    const equipe = await novaEquipe();
    const p = await novoProjeto({ equipe_id: equipe, etapa: 'Concluído' });
    // simula o legado: sem equipe, direto no banco
    const { env } = await import('cloudflare:test');
    await env.DB.prepare('UPDATE producao SET equipe_id = NULL WHERE id = ?').bind(p.id).run();
    const atual = (await chamar(YURI, 'GET', `/api/t/producao/${p.id}`)).corpo.registro;
    expect((await chamar(YURI, 'PATCH', `/api/t/producao/${p.id}`, { versao: atual.versao, dados: { observacoes: 'ok' } })).status).toBe(200);
    void TAINA;
  });
});
