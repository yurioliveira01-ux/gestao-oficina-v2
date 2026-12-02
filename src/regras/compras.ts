// Lista de compras: o que falta comprar para os projetos em "Projeto executivo" e "Compra de materiais",
// por fornecedor. Função pura (sem banco): o Worker carrega os dados e chama calcularCompras.
//
// Regras: necessidade = quantidade × (1 + perda/100), menos o que já saiu do estoque para o projeto;
// o saldo (nunca abaixo de zero) é reservado por ordem de projeto; o estoque mínimo gera reposição;
// item sem cadastro, de catálogo, com unidade diferente ou sem quantidade positiva vai para "Revisar".

import { categoriaDoMaterial, CATEGORIAS_MATERIAL, type CategoriaMaterial } from './categorias';

export interface ProjetoEntrada {
  producaoId: string;
  orcamentoId: string;
  nome: string;
  etapa: string;
  /** Chave de reserva já montada (texto comparável): quem vem antes reserva o estoque primeiro. */
  ordem: string;
  /** Última conferência da lista deste projeto (quem, quando e a assinatura da lista naquele momento). */
  conferida?: { por: string; em: string; assinatura: string } | null;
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
  /** Tipo do cadastro (mdf, fita_de_borda, ferragens, puxadores, insumos…): decide o fornecedor. */
  tipo?: string | null;
  /** Categoria escolhida no cadastro (vale sobre o palpite pelo tipo e pelo nome). */
  categoria?: string | null;
}

/** Ajuste manual da lista de compras de UM projeto (feito por uma pessoa; não mexe no orçamento nem no preço). */
export type AcaoDeAjuste = 'quantidade' | 'trocar' | 'adicionar' | 'remover';
export interface AjusteEntrada {
  id: string;
  producaoId: string;
  /** O material da linha ajustada (em "adicionar", o material que entra na lista). */
  materialId: string;
  acao: AcaoDeAjuste;
  /** Em "trocar": o material que passa a ser comprado no lugar de `materialId`. */
  materialNovoId: string | null;
  /** Em "quantidade" e "adicionar": a quantidade a comprar escolhida (0 = não comprar). */
  quantidade: number | null;
}

export interface EntradaCompras {
  /** Ajustes manuais por projeto (opcional). */
  ajustes?: AjusteEntrada[];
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
  grupo: GrupoDeCompra;
  /** Total que o projeto precisa (quantidade × (1 + perda/100)). */
  precisa: number;
  /** O que já saiu do estoque para este projeto. */
  retirado: number;
  /** Quanto tem em estoque agora (nunca abaixo de zero), para conferir. */
  saldo: number;
  /** Quanto deste saldo fica reservado para este projeto (na ordem de reserva). */
  doEstoque: number;
  /** O que falta comprar para este projeto (já com o ajuste manual, se houver). */
  comprar: number;
  /** O que o cálculo automático mandaria comprar (para comparar com o ajuste). */
  comprarAutomatico: number;
  /** Ajuste manual desta linha (quantidade, remover, adicionar ou trocar); nulo quando é automática. */
  ajuste: { id: string; acao: AcaoDeAjuste; deMaterial?: { id: string; nome: string } } | null;
  /** Quando o material entrou no lugar de outro (ajuste "trocar"). */
  trocadoDe: { id: string; nome: string; ajusteId: string } | null;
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
  /** Identifica a lista como está agora (o que precisa, o que falta e os itens sem material). Muda quando ela muda. */
  assinatura: string;
  /** Última conferência; `vigente` só enquanto a lista continua como era (mesma assinatura). */
  conferencia: { por: string; em: string; vigente: boolean } | null;
}

/** Reposição do estoque mínimo: não é de nenhum projeto. */
export interface LinhaReposicao {
  materialId: string;
  nome: string;
  unidade: string;
  fornecedor: string | null;
  grupo: GrupoDeCompra;
  saldo: number;
  estoqueMinimo: number;
  reposicao: number;
  custoEstimado: number | null;
}

export interface ListaDeCompras {
  /** Compra junta: tudo de todos os projetos mais a reposição, por fornecedor. */
  grupos: { fornecedor: string | null; /** MDF e fita de borda: compra sem fornecedor definido. */ categoria?: 'mdf' | 'fita_de_borda'; linhas: LinhaCompra[] }[];
  revisar: ItemRevisar[];
  /** A lista de cada projeto, na ordem de reserva do estoque. */
  projetos: ProjetoCompra[];
  reposicao: LinhaReposicao[];
}

/** Mesmo arredondamento de saldos em estoque.ts: sem resíduos como 0,30000000000000004. */
const arredondar = (n: number) => Math.round(n * 1e9) / 1e9;
const texto = (s: string | null | undefined) => (s ?? '').trim();
const ptBR = new Intl.Collator('pt-BR');

export type GrupoDeCompra = CategoriaMaterial;

/** Resumo curto e estável de um texto (FNV-1a de 32 bits duas vezes): serve só para saber se a lista mudou. */
function resumo(texto: string) {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < texto.length; i++) {
    a = Math.imul(a ^ texto.charCodeAt(i), 0x01000193) >>> 0;
    b = Math.imul(b ^ texto.charCodeAt(i), 0x85ebca6b) >>> 0;
  }
  return a.toString(16).padStart(8, '0') + b.toString(16).padStart(8, '0');
}

const FORNECEDOR_FERRAGENS = 'HD Ferragens';
const FORNECEDOR_PUXADORES = 'Italyline';
const FORNECEDOR_LED = 'Mercado Livre'; // LED e acessórios de LED; também recebe o que é de "outros" sem fornecedor no cadastro

/**
 * Quem vende cada material, pela regra da oficina (vale sobre o fornecedor do cadastro):
 * LED e acessórios de LED → Mercado Livre; puxadores (nome "puxador" ou código IL) → Italyline;
 * MDF e fita de borda → sem fornecedor; ferragens → HD Ferragens. "Outros" fica com o fornecedor cadastrado ou, sem ele, Mercado Livre.
 * A ordem importa: LED vence puxador, que vence ferragens. Ferramenta para puxador (fresa, gabarito) não é puxador.
 */
export function fornecedorDeCompra(m: { nome: string; tipo?: string | null; fornecedor?: string | null; categoria?: string | null; catalogo?: boolean | null }): { fornecedor: string | null; grupo: GrupoDeCompra } {
  const escolhida = (CATEGORIAS_MATERIAL as readonly string[]).includes(m.categoria ?? '') ? (m.categoria as CategoriaMaterial) : null;
  const grupo = escolhida ?? categoriaDoMaterial(m);
  if (grupo === 'led') return { fornecedor: FORNECEDOR_LED, grupo };
  if (grupo === 'puxadores') return { fornecedor: FORNECEDOR_PUXADORES, grupo };
  if (grupo === 'ferragens') return { fornecedor: FORNECEDOR_FERRAGENS, grupo };
  if (grupo === 'mdf' || grupo === 'fita_de_borda') return { fornecedor: null, grupo }; // sem fornecedor definido
  // Outros: o fornecedor do cadastro, se houver; senão, Mercado Livre.
  return { fornecedor: texto(m.fornecedor) || FORNECEDOR_LED, grupo };
}

const SEM_FORNECEDOR_DEFINIDO: readonly GrupoDeCompra[] = ['mdf', 'fita_de_borda'];
const ordemSemFornecedor = (g: GrupoDeCompra) => (g === 'mdf' ? 2 : g === 'fita_de_borda' ? 3 : 1);

/** Ordem de exibição: fornecedores em ordem alfabética; sem fornecedor depois, e por último MDF e fita de borda. */
const compararFornecedor = (a: { fornecedor: string | null; grupo: GrupoDeCompra }, b: { fornecedor: string | null; grupo: GrupoDeCompra }) => {
  if (a.fornecedor !== null && b.fornecedor !== null) return ptBR.compare(a.fornecedor, b.fornecedor);
  if (a.fornecedor !== null) return -1;
  if (b.fornecedor !== null) return 1;
  return ordemSemFornecedor(a.grupo) - ordemSemFornecedor(b.grupo);
};

export function calcularCompras(e: EntradaCompras): ListaDeCompras {
  const materiais = new Map(e.materiais.map((m) => [m.id, m]));
  const projetos = [...e.projetos].sort((a, b) => a.ordem.localeCompare(b.ordem) || a.producaoId.localeCompare(b.producaoId));
  // Cada orçamento pertence ao primeiro projeto (pela ordem) ligado a ele, para não contar o mesmo item duas vezes.
  const projetoDoOrcamento = new Map<string, ProjetoEntrada>();
  for (const p of projetos) if (!projetoDoOrcamento.has(p.orcamentoId)) projetoDoOrcamento.set(p.orcamentoId, p);

  // Ajustes manuais: só valem para projeto que está na lista e material comum (não do catálogo) que existe.
  const projetoNaLista = new Set(projetos.map((p) => p.producaoId));
  const comum = (id: string | null | undefined) => (id ? materiais.get(id) : undefined);
  const ajustesValidos = (e.ajustes ?? []).filter((a) => projetoNaLista.has(a.producaoId) && comum(a.materialId) && !comum(a.materialId)!.catalogo);
  const trocas = new Map<string, { id: string; novo: string; de: string }>();
  const deLinha = new Map<string, AjusteEntrada>(); // quantidade / remover / adicionar, por projeto|material
  for (const a of ajustesValidos) {
    const chave = `${a.producaoId}|${a.materialId}`;
    if (a.acao === 'trocar') {
      const novo = comum(a.materialNovoId);
      if (novo && !novo.catalogo && novo.id !== a.materialId) trocas.set(chave, { id: a.id, novo: novo.id, de: a.materialId });
    } else deLinha.set(chave, a);
  }
  /** `${projeto}|${material novo}` → de qual material saiu e qual ajuste fez a troca. */
  const trocadoDe = new Map<string, { id: string; de: string }>();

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
      // Ajuste "trocar": a necessidade deste projeto vai para o outro material.
      const troca = trocas.get(`${projeto.producaoId}|${material.id}`);
      const destino = troca ? materiais.get(troca.novo)! : material;
      if (troca) trocadoDe.set(`${projeto.producaoId}|${destino.id}`, { id: troca.id, de: material.id });
      const porProjeto = necessidade.get(destino.id) ?? new Map<string, number>();
      porProjeto.set(projeto.producaoId, arredondar((porProjeto.get(projeto.producaoId) ?? 0) + item.quantidade * (1 + perda / 100)));
      necessidade.set(destino.id, porProjeto);
    }
  }

  const nomeDoProjeto = new Map(projetos.map((p) => [p.producaoId, p.nome]));
  const porFornecedor = new Map<string, { fornecedor: string | null; grupo: GrupoDeCompra; linhas: LinhaCompra[] }>();
  const linhasDoProjeto = new Map<string, LinhaProjeto[]>(projetos.map((p) => [p.producaoId, []]));
  const reposicoes: LinhaReposicao[] = [];

  for (const m of e.materiais) {
    if (m.catalogo) continue;
    const saldo = Math.max(0, arredondar(e.saldos.get(m.id) ?? 0)); // saldo negativo herdado do v84 conta como zero
    const { fornecedor, grupo } = fornecedorDeCompra(m);
    const porProjeto = necessidade.get(m.id) ?? new Map<string, number>();
    let restante = saldo;
    let comprar = 0;
    let necessario = 0;
    const origem: LinhaCompra['projetos'] = [];
    for (const p of projetos) {
      const chaveLinha = `${p.producaoId}|${m.id}`;
      const manual = deLinha.get(chaveLinha);
      const bruta = porProjeto.get(p.producaoId);
      if (bruta === undefined) {
        // Material que não está no orçamento deste projeto, mas foi adicionado à mão: entra na lista com a quantidade escolhida.
        if (manual?.acao === 'adicionar' && manual.quantidade !== null && manual.quantidade >= 0) {
          const qtd = arredondar(manual.quantidade);
          linhasDoProjeto.get(p.producaoId)?.push({
            materialId: m.id, nome: m.nome, unidade: m.unidade, fornecedor, grupo,
            precisa: qtd, retirado: 0, saldo, doEstoque: 0, comprar: qtd, comprarAutomatico: 0,
            ajuste: { id: manual.id, acao: 'adicionar' }, trocadoDe: null,
            custoEstimado: m.custoUnitario === null ? null : arredondar(qtd * m.custoUnitario),
          });
          if (qtd > 0) {
            comprar = arredondar(comprar + qtd);
            necessario = arredondar(necessario + qtd);
            origem.push({ producaoId: p.producaoId, nome: nomeDoProjeto.get(p.producaoId) ?? '', quantidade: qtd });
          }
        }
        continue;
      }
      const jaRetirado = Math.min(bruta, Math.max(0, e.retirado.get(`${p.producaoId}|${m.id}`) ?? 0));
      const precisa = Math.max(0, arredondar(bruta - jaRetirado));
      const usado = Math.min(precisa, restante);
      restante = arredondar(restante - usado);
      const falta = arredondar(precisa - usado);
      // Ajuste manual da quantidade a comprar (o estoque reservado para o projeto continua o do cálculo automático).
      const deTroca = trocadoDe.get(chaveLinha);
      const trocadoDeMaterial = deTroca ? { id: deTroca.de, nome: materiais.get(deTroca.de)?.nome ?? '', ajusteId: deTroca.id } : null;
      let compraFinal = falta;
      let ajuste: LinhaProjeto['ajuste'] = deTroca && trocadoDeMaterial ? { id: deTroca.id, acao: 'trocar', deMaterial: { id: trocadoDeMaterial.id, nome: trocadoDeMaterial.nome } } : null;
      if (manual && (manual.acao === 'remover' || (manual.quantidade !== null && manual.quantidade >= 0))) {
        compraFinal = manual.acao === 'remover' ? 0 : arredondar(manual.quantidade ?? 0);
        ajuste = { id: manual.id, acao: manual.acao === 'adicionar' ? 'quantidade' : manual.acao };
      }
      linhasDoProjeto.get(p.producaoId)?.push({
        materialId: m.id, nome: m.nome, unidade: m.unidade, fornecedor, grupo,
        precisa: bruta, retirado: jaRetirado, saldo, doEstoque: usado, comprar: compraFinal, comprarAutomatico: falta,
        ajuste, trocadoDe: trocadoDeMaterial,
        custoEstimado: m.custoUnitario === null ? null : arredondar(compraFinal * m.custoUnitario),
      });
      if (precisa <= 0 && compraFinal <= 0) continue;
      comprar = arredondar(comprar + compraFinal);
      necessario = arredondar(necessario + precisa);
      origem.push({ producaoId: p.producaoId, nome: nomeDoProjeto.get(p.producaoId) ?? '', quantidade: precisa });
    }
    // MDF e fita de borda são comprados por demanda do projeto: não têm reposição de estoque mínimo.
    const reposicao = SEM_FORNECEDOR_DEFINIDO.includes(grupo) ? 0 : Math.max(0, arredondar((m.estoqueMinimo ?? 0) - restante));
    if (reposicao > 0)
      reposicoes.push({
        materialId: m.id, nome: m.nome, unidade: m.unidade, fornecedor, grupo, saldo, estoqueMinimo: m.estoqueMinimo ?? 0, reposicao,
        custoEstimado: m.custoUnitario === null ? null : arredondar(reposicao * m.custoUnitario),
      });
    const total = arredondar(comprar + reposicao);
    if (total <= 0) continue;
    const chave = `${fornecedor ?? ''}|${fornecedor === null && SEM_FORNECEDOR_DEFINIDO.includes(grupo) ? grupo : ''}`;
    const entradaDoGrupo = porFornecedor.get(chave) ?? { fornecedor, grupo, linhas: [] };
    const linhas = entradaDoGrupo.linhas;
    linhas.push({
      materialId: m.id, nome: m.nome, unidade: m.unidade, necessario, saldo, comprar, reposicao, projetos: origem,
      custoEstimado: m.custoUnitario === null ? null : arredondar(total * m.custoUnitario),
    });
    porFornecedor.set(chave, entradaDoGrupo);
  }

  const grupos = [...porFornecedor.values()]
    .sort(compararFornecedor)
    .map(({ fornecedor, grupo, linhas }) => ({ fornecedor, ...(fornecedor === null && (grupo === 'mdf' || grupo === 'fita_de_borda') ? { categoria: grupo } : {}), linhas: linhas.sort((a, b) => ptBR.compare(a.nome, b.nome)) }));
  const projetosDaLista: ProjetoCompra[] = projetos.map((p) => {
    const linhas = (linhasDoProjeto.get(p.producaoId) ?? []).sort((a, b) => compararFornecedor(a, b) || ptBR.compare(a.nome, b.nome));
    const custos = linhas.filter((l) => l.custoEstimado !== null);
    // A assinatura só leva em conta o que a conferência confere (quantidades e itens sem material): nem custo, nem nome do projeto.
    const pendentes = revisar.filter((r) => r.producaoId === p.producaoId).map((r) => `${r.itemId}:${r.motivo}`).sort();
    const assinatura = resumo([...linhas.map((l) => `${l.materialId}:${l.precisa}:${l.retirado}:${l.doEstoque}:${l.comprar}:${l.ajuste?.acao ?? ''}`).sort(), '|', ...pendentes].join(';'));
    return {
      producaoId: p.producaoId, orcamentoId: p.orcamentoId, nome: p.nome, etapa: p.etapa, linhas,
      custoEstimado: custos.length ? arredondar(custos.reduce((t, l) => t + (l.custoEstimado ?? 0), 0)) : null,
      assinatura,
      conferencia: p.conferida ? { por: p.conferida.por, em: p.conferida.em, vigente: p.conferida.assinatura === assinatura } : null,
    };
  });
  reposicoes.sort((a, b) => compararFornecedor(a, b) || ptBR.compare(a.nome, b.nome));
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
