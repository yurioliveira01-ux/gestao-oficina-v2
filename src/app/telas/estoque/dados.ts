// Dados do estoque para as telas: materiais, saldos e movimentações.

import { useMemo, useSyncExternalStore } from 'react';
import type { Registro } from '../../../shared/tabelas';
import { camposVisiveis } from '../../../shared/permissoes';
import { useTabela } from '../../dados';
import { useUsuario } from '../../sessao';
import { normalizarBusca } from '../../componentes/Registro';
import { estoqueBaixo, formatarQuantidade, rotuloGrupo, saldos } from '../../../regras/estoque';

export function useEstoque() {
  const materiais = useTabela('materiais');
  const movimentacoes = useTabela('movimentacoes');
  const saldo = useMemo(() => saldos(movimentacoes.lista), [movimentacoes.lista]);
  const doEstoque = useMemo(() => materiais.lista.filter((m) => !m.catalogo), [materiais.lista]);
  const catalogo = useMemo(() => materiais.lista.filter((m) => m.catalogo), [materiais.lista]);
  const porId = useMemo(() => new Map(materiais.lista.map((m) => [m.id, m])), [materiais.lista]);
  return {
    materiais,
    movimentacoes,
    doEstoque,
    catalogo,
    saldoDe: (id: string) => saldo.get(id) ?? 0,
    baixo: (m: Registro) => estoqueBaixo(m, saldo.get(m.id) ?? 0),
    material: (id: unknown) => porId.get(String(id ?? '')),
    carregado: materiais.carregada && movimentacoes.carregada,
  };
}

export type Estoque = ReturnType<typeof useEstoque>;

/** Busca por vários termos (todos precisam aparecer), sem acento e sem diferença de maiúsculas. */
export function buscaMaterial(m: Registro, termos: string) {
  const alvo = normalizarBusca([m.nome, m.tipo, m.fornecedor, m.descricao, rotuloGrupo(m)].filter(Boolean).join(' '));
  return normalizarBusca(termos)
    .split(/\s+/)
    .filter(Boolean)
    .every((t) => alvo.includes(t));
}

export const qtd = (v: number, unidade?: unknown) => `${formatarQuantidade(v)}${unidade ? ` ${String(unidade)}` : ''}`;

/** Campos que o perfil vê numa tabela (para não mostrar campo de valor a quem não vê valores). */
export function useCamposVisiveis(tabela: 'materiais' | 'movimentacoes', campos: string[]) {
  const u = useUsuario();
  const visiveis = new Set(camposVisiveis(u.perfil, tabela));
  return campos.filter((c) => visiveis.has(c));
}

/**
 * Reduz a foto da nota antes de enviar (lado maior até 1600 px, JPEG): uma foto de 4 MB vira ~300 KB,
 * o que faz diferença no 4G da oficina. Se o navegador não conseguir ler a imagem, envia o original.
 */
export async function prepararFoto(arquivo: File): Promise<Blob> {
  if (!arquivo.type.startsWith('image/') || arquivo.size < 400_000) return arquivo;
  try {
    const imagem = await createImageBitmap(arquivo);
    const escala = Math.min(1, 1600 / Math.max(imagem.width, imagem.height));
    const largura = Math.round(imagem.width * escala);
    const altura = Math.round(imagem.height * escala);
    const tela = document.createElement('canvas');
    tela.width = largura;
    tela.height = altura;
    tela.getContext('2d')!.drawImage(imagem, 0, 0, largura, altura);
    imagem.close();
    const reduzida = await new Promise<Blob | null>((ok) => tela.toBlob(ok, 'image/jpeg', 0.82));
    return reduzida && reduzida.size < arquivo.size ? reduzida : arquivo;
  } catch {
    return arquivo;
  }
}

const assinarHash = (f: () => void) => {
  window.addEventListener('hashchange', f);
  return () => window.removeEventListener('hashchange', f);
};

/** Parâmetros da rota atual (#/tela?chave=valor), atualizados quando o endereço muda. */
export function useConsulta(): URLSearchParams {
  const texto = useSyncExternalStore(assinarHash, () => location.hash.split('?')[1] ?? '');
  return useMemo(() => new URLSearchParams(texto), [texto]);
}

export function irPara(tela: string, consulta: Record<string, string | null | undefined> = {}) {
  const q = new URLSearchParams(Object.entries(consulta).filter((x): x is [string, string] => Boolean(x[1]))).toString();
  location.hash = `/${tela}${q ? `?${q}` : ''}`;
}
