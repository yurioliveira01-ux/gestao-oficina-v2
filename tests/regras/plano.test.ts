// A Agenda, a Produção e os Relatórios de equipe precisam concordar sobre a equipe de cada projeto.
// Regra única: a equipe definida na Produção vale; sem ela, a do orçamento.
import { describe, expect, it } from 'vitest';
import { projetosComEquipeDaProducao } from '../../src/regras/acompanhamento';

const projeto = (id: string, team?: string) => ({ id, team, nome: `Projeto ${id}`, rooms: ['Cozinha'] }) as never as { id: string; team?: string; nome: string; rooms: string[] };

describe('equipe do projeto no plano da agenda', () => {
  const equipePorId = new Map([['e1', 'AF&F'], ['e2', 'W&D']]);

  it('a equipe da produção vale sobre a do orçamento (e entra no plano mesmo que o orçamento não tenha equipe)', () => {
    const r = projetosComEquipeDaProducao(
      [projeto('o1', 'W&D'), projeto('o2'), projeto('o3', 'AF&F')],
      [{ orcamentoId: 'o1', equipeId: 'e1' }, { orcamentoId: 'o2', equipeId: 'e2' }],
      equipePorId,
    );
    expect(r.map((p) => p.team)).toEqual(['AF&F', 'W&D', 'AF&F']);
  });

  it('sem equipe na produção (ou projeto fora da produção), fica a do orçamento', () => {
    const r = projetosComEquipeDaProducao([projeto('o1', 'W&D'), projeto('o2', 'AF&F')], [{ orcamentoId: 'o1', equipeId: null }], equipePorId);
    expect(r.map((p) => p.team)).toEqual(['W&D', 'AF&F']);
  });

  it('equipe desconhecida na produção não apaga a do orçamento', () => {
    expect(projetosComEquipeDaProducao([projeto('o1', 'W&D')], [{ orcamentoId: 'o1', equipeId: 'sumiu' }], equipePorId)[0].team).toBe('W&D');
  });

  it('não altera os objetos originais nem os outros campos', () => {
    const original = projeto('o1', 'W&D');
    const [novo] = projetosComEquipeDaProducao([original], [{ orcamentoId: 'o1', equipeId: 'e1' }], equipePorId);
    expect(original.team).toBe('W&D');
    expect(novo).toMatchObject({ id: 'o1', nome: 'Projeto o1', rooms: ['Cozinha'], team: 'AF&F' });
  });
});
