// Ida e volta: orçamento do v84 → linhas do banco → formato do v84 → mesmo cálculo, centavo por centavo.
import { describe, expect, it } from 'vitest';
import catalogo from '../../referencia/v84/web/catalogo.json';
import * as v84Modelo from '../../referencia/v84/web/model.mjs';
import { calcularOrcamento, deProjetoV84, paraProjetoV84 } from '../../src/regras/orcamento';
import { quote, quoteRooms } from '../../src/regras/nucleo/precificacao';
import { projeto, sorteador } from './sorteio';

const TABELA = catalogo.rates as number[][];

function paraLinhas(p: any) {
  let n = 0;
  const imp = deProjetoV84(structuredClone(p), () => `id-${++n}`);
  return {
    orcamento: { id: 'orc', ...imp.orcamento },
    ambientes: imp.ambientes.map((a) => ({ ...a, aprovado: a.aprovado === 1 })),
    itens: imp.itens.map((i: any) => ({ ...i, id: String(i.id) })),
    partes: imp.partes.map((x: any) => ({ ...x, id: String(x.id) })),
  };
}

const numeros = (q: any) => {
  const { roomPricing, paymentParts, ...resto } = q;
  return {
    ...resto,
    salas: roomPricing?.map((r: any) => ({ key: r.key, name: r.name, cost: r.cost, base: r.base })),
    partes: paymentParts?.map((x: any) => ({ method: x.method, amount: x.amount, fee: x.fee })),
  };
};

describe('orçamento: banco ↔ v84', () => {
  it('ida e volta dá o mesmo cálculo em 4000 orçamentos sorteados', () => {
    const s = sorteador(3003);
    let calculados = 0;
    for (let i = 0; i < 4000; i++) {
      const p = projeto(s, i);
      // Os ambientes ficam declarados no orçamento (é assim que o sistema novo trabalha).
      p.rooms = (v84Modelo.quoteRooms(structuredClone(p)) as any[]).filter((r) => r.key !== '').map((r) => r.name);
      const original: any = v84Modelo.quote(structuredClone(p), TABELA);
      const linhas = paraLinhas(p);
      const novo = quote(paraProjetoV84(linhas), TABELA);
      expect(numeros(novo), `caso ${i}`).toEqual(numeros(original));
      if (!original.error) {
        calculados++;
        const s1 = (v84Modelo.quoteRooms(structuredClone(p), original.sale, structuredClone(original.roomPricing)) as any[]).map((r) => [r.key, r.name, r.cost, r.sale]);
        const s2 = calcularOrcamento(linhas, TABELA).ambientes.map((r) => [r.key, r.name, r.cost, r.sale]);
        expect(s2, `ambientes do caso ${i}`).toEqual(s1);
      }
    }
    expect(calculados).toBeGreaterThan(1000);
  });

  it('o importador guarda aprovações, preço fixado e observações em cada ambiente', () => {
    const p: any = {
      id: 'x', name: 'Cozinha e área', mode: 'Tradicional', rooms: ['Cozinha', 'Área gourmet'],
      roomPrices: { cozinha: 12000 }, roomNotes: { 'área gourmet': 'Granito preto' },
      roomApprovals: [{ key: 'cozinha', name: 'Cozinha', sale: 11500.5, approvedOn: '2026-11-10' }],
      status: 'Parcialmente aprovado', items: [{ id: 'i1', kind: 'Materiais', room: 'Cozinha', name: 'MDF', unit: 'chapa', qty: 3, cost: 300, loss: 10 }],
      payment: { tax: 8, referral: 0, discount: 0, margin: 20, multiplier: 3, cardShare: 0, cardRate: 0, finance: 0, installments: 1, grace: 30, sellerName: 'Tainá', seller: 3 },
    };
    const imp = deProjetoV84(p, () => crypto.randomUUID());
    expect(imp.ambientes.map((a) => [a.nome, a.preco_ajustado, a.observacoes, a.aprovado, a.venda_aprovada])).toEqual([
      ['Cozinha', 12000, null, 1, 11500.5],
      ['Área gourmet', null, 'Granito preto', 0, null],
    ]);
    expect(imp.orcamento).toMatchObject({ vendedor_nome: 'Tainá', comissao_vendedor: 3, situacao: 'Parcialmente aprovado', pagamento_formato: 'antigo' });
    expect(imp.itens[0]).toMatchObject({ ambiente_id: imp.ambientes[0]!.id, quantidade: 3, custo_unitario: 300, perda: 10 });
  });
});
