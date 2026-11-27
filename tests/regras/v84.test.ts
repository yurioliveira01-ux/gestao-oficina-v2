// Comparação centavo por centavo: o mesmo caso entra no código original do v84
// (referencia/v84/web) e no núcleo novo (src/regras/nucleo); os resultados têm de ser idênticos.

import { describe, expect, it } from 'vitest';
import * as v84Modelo from '../../referencia/v84/web/model.mjs';
import * as v84Pagamento from '../../referencia/v84/web/payment-mix.mjs';
import * as v84Prazos from '../../referencia/v84/web/delivery.mjs';
import * as v84Custos from '../../referencia/v84/web/project-finances.mjs';
import * as v84Agenda from '../../referencia/v84/web/team-schedule.mjs';
import * as v84Equipes from '../../referencia/v84/web/team-management.mjs';
import * as v84Relatorios from '../../referencia/v84/web/reporting.mjs';
import catalogo from '../../referencia/v84/web/catalogo.json';

import * as modelo from '../../src/regras/nucleo/precificacao';
import * as pagamento from '../../src/regras/nucleo/pagamento';
import * as prazos from '../../src/regras/nucleo/prazos';
import * as custos from '../../src/regras/nucleo/custos';
import * as agenda from '../../src/regras/nucleo/agenda';
import * as relatorios from '../../src/regras/nucleo/relatorios';
import { aprovacoes, item, linhaPagamento, projeto, sorteador } from './sorteio';

const TABELA_SANTANDER = catalogo.rates as number[][];
const CASOS = 4000;
const copia = <T>(x: T): T => structuredClone(x);

describe('taxas e constantes', () => {
  it('débito, crédito e formas de pagamento são as mesmas do v84', () => {
    expect(modelo.debitRate).toBe(v84Modelo.debitRate);
    expect([...modelo.creditRates]).toEqual([...v84Modelo.creditRates]);
    expect(pagamento.paymentMethods).toEqual(v84Pagamento.paymentMethods);
    expect(pagamento.maxInstallments).toEqual(v84Pagamento.maxInstallments);
    expect(pagamento.extraPaymentMethods).toEqual(v84Pagamento.extraPaymentMethods);
    for (const m of ['dividido', 'cheque', 'misto']) for (const n of [1, 3, 4]) expect(pagamento.paymentPreset(m, n)).toEqual(v84Pagamento.paymentPreset(m, n));
  });

  it('a tabela do Santander gravada no banco (em %) volta exatamente para a fração do v84', () => {
    for (const linha of TABELA_SANTANDER)
      for (const fracao of linha) {
        const percentual = Math.round(fracao * 10000) / 100; // o que vai para o banco
        expect(Math.round(percentual * 100) / 10000).toBe(fracao); // o que o cálculo usa
      }
  });

  it('arredondamentos iguais em valores difíceis', () => {
    for (const n of [0.005, 1.005, 2.675, 1234.565, -0.005, 0.1 + 0.2, 1e-9, 99999.995]) {
      expect(modelo.cents(n)).toBe(v84Modelo.cents(n));
      expect(modelo.itemTotal({ qty: n, cost: 3.33, loss: 12.5 })).toBe(v84Modelo.itemTotal({ qty: n, cost: 3.33, loss: 12.5 }));
    }
  });
});

describe('precificação (model.mjs)', () => {
  it(`orçamento completo igual ao v84 em ${CASOS} casos sorteados`, () => {
    const s = sorteador(84);
    let calculados = 0;
    for (let i = 0; i < CASOS; i++) {
      const p = projeto(s, i);
      const opcoes = { allowMissingLabels: s.chance(0.3) };
      const original = v84Modelo.quote(copia(p), TABELA_SANTANDER, opcoes);
      const novo = modelo.quote(copia(p), TABELA_SANTANDER, opcoes);
      expect(novo, `caso ${i}`).toEqual(original);
      if (!original.error) calculados++;
    }
    // Garante que o sorteio não ficou só em casos de erro.
    expect(calculados).toBeGreaterThan(CASOS * 0.25);
  });

  it('rateio por ambiente igual ao v84 (com e sem preço fixado)', () => {
    const s = sorteador(1984);
    for (let i = 0; i < CASOS; i++) {
      const p = projeto(s, i);
      const venda = s.chance(0.1) ? 0 : s.valor(70000);
      expect(modelo.quoteRooms(copia(p)), `caso ${i}`).toEqual(v84Modelo.quoteRooms(copia(p)));
      expect(modelo.quoteRooms(copia(p), venda), `caso ${i}`).toEqual(v84Modelo.quoteRooms(copia(p), venda));
      const q: any = v84Modelo.quote(copia(p), TABELA_SANTANDER);
      if (q.roomPricing) expect(modelo.quoteRooms(copia(p), venda, copia(q.roomPricing))).toEqual(v84Modelo.quoteRooms(copia(p), venda, copia(q.roomPricing)));
    }
  });
});

describe('pagamento composto (payment-mix.mjs)', () => {
  it(`partes, taxas e distribuição iguais ao v84 em ${CASOS} casos`, () => {
    const s = sorteador(2025);
    for (let i = 0; i < CASOS; i++) {
      const linhas = [...Array.from({ length: s.inteiro(0, 4) }, () => linhaPagamento(s, false)), ...(s.chance(0.8) ? [linhaPagamento(s, true)] : [])];
      const { allocate: a1, ...original } = v84Pagamento.paymentMix(copia(linhas)) as any;
      const { allocate: a2, ...novo } = pagamento.paymentMix(copia(linhas)) as any;
      expect(novo, `caso ${i}`).toEqual(original);
      if (a1) for (const venda of [0, 0.01, 999.99, s.valor(90000)]) expect(a2(venda), `caso ${i} venda ${venda}`).toEqual(a1(venda));
    }
  });
});

describe('prazos (delivery.mjs)', () => {
  it('data de entrega igual ao v84 sem os feriados novos', () => {
    const s = sorteador(709);
    for (let i = 0; i < CASOS; i++) {
      const aprovacao = s.chance(0.02) ? s.um(['2026-02-30', '26-01-01', '', undefined]) : s.data();
      const dias = s.chance(0.02) ? s.um([0, -3, 1.5, 4000]) : s.inteiro(1, 260);
      expect(prazos.deliveryDate(aprovacao as string, dias), `${aprovacao} + ${dias}`).toBe(v84Prazos.deliveryDate(aprovacao, dias));
    }
    // Sexta-feira Santa: a quinta anterior + 1 dia útil pula a sexta (igual ao v84 em 100 anos).
    for (let ano = 2000; ano <= 2100; ano++) {
      const sexta = prazos.goodFriday(ano);
      const quinta = new Date(Date.parse(sexta + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10);
      expect(prazos.deliveryDate(quinta, 1)).toBe(v84Prazos.deliveryDate(quinta, 1));
      expect(prazos.deliveryDate(quinta, 1)).not.toBe(sexta);
    }
    expect(prazos.goodFriday(2027)).toBe('2027-03-26');
    expect(prazos.goodFriday(2026)).toBe('2026-04-03');
  });

  it('a tabela de feriados com só os nacionais fixos dá o mesmo resultado do v84', () => {
    const nacionais = ['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25'].map((d) => ({ data: '2026-' + d, repete_todo_ano: true }));
    const calendario = prazos.calendarioDosFeriados(nacionais);
    const s = sorteador(1932);
    for (let i = 0; i < CASOS; i++) {
      const aprovacao = s.data();
      const dias = s.inteiro(1, 260);
      expect(prazos.deliveryDate(aprovacao, dias, calendario)).toBe(v84Prazos.deliveryDate(aprovacao, dias));
    }
  });

  it('regra nova: 9 de julho e feriados cadastrados empurram a entrega', () => {
    const comNoveDeJulho = prazos.calendarioDosFeriados([{ data: '2026-07-09', repete_todo_ano: true }, { data: '2026-01-01', repete_todo_ano: true }]);
    // Aprovado na quarta 08/07/2027: no v84, 1 dia útil = quinta 09/07; agora o 9/7 não conta.
    expect(v84Prazos.deliveryDate('2027-07-07', 2)).toBe('2027-07-09');
    expect(prazos.deliveryDate('2027-07-07', 2, comNoveDeJulho)).toBe('2027-07-12');
    // Feriado municipal numa data só (sem repetir) só vale naquele ano.
    const municipal = prazos.calendarioDosFeriados([{ data: '2026-12-08', repete_todo_ano: false }]);
    expect(prazos.deliveryDate('2026-12-07', 1, municipal)).toBe('2026-12-09');
    expect(prazos.deliveryDate('2027-12-07', 1, municipal)).toBe('2027-12-08');
  });

  it('aprovação parcial usa a data mais tardia entre os ambientes', () => {
    const s = sorteador(77);
    for (let i = 0; i < 1000; i++) {
      const p = projeto(s, i);
      p.roomApprovals = aprovacoes(s, p);
      expect(prazos.projectDelivery(copia(p))).toBe(v84Prazos.projectDelivery(copia(p)));
      expect(prazos.deliveryTerms(p)).toBe(v84Prazos.deliveryTerms(p));
    }
  });
});

describe('custo real e lucro direto (project-finances.mjs)', () => {
  it('grupos de custo iguais ao v84 para cada descrição', () => {
    const s = sorteador(15);
    for (let i = 0; i < 2000; i++) {
      const it = item(s, i);
      const estoque = s.chance(0.3) ? { name: s.um(['MDF Cinza', 'Puxador', 'Spot LED', 'Verniz']), category: s.um(['MDF', 'Ferragens', 'Iluminação', undefined]) } : undefined;
      expect(custos.materialCategory(it, estoque)).toBe(v84Custos.materialCategory(it, estoque));
      expect(custos.stockMaterialCategory(it as any)).toBe(v84Custos.stockMaterialCategory(it));
    }
  });

  it(`resumo do projeto igual ao v84 em ${CASOS} casos`, () => {
    const s = sorteador(2026);
    const estoque = (id: string) => (id.endsWith('1') ? { name: 'Chapa MDF', category: 'MDF' } : id.endsWith('2') ? { name: 'Puxador cava' } : undefined);
    for (let i = 0; i < CASOS; i++) {
      const p = projeto(s, i);
      p.roomApprovals = aprovacoes(s, p);
      p.approvedSale = s.chance(0.3) ? s.valor(50000) : undefined;
      p.lastProposalSale = s.chance(0.3) ? s.valor(50000) : undefined;
      p.deletedAt = s.chance(0.05) ? '2026-01-01' : undefined;
      p.actualFinances = s.chance(0.6)
        ? {
            days: s.um([undefined, 0, 3, 7.5, 12, -1]),
            sale: s.chance(0.2) ? s.valor(40000) : undefined,
            groupedMaterialCosts: s.chance(0.4) ? { mdfFita: s.um([0, s.valor(9000), -1]), ferragens: s.chance(0.5) ? s.valor(3000) : undefined } : undefined,
            materialCosts: s.chance(0.3) ? { mdf: s.valor(5000), puxadores: s.chance(0.5) ? s.valor(800) : undefined, ferragens: s.chance(0.5) ? s.valor(900) : undefined } : undefined,
          }
        : undefined;
      const venda = s.chance(0.5) ? s.valor(60000) : undefined;
      const diaria = s.um([undefined, 0, 450, 820.5, -10]);
      expect(custos.projectFinances(copia(p), venda, diaria, estoque), `caso ${i}`).toEqual(v84Custos.projectFinances(copia(p), venda, diaria, estoque));
      expect(custos.hasProjectApproval(p)).toBe(v84Custos.hasProjectApproval(p));
      expect(custos.estimatedMaterialCosts(copia(p.items), estoque)).toEqual(v84Custos.estimatedMaterialCosts(copia(p.items), estoque));
      if (p.actualFinances) {
        const a = copia(p.actualFinances);
        const b = copia(p.actualFinances);
        const chave = s.um(['mdfFita', 'ferragens', 'outros']);
        const valor = s.chance(0.3) ? undefined : s.valor(5000);
        custos.setManualMaterialCost(a, chave, valor);
        v84Custos.setManualMaterialCost(b, chave, valor);
        expect(a).toEqual(b);
      }
    }
  });
});

describe('agenda das equipes (team-schedule.mjs)', () => {
  const resumo = (plano: any) => ({
    agendas: [...plano.schedules.entries()].map(([equipe, a]: any) => ({
      equipe,
      livre: a.free,
      servicos: a.services.map((x: any) => x.id),
      entradas: a.entries.map((e: any) => ({ id: e.project.id, inicio: e.start, fim: e.end, conflito: e.conflict, ambientes: e.rooms.map((r: any) => r.key) })),
    })),
    semEquipe: plano.unassigned.map((p: any) => p.id),
  });

  it('planejamento igual ao v84 em 600 carteiras sorteadas', () => {
    const s = sorteador(5);
    for (let i = 0; i < 600; i++) {
      const projetos = Array.from({ length: s.inteiro(0, 12) }, (_, k) => {
        const p = projeto(s, i * 100 + k);
        p.roomApprovals = aprovacoes(s, p);
        return p;
      });
      const trabalhos = projetos
        .filter(() => s.chance(0.4))
        .map((p) => ({ quote: p.id, stage: s.um(['Fabricação', 'Montagem', 'Concluído']), completedTeamRooms: s.chance(0.3) ? ['cozinha'] : undefined }));
      const servicos = Array.from({ length: s.inteiro(0, 6) }, (_, k) => ({
        id: 'servico-' + k,
        serviceType: s.um(['Manutenção', 'Pós-venda', 'Pesquisa de satisfação']),
        serviceStatus: s.um(['Pendente', 'Realizado']),
        serviceTeam: s.um(['W&D', 'AF&F', 'R', undefined]),
        date: s.data(2026, 2027),
      }));
      const hoje = s.data(2026, 2027);
      const original = v84Agenda.planTeamWork(copia(projetos), copia(trabalhos), hoje, copia(servicos));
      const novo = agenda.planTeamWork(copia(projetos), copia(trabalhos), hoje, copia(servicos));
      expect(resumo(novo), `carteira ${i}`).toEqual(resumo(original));
      for (const p of projetos.slice(0, 3)) {
        const equipe = p.team && original.schedules.get(p.team);
        if (!equipe) continue;
        const e1 = v84Agenda.quoteTeamEstimate(copia(p), equipe, hoje);
        const e2 = agenda.quoteTeamEstimate(copia(p), novo.schedules.get(p.team)!, hoje);
        expect(e2 && { start: e2.start, end: e2.end, conflict: e2.conflict }).toEqual(e1 && { start: e1.start, end: e1.end, conflict: e1.conflict });
      }
      expect(agenda.isTeamWorkday(hoje)).toBe(v84Agenda.isTeamWorkday(hoje));
    }
  });
});

describe('painel e equipes (reporting.mjs, team-management.mjs)', () => {
  it('gráficos e custo mensal iguais ao v84', () => {
    const s = sorteador(10);
    for (let i = 0; i < 500; i++) {
      const hoje = s.data(2026, 2027);
      expect(relatorios.reportMonths(hoje)).toEqual(v84Relatorios.reportMonths(hoje));
      const lancamentos = Array.from({ length: s.inteiro(0, 30) }, () => ({
        status: s.um(['Pendente', 'Liquidado']),
        type: s.um(['Receita', 'Despesa']),
        settledOn: s.chance(0.9) ? s.data(2026, 2027) : undefined,
        amount: s.chance(0.05) ? NaN : s.valor(20000),
      }));
      expect(relatorios.cashFlowForYear(2026, lancamentos)).toEqual(v84Relatorios.cashFlowForYear(2026, lancamentos));
      const entregas = Array.from({ length: s.inteiro(0, 20) }, () => ({
        team: s.um(['W&D', 'AF&F', 'R']),
        date: s.chance(0.9) ? s.data(2026, 2027) : undefined,
        due: s.chance(0.7) ? s.data(2026, 2027) : undefined,
        value: s.chance(0.8) ? s.valor(50000) : undefined,
      }));
      expect(relatorios.teamPerformance(agenda.teams, entregas)).toEqual(v84Relatorios.teamPerformance(v84Agenda.teams, entregas));
      expect(relatorios.deliveredProjectTotals(agenda.teams, entregas)).toEqual(v84Relatorios.deliveredProjectTotals(v84Agenda.teams, entregas));
      const projetos = Array.from({ length: s.inteiro(0, 8) }, (_, k) => projeto(s, k));
      const mes = hoje.slice(0, 7);
      const fixos = { 'W&D': 9000, 'AF&F': s.chance(0.5) ? 7000 : undefined, R: 5000 };
      expect(relatorios.teamMonthlyCosts(agenda.teams, copia(projetos), fixos, mes)).toEqual(v84Equipes.teamMonthlyCosts(v84Agenda.teams, copia(projetos), fixos, mes));
      expect(relatorios.validMonth(mes)).toBe(v84Equipes.validMonth(mes));
    }
  });
});
