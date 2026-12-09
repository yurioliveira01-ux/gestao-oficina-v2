// Aprovar o orçamento (total ou parcial) leva o cliente para a etapa "Fechado" automaticamente.
import { beforeEach, describe, expect, it } from 'vitest';
import { chamar, prepararEquipe, TAINA, YURI } from './ajuda';

beforeEach(prepararEquipe);

async function criar(tabela: string, dados: Record<string, unknown>, email = TAINA) {
  const r = await chamar(email, 'POST', `/api/t/${tabela}`, { dados });
  expect(r.status, JSON.stringify(r.corpo)).toBe(201);
  return r.corpo.registro;
}
const novoOrcamento = (cliente_id: string | null, situacao = 'Enviado') =>
  criar('orcamentos', { cliente_id, nome_projeto: 'Cozinha Lúcia', modo_precificacao: 'Multiplicador', pagamento_formato: 'antigo', situacao });
const alterar = async (o: any, dados: Record<string, unknown>, email = TAINA) => {
  const r = await chamar(email, 'PATCH', `/api/t/orcamentos/${o.id}`, { versao: o.versao, dados });
  expect(r.status, JSON.stringify(r.corpo)).toBe(200);
  return r.corpo.registro;
};
const etapaDe = async (id: string) => (await chamar(YURI, 'GET', `/api/t/clientes/${id}`)).corpo.registro.etapa as string;
async function esperar(condicao: () => Promise<boolean>) {
  for (let i = 0; i < 50; i++) {
    if (await condicao()) return true;
    await new Promise((ok) => setTimeout(ok, 20));
  }
  return false;
}

describe('aprovar o orçamento fecha o cliente', () => {
  it.each(['Novo contato', 'Em atendimento', 'Proposta enviada', 'Perdido'])('cliente em "%s" vai para Fechado', async (etapa) => {
    const c = await criar('clientes', { nome: 'Ana', etapa });
    const o = await novoOrcamento(c.id);
    await alterar(o, { situacao: 'Aprovado' });
    expect(await esperar(async () => (await etapaDe(c.id)) === 'Fechado')).toBe(true);
  });

  it('aprovação parcial também fecha o cliente', async () => {
    const c = await criar('clientes', { nome: 'Bia', etapa: 'Proposta enviada' });
    const o = await novoOrcamento(c.id);
    await alterar(o, { situacao: 'Parcialmente aprovado' });
    expect(await esperar(async () => (await etapaDe(c.id)) === 'Fechado')).toBe(true);
  });

  it('a mudança fica no histórico do cliente e o orçamento sem cliente não dá erro', async () => {
    const c = await criar('clientes', { nome: 'Caio', etapa: 'Em atendimento' });
    await alterar(await novoOrcamento(c.id), { situacao: 'Aprovado' });
    expect(await esperar(async () => (await etapaDe(c.id)) === 'Fechado')).toBe(true);
    const h = (await chamar(YURI, 'GET', `/api/historico?tabela=clientes&id=${c.id}`)).corpo;
    expect(JSON.stringify(h)).toContain('Fechado');
    await alterar(await novoOrcamento(null), { situacao: 'Aprovado' }); // sem cliente: só não faz nada
  });

  it('editar outro campo de um orçamento já aprovado não mexe no cliente', async () => {
    const c = await criar('clientes', { nome: 'Dora', etapa: 'Em atendimento' });
    const aprovado = await alterar(await novoOrcamento(c.id), { situacao: 'Aprovado' });
    expect(await esperar(async () => (await etapaDe(c.id)) === 'Fechado')).toBe(true);
    const cli = (await chamar(YURI, 'GET', `/api/t/clientes/${c.id}`)).corpo.registro;
    await chamar(YURI, 'PATCH', `/api/t/clientes/${c.id}`, { versao: cli.versao, dados: { etapa: 'Em atendimento' } });
    await alterar(aprovado, { nome_projeto: 'Cozinha Lúcia 2' });
    await new Promise((ok) => setTimeout(ok, 300));
    expect(await etapaDe(c.id)).toBe('Em atendimento');
  });
});
