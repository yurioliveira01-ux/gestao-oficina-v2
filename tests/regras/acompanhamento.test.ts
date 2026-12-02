// Acompanhamento dos projetos em andamento: quando começaram, quanto tempo falta e se estão no prazo.
import { describe, expect, it } from 'vitest';
import { acompanharProjetos, resumoPorEquipe, type ProjetoParaAcompanhar } from '../../src/regras/acompanhamento';
import type { Calendario } from '../../src/regras/nucleo/prazos';

const HOJE = '2026-12-02'; // quarta-feira
const sem: Calendario = { feriado: () => false };
const projeto = (extra: Partial<ProjetoParaAcompanhar> = {}): ProjetoParaAcompanhar => ({ id: 'p1', nome: 'Cozinha', cliente: 'Ana', equipe: 'Equipe A', etapa: 'Fabricação', ...extra });
const um = (extra: Partial<ProjetoParaAcompanhar> = {}, cal: Calendario = sem) => acompanharProjetos([projeto(extra)], HOJE, cal)[0];

describe('quais projetos entram', () => {
  it('só os que estão em andamento (concluídos ficam de fora)', () => {
    const l = acompanharProjetos([projeto({ id: 'a' }), projeto({ id: 'b', etapa: 'Concluído' }), projeto({ id: 'c', etapa: 'Medição técnica' })], HOJE, sem);
    expect(l.map((x) => x.id).sort()).toEqual(['a', 'c']);
  });
});

describe('quando começaram', () => {
  it('vale o início real; sem ele, o previsto; sem os dois, o dia em que entrou na produção', () => {
    expect(um({ inicioReal: '2026-11-20', inicioPrevisto: '2026-11-25', entrouEm: '2026-11-10' })).toMatchObject({ inicio: '2026-11-20', inicioOrigem: 'real' });
    expect(um({ inicioPrevisto: '2026-11-25', entrouEm: '2026-11-10' })).toMatchObject({ inicio: '2026-11-25', inicioOrigem: 'previsto' });
    expect(um({ entrouEm: '2026-11-10' })).toMatchObject({ inicio: '2026-11-10', inicioOrigem: 'entrada' });
    expect(um({})).toMatchObject({ inicio: null, inicioOrigem: null, diasEmAndamento: null });
  });

  it('conta os dias corridos desde o início, até hoje', () => {
    expect(um({ inicioReal: '2026-11-20' }).diasEmAndamento).toBe(12);
    expect(um({ inicioReal: HOJE }).diasEmAndamento).toBe(0);
  });

  it('início no futuro: ainda não começou, sem dias em andamento', () => {
    expect(um({ inicioPrevisto: '2026-12-10' })).toMatchObject({ diasEmAndamento: null, iniciaEmBreve: true });
    expect(um({ inicioReal: '2026-11-20' }).iniciaEmBreve).toBe(false);
  });
});

describe('quanto tempo falta', () => {
  it('a previsão é o término previsto; sem ele, o prazo de entrega; sem nenhum, sem previsão', () => {
    expect(um({ terminoPrevisto: '2026-12-10', prazo: '2026-12-20' })).toMatchObject({ previsao: '2026-12-10', previsaoOrigem: 'termino_previsto', prazo: '2026-12-20' });
    expect(um({ prazo: '2026-12-20' })).toMatchObject({ previsao: '2026-12-20', previsaoOrigem: 'prazo' });
    expect(um({})).toMatchObject({ previsao: null, previsaoOrigem: null, diasParaTerminar: null, diasUteisParaTerminar: null, situacao: 'sem_previsao' });
  });

  it('dias corridos para terminar: positivo falta, zero vence hoje, negativo está atrasado', () => {
    expect(um({ terminoPrevisto: '2026-12-10' })).toMatchObject({ diasParaTerminar: 8, situacao: 'no_prazo' });
    expect(um({ terminoPrevisto: HOJE })).toMatchObject({ diasParaTerminar: 0, situacao: 'vence_hoje' });
    expect(um({ terminoPrevisto: '2026-11-30' })).toMatchObject({ diasParaTerminar: -2, situacao: 'atrasado' });
  });

  it('dias úteis (sem sábado, domingo e feriado): falta e atraso', () => {
    expect(um({ terminoPrevisto: '2026-12-09' }).diasUteisParaTerminar).toBe(5); // 3, 4, 7, 8 e 9
    expect(um({ terminoPrevisto: '2026-12-09' }, { feriado: (d: string) => d === '2026-12-04' }).diasUteisParaTerminar).toBe(4);
    expect(um({ terminoPrevisto: '2026-11-30' }).diasUteisParaTerminar).toBe(-2); // 1 e 2 de dezembro já passaram
    expect(um({ terminoPrevisto: HOJE }).diasUteisParaTerminar).toBe(0);
  });

  it('prazo de entrega vencido conta como atrasado mesmo que a previsão da equipe seja futura', () => {
    expect(um({ terminoPrevisto: '2026-12-10', prazo: '2026-11-28' })).toMatchObject({ situacao: 'atrasado', diasParaTerminar: 8 });
  });

  it('avisa quando a previsão da equipe passa do prazo de entrega, e por quantos dias', () => {
    expect(um({ terminoPrevisto: '2026-12-20', prazo: '2026-12-15' }).passaDoPrazo).toBe(5);
    expect(um({ terminoPrevisto: '2026-12-10', prazo: '2026-12-15' }).passaDoPrazo).toBeNull();
    expect(um({ terminoPrevisto: '2026-12-10' }).passaDoPrazo).toBeNull();
  });

  it('duração prevista = do início até a previsão, em dias corridos', () => {
    expect(um({ inicioReal: '2026-11-20', terminoPrevisto: '2026-12-10' }).duracaoPrevistaDias).toBe(20);
    expect(um({ terminoPrevisto: '2026-12-10' }).duracaoPrevistaDias).toBeNull();
  });
});

describe('datas da agenda de equipes (mesmo plano nas três telas)', () => {
  it('sem datas digitadas na produção, valem o início e o término calculados pela agenda', () => {
    expect(um({ inicioAgenda: '2026-12-01', terminoAgenda: '2026-12-12', prazo: '2026-12-20' })).toMatchObject({
      inicio: '2026-12-01', inicioOrigem: 'agenda', previsao: '2026-12-12', previsaoOrigem: 'agenda', diasParaTerminar: 10, iniciaEmBreve: false, diasEmAndamento: 1, duracaoPrevistaDias: 11,
    });
  });

  it('as datas digitadas na produção valem mais que as da agenda; o início real vale mais que tudo', () => {
    expect(um({ inicioReal: '2026-11-20', inicioPrevisto: '2026-11-25', inicioAgenda: '2026-12-03', terminoPrevisto: '2026-12-08', terminoAgenda: '2026-12-12' })).toMatchObject({
      inicio: '2026-11-20', inicioOrigem: 'real', previsao: '2026-12-08', previsaoOrigem: 'termino_previsto',
    });
    expect(um({ inicioPrevisto: '2026-11-25', inicioAgenda: '2026-12-03' })).toMatchObject({ inicio: '2026-11-25', inicioOrigem: 'previsto' });
  });

  it('a agenda vale mais que o prazo e que o dia em que entrou na produção', () => {
    expect(um({ inicioAgenda: '2026-12-03', entrouEm: '2026-11-10' })).toMatchObject({ inicio: '2026-12-03', inicioOrigem: 'agenda' });
    expect(um({ terminoAgenda: '2026-12-12', prazo: '2026-12-30' })).toMatchObject({ previsao: '2026-12-12', previsaoOrigem: 'agenda' });
  });

  it('avisa quando a previsão da agenda passa do prazo de entrega', () => {
    expect(um({ terminoAgenda: '2026-12-20', prazo: '2026-12-15' }).passaDoPrazo).toBe(5);
  });

  it('um projeto com início só na agenda e no futuro aparece como "começa em breve"', () => {
    expect(um({ inicioAgenda: '2026-12-10' })).toMatchObject({ iniciaEmBreve: true, diasEmAndamento: null });
  });
});

describe('etapa', () => {
  it('mostra em qual etapa está, de quantas (a última é Concluído)', () => {
    expect(um({ etapa: 'Medição técnica' })).toMatchObject({ etapaNumero: 1, etapasTotal: 8 });
    expect(um({ etapa: 'Fabricação' })).toMatchObject({ etapaNumero: 5, etapasTotal: 8 });
    expect(um({ etapa: 'Instalação' })).toMatchObject({ etapaNumero: 7, etapasTotal: 8 });
    expect(um({ etapa: 'Etapa antiga' }).etapaNumero).toBeNull();
  });
});

describe('ordem da lista e resumo por equipe', () => {
  const lista = () =>
    acompanharProjetos([
      projeto({ id: 'sem', equipe: null, terminoPrevisto: null, inicioReal: '2026-11-01' }),
      projeto({ id: 'folga', terminoPrevisto: '2026-12-30' }),
      projeto({ id: 'logo', terminoPrevisto: '2026-12-04' }),
      projeto({ id: 'atrasado2', terminoPrevisto: '2026-11-28', equipe: 'Equipe B' }),
      projeto({ id: 'atrasado1', terminoPrevisto: '2026-11-20', equipe: 'Equipe B' }),
      projeto({ id: 'hoje', terminoPrevisto: HOJE }),
    ], HOJE, sem);

  it('atrasados primeiro (o mais atrasado antes), depois vence hoje, depois por quem termina antes, sem previsão por último', () => {
    expect(lista().map((x) => x.id)).toEqual(['atrasado1', 'atrasado2', 'hoje', 'logo', 'folga', 'sem']);
  });

  it('o resumo por equipe conta em andamento, atrasados, sem previsão e vencendo em 7 dias; quem não tem equipe aparece como "Sem equipe"', () => {
    const r = resumoPorEquipe(lista(), HOJE);
    const por = Object.fromEntries(r.map((x) => [x.equipe, x]));
    expect(por['Equipe A']).toMatchObject({ emAndamento: 3, atrasados: 0, vencemEm7Dias: 2, semPrevisao: 0 });
    expect(por['Equipe B']).toMatchObject({ emAndamento: 2, atrasados: 2, vencemEm7Dias: 0 });
    expect(por['Sem equipe']).toMatchObject({ emAndamento: 1, semPrevisao: 1 });
    expect(r.map((x) => x.equipe)).toEqual(['Equipe A', 'Equipe B', 'Sem equipe']); // em ordem alfabética, "Sem equipe" por último
  });

  it('o resumo traz a média de dias em andamento (só dos que têm início) e o próximo término', () => {
    const r = resumoPorEquipe(acompanharProjetos([
      projeto({ id: 'a', inicioReal: '2026-11-22', terminoPrevisto: '2026-12-12' }),
      projeto({ id: 'b', inicioReal: '2026-11-12', terminoPrevisto: '2026-12-05' }),
      projeto({ id: 'c' }),
    ], HOJE, sem), HOJE);
    expect(r[0]).toMatchObject({ equipe: 'Equipe A', mediaDiasEmAndamento: 15, proximoTermino: '2026-12-05' }); // (10 + 20) / 2
  });
});
