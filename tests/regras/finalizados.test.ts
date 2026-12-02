// Projetos finalizados (Relatórios de equipe): todos aparecem, com ou sem equipe e com ou sem data de conclusão.
import { describe, expect, it } from 'vitest';
import { listarFinalizados, resumoDosFinalizados, type ProjetoFinalizadoEntrada } from '../../src/regras/acompanhamento';

const projeto = (extra: Partial<ProjetoFinalizadoEntrada> = {}): ProjetoFinalizadoEntrada => ({ id: 'p1', nome: 'Cozinha', cliente: 'Ana', equipe: 'Equipe A', ...extra });
const um = (extra: Partial<ProjetoFinalizadoEntrada> = {}) => listarFinalizados([projeto(extra)])[0];

describe('cada finalizado', () => {
  it('traz equipe, início, conclusão e o mês da conclusão', () => {
    expect(um({ inicioReal: '2026-10-01', dataConclusao: '2026-11-12' })).toMatchObject({ equipe: 'Equipe A', inicio: '2026-10-01', conclusao: '2026-11-12', mes: '2026-11' });
  });

  it('sem equipe aparece como "Sem equipe"; sem data de conclusão, com mês vazio (e continua na lista)', () => {
    expect(um({ equipe: null })).toMatchObject({ equipe: 'Sem equipe', conclusao: null, mes: '' });
    expect(um({ equipe: '  ' }).equipe).toBe('Sem equipe');
  });

  it('o início vale o real, depois o previsto, depois o dia em que entrou na produção', () => {
    expect(um({ inicioReal: '2026-10-01', inicioPrevisto: '2026-10-05', entrouEm: '2026-09-01' }).inicio).toBe('2026-10-01');
    expect(um({ inicioPrevisto: '2026-10-05', entrouEm: '2026-09-01' }).inicio).toBe('2026-10-05');
    expect(um({ entrouEm: '2026-09-01' }).inicio).toBe('2026-09-01');
    expect(um({}).inicio).toBeNull();
  });

  it('duração = dias corridos do início até a conclusão (nula sem as duas datas ou se a conclusão vem antes)', () => {
    expect(um({ inicioReal: '2026-10-01', dataConclusao: '2026-10-21' }).duracaoDias).toBe(20);
    expect(um({ dataConclusao: '2026-10-21' }).duracaoDias).toBeNull();
    expect(um({ inicioReal: '2026-10-21', dataConclusao: '2026-10-01' }).duracaoDias).toBeNull();
  });

  it('no prazo ou atrasado (e por quantos dias) comparando a conclusão com o prazo; sem prazo ou sem data, não dá para dizer', () => {
    expect(um({ dataConclusao: '2026-10-20', prazo: '2026-10-25' })).toMatchObject({ noPrazo: true, atrasouDias: 0 });
    expect(um({ dataConclusao: '2026-10-25', prazo: '2026-10-25' })).toMatchObject({ noPrazo: true, atrasouDias: 0 });
    expect(um({ dataConclusao: '2026-10-28', prazo: '2026-10-25' })).toMatchObject({ noPrazo: false, atrasouDias: 3 });
    expect(um({ dataConclusao: '2026-10-28' })).toMatchObject({ noPrazo: null, atrasouDias: null });
    expect(um({ prazo: '2026-10-25' })).toMatchObject({ noPrazo: null, atrasouDias: null });
  });
});

describe('ordem e resumo', () => {
  const lista = () => listarFinalizados([
    projeto({ id: 'antigo', dataConclusao: '2026-08-10', nome: 'Antigo' }),
    projeto({ id: 'sem-data', dataConclusao: null, nome: 'Sem data' }),
    projeto({ id: 'recente', dataConclusao: '2026-11-20', nome: 'Recente', equipe: 'Equipe B' }),
    projeto({ id: 'meio', dataConclusao: '2026-10-05', nome: 'Meio', equipe: null }),
  ]);

  it('o mais recente primeiro; sem data de conclusão por último', () => {
    expect(lista().map((x) => x.id)).toEqual(['recente', 'meio', 'antigo', 'sem-data']);
  });

  it('o resumo por equipe conta finalizados, no prazo, atrasados e a duração média; "Sem equipe" por último', () => {
    const r = resumoDosFinalizados(listarFinalizados([
      projeto({ id: 'a', inicioReal: '2026-10-01', dataConclusao: '2026-10-11', prazo: '2026-10-15' }),
      projeto({ id: 'b', inicioReal: '2026-10-01', dataConclusao: '2026-10-21', prazo: '2026-10-15' }),
      projeto({ id: 'c', dataConclusao: '2026-10-21' }),
      projeto({ id: 'd', equipe: null, inicioReal: '2026-10-01', dataConclusao: '2026-10-31' }),
    ]));
    expect(r.map((x) => x.equipe)).toEqual(['Equipe A', 'Sem equipe']);
    expect(r[0]).toMatchObject({ quantos: 3, noPrazo: 1, atrasados: 1, semInformacao: 1, mediaDuracaoDias: 15 }); // (10 + 20) / 2
    expect(r[1]).toMatchObject({ quantos: 1, mediaDuracaoDias: 30 });
  });
});
