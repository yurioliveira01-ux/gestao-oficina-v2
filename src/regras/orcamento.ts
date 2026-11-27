// Orçamento: ponte entre as tabelas do banco e o núcleo de cálculo do v84.
//
// paraProjetoV84: linhas do banco → formato do v84 (para calcular com as fórmulas originais).
// deProjetoV84:   formato do v84 → linhas do banco (usado pelo importador da etapa 7).
// O teste tests/regras/orcamento.test.ts confere que ida e volta dão o mesmo resultado.

import { normalizeName, quote, quoteRooms, cents, type Ambiente, type ResultadoOrcamento } from './nucleo/precificacao';
import { paymentMethods } from './nucleo/pagamento';
import { validDeliveryDays } from './nucleo/prazos';
import type { ItemV84, LinhaPagamentoV84, ProjetoV84, TabelaSantander } from './nucleo/tipos';

type Linha = Record<string, unknown> & { id: string };

const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined);
const porOrdem = (a: Linha, b: Linha) => (Number(a.ordem) || 0) - (Number(b.ordem) || 0) || String(a.criado_em ?? '').localeCompare(String(b.criado_em ?? ''));

const UNIDADE_PARA_V84: Record<string, string> = { percentual: 'percent', valor: 'amount', saldo: 'balance' };
const UNIDADE_DO_V84: Record<string, string> = { percent: 'percentual', amount: 'valor', balance: 'saldo' };

export interface DadosOrcamento {
  orcamento: Linha;
  ambientes: Linha[];
  itens: Linha[];
  partes: Linha[];
  /** Nome da equipe (o v84 usa o nome; o banco usa o id). */
  equipe?: string;
  producao?: Linha;
}

export function paraProjetoV84({ orcamento: o, ambientes, itens, partes, equipe, producao }: DadosOrcamento): ProjetoV84 {
  const amb = [...ambientes].sort(porOrdem);
  const nomeDo = new Map(amb.map((a) => [a.id, String(a.nome ?? '')]));
  const roomPrices: Record<string, number> = {};
  for (const a of amb) {
    const preco = num(a.preco_ajustado);
    if (preco !== undefined) roomPrices[normalizeName(a.nome)] = preco;
  }
  const aprovados = amb.filter((a) => a.aprovado === true || a.aprovado === 1);
  const items: ItemV84[] = [...itens].sort(porOrdem).map((i) => ({
    id: i.id,
    kind: String(i.tipo),
    name: (i.nome as string) ?? '',
    unit: (i.unidade as string) ?? '',
    ...(i.descricao != null ? { description: i.descricao as string } : {}),
    ...(i.categoria != null ? { category: i.categoria as string } : {}),
    ...(i.grupo_custo != null ? { materialCategory: i.grupo_custo as string } : {}),
    qty: num(i.quantidade) ?? NaN,
    cost: num(i.custo_unitario) ?? NaN,
    loss: num(i.perda) ?? 0,
    room: i.ambiente_id ? (nomeDo.get(i.ambiente_id as string) ?? '') : '',
    ...(i.material_id ? { stockId: i.material_id as string } : {}),
    ...(i.criado_em ? { createdAt: i.criado_em as string } : {}),
  }));
  const composicao: LinhaPagamentoV84[] | undefined =
    o.pagamento_formato === 'partes'
      ? [...partes].sort(porOrdem).map((p) => ({
          method: String(p.forma),
          unit: UNIDADE_PARA_V84[String(p.tipo_valor)] ?? String(p.tipo_valor),
          value: num(p.valor) ?? 0,
          installments: num(p.parcelas) ?? 1,
          grace: num(p.carencia) ?? 30,
          rate: num(p.taxa) ?? (['cartao', 'debito', 'santander'].includes(String(p.forma)) ? NaN : 0),
        }))
      : undefined;
  return {
    id: o.id,
    name: (o.nome_projeto as string) ?? '',
    mode: (o.modo_precificacao as string) ?? 'Tradicional',
    items,
    rooms: amb.map((a) => String(a.nome ?? '')),
    ...(Object.keys(roomPrices).length ? { roomPrices } : {}),
    area: num(o.area_m2),
    meter: num(o.valor_m2),
    fixedPrice: num(o.preco_definido),
    status: (o.situacao as string) ?? 'Rascunho',
    approvedOn: (o.data_aprovacao as string) ?? undefined,
    deliveryDays: num(o.prazo_dias_uteis),
    delivery: (o.prazo_texto as string) ?? undefined,
    ...(aprovados.length
      ? {
          roomApprovals: aprovados.map((a) => ({
            key: normalizeName(a.nome),
            name: String(a.nome),
            sale: num(a.venda_aprovada),
            approvedOn: (a.data_aprovacao as string) ?? undefined,
          })),
        }
      : {}),
    approvedSale: num(o.venda_aprovada),
    lastProposalSale: num(o.ultima_venda_proposta),
    ...(producao
      ? {
          actualFinances: {
            days: num(producao.dias_trabalhados),
            groupedMaterialCosts: Object.fromEntries(
              [
                ['mdfFita', num(producao.custo_real_mdf)],
                ['ferragens', num(producao.custo_real_ferragens)],
              ].filter(([, v]) => v !== undefined),
            ) as Record<string, number>,
          },
        }
      : {}),
    team: equipe,
    teamDays: num(o.agenda_dias_por_ambiente),
    teamNotBefore: (o.agenda_nao_antes_de as string) ?? undefined,
    teamEndOn: (o.agenda_termino_pedido as string) ?? undefined,
    createdAt: (o.criado_em as string) ?? undefined,
    payment: {
      method: (o.pagamento_metodo as string) ?? undefined,
      tax: num(o.imposto) ?? '',
      referral: num(o.comissao_indicador) ?? 0,
      seller: num(o.comissao_vendedor) ?? 0,
      discount: num(o.desconto) ?? 0,
      finalPrice: num(o.valor_final),
      margin: num(o.margem),
      multiplier: num(o.multiplicador) as number,
      cardShare: num(o.cartao_percentual) ?? 0,
      cardRate: num(o.cartao_taxa) ?? 0,
      cardInstallments: num(o.cartao_parcelas),
      finance: num(o.santander_percentual) ?? 0,
      installments: num(o.santander_parcelas) ?? 1,
      grace: num(o.santander_carencia) ?? 30,
      ...(o.santander_plano && num(o.santander_taxa) !== undefined
        ? { santanderRate: { plan: String(o.santander_plano), rate: num(o.santander_taxa)! } }
        : {}),
      ...(composicao ? { composition: composicao } : {}),
    },
  };
}

/** Calcula o orçamento (mesmas fórmulas do v84). */
export function calcularOrcamento(d: DadosOrcamento, tabela: TabelaSantander, opcoes: { allowMissingLabels?: boolean } = {}) {
  const projeto = paraProjetoV84(d);
  const resultado = quote(projeto, tabela, opcoes);
  const ambientes = quoteRooms(projeto, resultado.sale, resultado.roomPricing);
  return { projeto, resultado, ambientes };
}

export type Calculo = ReturnType<typeof calcularOrcamento>;

// ------------------------------------------------------------------ v84 → banco (importador)

export interface OrcamentoImportado {
  orcamento: Record<string, unknown>;
  ambientes: (Record<string, unknown> & { id: string; chave: string })[];
  itens: Record<string, unknown>[];
  partes: Record<string, unknown>[];
  equipe?: string;
}

const numero = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const textoOuNulo = (v: unknown) => (typeof v === 'string' && v.trim() ? v : null);

/** Converte um orçamento do backup do v84 para as linhas das tabelas novas. */
export function deProjetoV84(p: ProjetoV84 & Record<string, any>, novoId: () => string): OrcamentoImportado {
  const pay = (p.payment ?? {}) as Record<string, any>;
  // Os ambientes seguem a mesma ordem que o v84 usa no cálculo (declarados, depois os dos itens).
  const salas = quoteRooms(p).filter((r) => r.key !== '');
  const aprovacoes = new Map((p.roomApprovals ?? []).map((r) => [r.key, r]));
  const notas = (p.roomNotes ?? {}) as Record<string, string>;
  const ambientes = salas.map((r: Ambiente, ordem) => {
    const aprovado = aprovacoes.get(r.key);
    const preco = p.roomPrices?.[r.key];
    return {
      id: novoId(),
      chave: r.key,
      nome: r.name,
      ordem,
      observacoes: textoOuNulo(notas[r.key]),
      preco_ajustado: Number.isFinite(preco) && (preco as number) >= 0 ? preco : null,
      aprovado: aprovado ? 1 : 0,
      data_aprovacao: aprovado?.approvedOn ?? null,
      venda_aprovada: numero(aprovado?.sale),
    };
  });
  const idDaSala = new Map(ambientes.map((a) => [a.chave, a.id]));
  const itens = (p.items ?? []).map((i: ItemV84, ordem: number) => ({
    id: typeof i.id === 'string' && i.id ? i.id : novoId(),
    ambiente_id: idDaSala.get(normalizeName(i.room)) ?? null,
    ordem,
    tipo: i.kind,
    material_id: i.stockId ?? null,
    nome: i.name ?? null,
    descricao: i.description ?? null,
    categoria: i.category ?? null,
    unidade: i.unit ?? null,
    quantidade: numero(i.qty),
    custo_unitario: numero(i.cost),
    perda: numero(i.loss) ?? 0,
    grupo_custo: i.materialCategory ?? null,
    criado_em: i.createdAt ?? null,
  }));
  const partes = (Array.isArray(pay.composition) ? pay.composition : []).map((l: LinhaPagamentoV84, ordem: number) => ({
    id: novoId(),
    ordem,
    forma: l.method,
    tipo_valor: UNIDADE_DO_V84[l.unit] ?? l.unit,
    valor: l.unit === 'balance' ? null : numero(l.value),
    parcelas: numero(l.installments) ?? 1,
    carencia: numero(l.grace) ?? 30,
    taxa: numero(l.rate),
  }));
  const orcamento = {
    numero: textoOuNulo(p.number),
    nome_projeto: textoOuNulo(p.name) ?? 'Orçamento sem título',
    descricao: textoOuNulo(p.description),
    validade: textoOuNulo(p.validity),
    prazo_dias_uteis: validDeliveryDays(p.deliveryDays) ? p.deliveryDays : null,
    prazo_texto: textoOuNulo(p.delivery),
    condicoes: textoOuNulo(p.terms),
    modo_precificacao: p.mode || 'Tradicional',
    multiplicador: numero(pay.multiplier),
    margem: numero(pay.margin),
    imposto: pay.tax === '' ? null : numero(pay.tax),
    indicador_nome: textoOuNulo(pay.referralName),
    comissao_indicador: numero(pay.referral) ?? 0,
    vendedor_nome: textoOuNulo(pay.sellerName),
    comissao_vendedor: numero(pay.seller) ?? 0,
    desconto: numero(pay.discount) ?? 0,
    valor_final: Number.isFinite(pay.finalPrice) && pay.finalPrice > 0 ? pay.finalPrice : null,
    area_m2: numero(p.area),
    valor_m2: numero(p.meter),
    preco_definido: numero(p.fixedPrice),
    pagamento_formato: Array.isArray(pay.composition) ? 'partes' : 'antigo',
    pagamento_metodo: textoOuNulo(pay.method),
    cartao_percentual: numero(pay.cardShare) ?? 0,
    cartao_taxa: numero(pay.cardRate) ?? 0,
    cartao_parcelas: numero(pay.cardInstallments) ?? 1,
    santander_percentual: numero(pay.finance) ?? 0,
    santander_parcelas: numero(pay.installments) ?? 1,
    santander_carencia: numero(pay.grace) ?? 30,
    santander_plano: pay.santanderRate?.plan ?? null,
    santander_taxa: numero(pay.santanderRate?.rate),
    padroes_alterados: p.pricingOverrides ?? null,
    situacao: p.status || 'Rascunho',
    situacao_antes_aprovacao_parcial: textoOuNulo(p.statusBeforeRoomApproval),
    agenda_dias_por_ambiente: numero(p.teamDays),
    agenda_nao_antes_de: textoOuNulo(p.teamNotBefore),
    agenda_termino_pedido: textoOuNulo(p.teamEndOn),
    data_aprovacao: textoOuNulo(p.approvedOn),
    venda_aprovada: numero(p.approvedSale),
    ultima_venda_proposta: numero(p.lastProposalSale),
  };
  return { orcamento, ambientes, itens, partes, equipe: textoOuNulo(p.team) ?? undefined };
}

// ------------------------------------------------------------------ proposta (PDF)

const moeda = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

/** Texto das parcelas de uma parte do pagamento (igual ao v84). */
export function textoParcelas(linha: { method: string; installments: number; grace: number; amount: number }) {
  if (linha.method === 'santander') return ` · ${linha.installments}× · carência de ${linha.grace} dias`;
  if (linha.installments < 2) return '';
  const total = Math.round(linha.amount * 100);
  const parcela = Math.floor(total / linha.installments);
  const resto = total % linha.installments;
  if (!resto) return ` · ${linha.installments}× de ${moeda.format(parcela / 100)}`;
  return ` · ${linha.installments - resto}× de ${moeda.format(parcela / 100)} + ${resto}× de ${moeda.format((parcela + 1) / 100)}`;
}

/** Forma de pagamento escrita na proposta (igual ao v84). */
export function condicoesDePagamento(projeto: ProjetoV84, q: ResultadoOrcamento): string {
  const pay = projeto.payment;
  const condicoes =
    q.paymentParts
      ?.filter((l) => l.amount > 0)
      .map((l) => (paymentMethods as Record<string, string>)[l.method] + textoParcelas(l) + ' · ' + moeda.format(l.amount)) ?? [];
  if (!q.paymentParts && pay.cardShare > 0) condicoes.push(pay.method === 'debito' ? 'Cartão de débito' : `Cartão de crédito · ${pay.cardInstallments || 1}×`);
  if (!q.paymentParts && pay.finance > 0) condicoes.push(`Boleto Santander · ${pay.installments}× · carência de ${pay.grace} dias`);
  if (!q.paymentParts && pay.cardShare + pay.finance < 100) condicoes.push(condicoes.length ? 'Saldo à vista / Pix' : 'À vista / Pix');
  return condicoes.join(' + ');
}

/** Ambiente aprovado: a venda do ambiente no momento da aprovação (centavos exatos). */
export const vendaDoAmbiente = (a: { sale?: number }) => (Number.isFinite(a.sale) ? cents(a.sale as number) : undefined);
