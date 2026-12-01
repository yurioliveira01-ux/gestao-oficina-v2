// Lista de compras: o que falta comprar para os projetos em "Projeto executivo" e "Compra de materiais",
// por fornecedor. Função pura (sem banco): o Worker carrega os dados e chama calcularCompras.
//
// Regras: necessidade = quantidade × (1 + perda/100), menos o que já saiu do estoque para o projeto;
// o saldo (nunca abaixo de zero) é reservado por ordem de projeto; o estoque mínimo gera reposição;
// item sem cadastro, de catálogo, com unidade diferente ou sem quantidade positiva vai para "Revisar".

export interface ProjetoEntrada {
  producaoId: string;
  orcamentoId: string;
  nome: string;
  etapa: string;
  /** Chave de reserva já montada (texto comparável): quem vem antes reserva o estoque primeiro. */
  ordem: string;
}

export interface ItemEntrada {
  id: string;
  orcamentoId: string;
  /** Falso quando o item não conta (ambiente não aprovado em aprovação parcial). */
  contar: boolean;
  materialId: string | null;
  /** Sugestão guardada da IA: nunca vale como ligação; só aparece em "Revisar". */
  sugestaoMaterialId: string | null;
  nome: string | null;
  unidade: string | null;
  quantidade: number | null;
  perda: number;
}

export interface MaterialEntrada {
  id: string;
  nome: string;
  unidade: string;
  fornecedor: string | null;
  custoUnitario: number | null;
  estoqueMinimo: number | null;
  catalogo: boolean;
}

export interface EntradaCompras {
  projetos: ProjetoEntrada[];
  itens: ItemEntrada[];
  materiais: MaterialEntrada[];
  saldos: Map<string, number>;
  /** Já retirado do estoque para o projeto; chave `${producaoId}|${materialId}`. */
  retirado: Map<string, number>;
}

export interface LinhaCompra {
  materialId: string;
  nome: string;
  unidade: string;
  necessario: number;
  saldo: number;
  comprar: number;
  reposicao: number;
  projetos: { producaoId: string; nome: string; quantidade: number }[];
  custoEstimado: number | null;
}

export interface ItemRevisar {
  itemId: string;
  orcamentoId: string;
  producaoId: string;
  projeto: string;
  nome: string;
  unidade: string;
  quantidade: number | null;
  motivo: 'sem_cadastro' | 'unidade_diferente' | 'quantidade_invalida';
  sugestaoMaterialId: string | null;
}

/** Uma linha da lista de UM projeto: precisa − já retirado = do estoque + comprar. */
export interface LinhaProjeto {
  materialId: string;
  nome: string;
  unidade: string;
  fornecedor: string | null;
  /** Total que o projeto precisa (quantidade × (1 + perda/100)). */
  precisa: number;
  /** O que já saiu do estoque para este projeto. */
  retirado: number;
  /** Quanto tem em estoque agora (nunca abaixo de zero), para conferir. */
  saldo: number;
  /** Quanto deste saldo fica reservado para este projeto (na ordem de reserva). */
  doEstoque: number;
  /** O que falta comprar para este projeto. */
  comprar: number;
  custoEstimado: number | null;
}

export interface ProjetoCompra {
  producaoId: string;
  orcamentoId: string;
  nome: string;
  etapa: string;
  linhas: LinhaProjeto[];
  /** Custo do que falta comprar neste projeto (nulo sem nenhum custo cadastrado). */
  custoEstimado: number | null;
}

/** Reposição do estoque mínimo: não é de nenhum projeto. */
export interface LinhaReposicao {
  materialId: string;
  nome: string;
  unidade: string;
  fornecedor: string | null;
  saldo: number;
  estoqueMinimo: number;
  reposicao: number;
  custoEstimado: number | null;
}

export interface ListaDeCompras {
  /** Compra junta: tudo de todos os projetos mais a reposição, por fornecedor. */
  grupos: { fornecedor: string | null; linhas: LinhaCompra[] }[];
  revisar: ItemRevisar[];
  /** A lista de cada projeto, na ordem de reserva do estoque. */
  projetos: ProjetoCompra[];
  reposicao: LinhaReposicao[];
}

/** Mesmo arredondamento de saldos em estoque.ts: sem resíduos como 0,30000000000000004. */
const arredondar = (n: number) => Math.round(n * 1e9) / 1e9;
const texto = (s: string | null | undefined) => (s ?? '').trim();
const ptBR = new Intl.Collator('pt-BR');

export function calcularCompras(e: EntradaCompras): ListaDeCompras {
  const materiais = new Map(e.materiais.map((m) => [m.id, m]));
  const projetos = [...e.projetos].sort((a, b) => a.ordem.localeCompare(b.ordem) || a.producaoId.localeCompare(b.producaoId));
  // Cada orçamento pertence ao primeiro projeto (pela ordem) ligado a ele, para não contar o mesmo item duas vezes.
  const projetoDoOrcamento = new Map<string, ProjetoEntrada>();
  for (const p of projetos) if (!projetoDoOrcamento.has(p.orcamentoId)) projetoDoOrcamento.set(p.orcamentoId, p);

  const revisar: ItemRevisar[] = [];
  /** material → projeto → quantidade necessária (com perda), antes de abater o que já saiu. */
  const necessidade = new Map<string, Map<string, number>>();

  for (const item of e.itens) {
    const projeto = projetoDoOrcamento.get(item.orcamentoId);
    if (!projeto || !item.contar) continue;
    const material = item.materialId ? materiais.get(item.materialId) : undefined;
    const paraRevisar = (motivo: ItemRevisar['motivo']) => {
      const sugestao = item.sugestaoMaterialId ? materiais.get(item.sugestaoMaterialId) : undefined;
      revisar.push({
        itemId: item.id, orcamentoId: item.orcamentoId, producaoId: projeto.producaoId, projeto: projeto.nome,
        nome: texto(item.nome), unidade: texto(item.unidade), quantidade: item.quantidade ?? null, motivo,
        sugestaoMaterialId: sugestao && !sugestao.catalogo ? sugestao.id : null,
      });
    };
    if (!material || material.catalogo) paraRevisar('sem_cadastro');
    else if (item.quantidade === null || !Number.isFinite(item.quantidade) || item.quantidade <= 0) paraRevisar('quantidade_invalida');
    else if (texto(item.unidade).toLowerCase() !== texto(material.unidade).toLowerCase()) paraRevisar('unidade_diferente');
    else {
      const perda = Number.isFinite(item.perda) ? Math.min(100, Math.max(0, item.perda)) : 0;
      const porProjeto = necessidade.get(material.id) ?? new Map<string, number>();
      porProjeto.set(projeto.producaoId, arredondar((porProjeto.get(projeto.producaoId) ?? 0) + item.quantidade * (1 + perda / 100)));
      necessidade.set(material.id, porProjeto);
    }
  }

  const nomeDoProjeto = new Map(projetos.map((p) => [p.producaoId, p.nome]));
  const porFornecedor = new Map<string | null, LinhaCompra[]>();
  const linhasDoProjeto = new Map<string, LinhaProjeto[]>(projetos.map((p) => [p.producaoId, []]));
  const reposicoes: LinhaReposicao[] = [];

  for (const m of e.materiais) {
    if (m.catalogo) continue;
    const saldo = Math.max(0, arredondar(e.saldos.get(m.id) ?? 0)); // saldo negativo herdado do v84 conta como zero
    const porProjeto = necessidade.get(m.id) ?? new Map<string, number>();
    let restante = saldo;
    let comprar = 0;
    let necessario = 0;
    const origem: LinhaCompra['projetos'] = [];
    for (const p of projetos) {
      const bruta = porProjeto.get(p.producaoId);
      if (bruta === undefined) continue;
      const jaRetirado = Math.min(bruta, Math.max(0, e.retirado.get(`${p.producaoId}|${m.id}`) ?? 0));
      const precisa = Math.max(0, arredondar(bruta - jaRetirado));
      const usado = Math.min(precisa, restante);
      restante = arredondar(restante - usado);
      const falta = arredondar(precisa - usado);
      linhasDoProjeto.get(p.producaoId)?.push({
        materialId: m.id, nome: m.nome, unidade: m.unidade, fornecedor: texto(m.fornecedor) || null,
        precisa: bruta, retirado: jaRetirado, saldo, doEstoque: usado, comprar: falta,
        custoEstimado: m.custoUnitario === null ? null : arredondar(falta * m.custoUnitario),
      });
      if (precisa <= 0) continue;
      comprar = arredondar(comprar + falta);
      necessario = arredondar(necessario + precisa);
      origem.push({ producaoId: p.producaoId, nome: nomeDoProjeto.get(p.producaoId) ?? '', quantidade: precisa });
    }
    const reposicao = Math.max(0, arredondar((m.estoqueMinimo ?? 0) - restante));
    if (reposicao > 0)
      reposicoes.push({
        materialId: m.id, nome: m.nome, unidade: m.unidade, fornecedor: texto(m.fornecedor) || null, saldo, estoqueMinimo: m.estoqueMinimo ?? 0, reposicao,
        custoEstimado: m.custoUnitario === null ? null : arredondar(reposicao * m.custoUnitario),
      });
    const total = arredondar(comprar + reposicao);
    if (total <= 0) continue;
    const fornecedor = texto(m.fornecedor) || null;
    const linhas = porFornecedor.get(fornecedor) ?? [];
    linhas.push({
      materialId: m.id, nome: m.nome, unidade: m.unidade, necessario, saldo, comprar, reposicao, projetos: origem,
      custoEstimado: m.custoUnitario === null ? null : arredondar(total * m.custoUnitario),
    });
    porFornecedor.set(fornecedor, linhas);
  }

  const grupos = [...porFornecedor.entries()]
    .map(([fornecedor, linhas]) => ({ fornecedor, linhas: linhas.sort((a, b) => ptBR.compare(a.nome, b.nome)) }))
    .sort((a, b) => (a.fornecedor === null ? 1 : b.fornecedor === null ? -1 : ptBR.compare(a.fornecedor, b.fornecedor)));
  const porNomeDoFornecedor = (a: string | null, b: string | null) => (a === null ? (b === null ? 0 : 1) : b === null ? -1 : ptBR.compare(a, b));
  const projetosDaLista: ProjetoCompra[] = projetos.map((p) => {
    const linhas = (linhasDoProjeto.get(p.producaoId) ?? []).sort((a, b) => porNomeDoFornecedor(a.fornecedor, b.fornecedor) || ptBR.compare(a.nome, b.nome));
    const custos = linhas.filter((l) => l.custoEstimado !== null);
    return {
      producaoId: p.producaoId, orcamentoId: p.orcamentoId, nome: p.nome, etapa: p.etapa, linhas,
      custoEstimado: custos.length ? arredondar(custos.reduce((t, l) => t + (l.custoEstimado ?? 0), 0)) : null,
    };
  });
  reposicoes.sort((a, b) => porNomeDoFornecedor(a.fornecedor, b.fornecedor) || ptBR.compare(a.nome, b.nome));
  return { grupos, revisar, projetos: projetosDaLista, reposicao: reposicoes };
}

/** A lista sem nenhum valor em reais (para o almoxarifado). */
export function semValores(l: ListaDeCompras): ListaDeCompras {
  return {
    grupos: l.grupos.map((g) => ({ ...g, linhas: g.linhas.map((x) => ({ ...x, custoEstimado: null })) })),
    revisar: l.revisar,
    projetos: l.projetos.map((p) => ({ ...p, custoEstimado: null, linhas: p.linhas.map((x) => ({ ...x, custoEstimado: null })) })),
    reposicao: l.reposicao.map((x) => ({ ...x, custoEstimado: null })),
  };
}

const numero = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 3 });

/** Mensagem pronta para o fornecedor (modelo fixo): sem custos e sem nomes de projeto. */
export function mensagemFixa(fornecedor: string | null, linhas: LinhaCompra[]): string {
  const itens = linhas.map((l) => `- ${l.nome}: ${numero(arredondar(l.comprar + l.reposicao))} ${l.unidade}`);
  return [
    fornecedor ? `Olá, ${fornecedor}! Tudo bem?` : 'Olá! Tudo bem?',
    'Preciso dos seguintes materiais:',
    ...itens,
    'Pode me confirmar o prazo de entrega e o preço, por favor?',
    'Obrigado!',
  ].join('\n');
}

const semAcento = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Palavras de um nome, sem acento nem maiúscula e com o plural simples cortado ("dobradiças" = "dobradica"). */
const palavras = (t: string) =>
  new Set(
    semAcento(t)
      .split(/[^a-z0-9]+/)
      .filter(Boolean)
      .map((p) => (p.length > 3 && p.endsWith('s') ? p.slice(0, -1) : p)),
  );

/**
 * Os materiais que vale mostrar à IA: para cada item, os `porItem` mais parecidos pelo nome (palavras em
 * comum, com um pequeno bônus para a mesma unidade), até `maximo` no total. Mandar o estoque inteiro deixa
 * o pedido enorme, lento e menos preciso. Item sem nenhuma palavra em comum não leva material nenhum.
 */
export function candidatos<M extends { id: string; nome: string; unidade: string }>(
  itens: { nome: string; unidade: string }[],
  materiais: M[],
  porItem = 25,
  maximo = 120,
): M[] {
  // A unidade conta como palavra do material: quem digita "chapa branca 18" não escreve "chapa" no nome do MDF.
  const dosMateriais = materiais.map((m) => ({ m, palavras: palavras(`${m.nome} ${m.unidade}`), unidade: semAcento(m.unidade).trim() }));
  const escolhidos = new Map<string, M>();
  for (const item of itens) {
    const doItem = palavras(item.nome);
    const unidade = semAcento(item.unidade).trim();
    const pontuados = dosMateriais
      .map(({ m, palavras: pm, unidade: um }) => {
        let comuns = 0;
        let comunsDeTexto = 0;
        for (const p of doItem)
          if (pm.has(p)) {
            comuns++;
            if (!/^\d+$/.test(p)) comunsDeTexto++;
          }
        // Só número em comum ("18") não basta: tem de haver pelo menos uma palavra em comum.
        return { m, ponto: comunsDeTexto === 0 ? 0 : comuns + (unidade && unidade === um ? 0.5 : 0) };
      })
      .filter((x) => x.ponto > 0)
      .sort((a, b) => b.ponto - a.ponto || a.m.nome.localeCompare(b.m.nome, 'pt-BR'))
      .slice(0, porItem);
    for (const { m } of pontuados) {
      if (escolhidos.size >= maximo) return [...escolhidos.values()];
      escolhidos.set(m.id, m);
    }
  }
  return [...escolhidos.values()];
}
