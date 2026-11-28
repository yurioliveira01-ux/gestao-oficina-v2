// Gráficos do painel em SVG próprio (sem biblioteca): velas, colunas (agrupadas ou empilhadas) e linhas.
//
// Regras seguidas (guia de visualização de dados):
// - um eixo só por gráfico, com marcas de escala "redondas" e grade em linha fina e sólida;
// - barras de até 24 px, cantos de 4 px só na ponta (a base é reta), 2 px de folga entre segmentos;
// - linhas de 2 px, pontos de 8 px com anel da cor do fundo;
// - cores pela posição fixa da série (a mesma equipe tem sempre a mesma cor), texto sempre nas cores de texto;
// - legenda sempre que há mais de uma série; dica ao passar o dedo/mouse (ou com as setas do teclado) que mostra
//   todas as séries do mês; e "Ver tabela" em todo gráfico, com todos os números (a dica nunca é o único caminho).

import { useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';

/** Cor de uma série: posição fixa 1–8 da paleta, ou null para o cinza de "sem equipe". */
export const corDaSerie = (posicao: number | null) => (posicao ? `var(--serie-${posicao})` : 'var(--serie-outros)');

const inteiro = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 0 });
const curto = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

/** Escala com 4 ou 5 marcas "redondas" (1, 2, 2,5 ou 5 × 10ⁿ). */
export function escala(min: number, max: number, opcoes: { incluirZero?: boolean; inteira?: boolean; marcas?: number } = {}) {
  const { incluirZero = true, inteira = false, marcas = 4 } = opcoes;
  let lo = incluirZero ? Math.min(0, min) : min;
  let hi = incluirZero ? Math.max(0, max) : max;
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) [lo, hi] = [0, 1];
  if (hi - lo < 1e-9) {
    const folga = Math.max(1, Math.abs(hi) * 0.1);
    [lo, hi] = incluirZero && lo === 0 ? [0, hi + folga] : [lo - folga, hi + folga];
  }
  const bruto = (hi - lo) / marcas;
  const potencia = 10 ** Math.floor(Math.log10(bruto));
  let passo = [1, 2, 2.5, 5, 10].map((m) => m * potencia).find((p) => p >= bruto - 1e-12)!;
  if (inteira) passo = Math.max(1, Math.ceil(passo));
  const inicio = Math.floor(lo / passo + 1e-9) * passo;
  const fim = Math.ceil(hi / passo - 1e-9) * passo;
  const ticks: number[] = [];
  for (let v = inicio; v <= fim + passo / 2; v += passo) ticks.push(Number(v.toFixed(10)));
  return { inicio, fim, ticks };
}

/** Rótulos do eixo em reais: por extenso abaixo de R$ 10 mil; compactos (mil, mi) a partir disso, um estilo por eixo. */
export function rotuloReais(ticks: number[]) {
  const maior = Math.max(...ticks.map(Math.abs));
  return (v: number) => {
    if (v === 0) return 'R$ 0';
    if (maior >= 1e6) return `R$ ${curto.format(v / 1e6)} mi`;
    if (maior >= 1e4) return `R$ ${curto.format(v / 1e3)} mil`;
    return `R$ ${inteiro.format(v)}`;
  };
}

/** Valor curto para legendas e rótulos diretos: R$ 850, R$ 12,5 mil, R$ 1,2 mi. */
export const reaisCurto = (v: number | null | undefined) => {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e6) return `R$ ${curto.format(v / 1e6)} mi`;
  if (a >= 1e3) return `R$ ${curto.format(v / 1e3)} mil`;
  return `R$ ${inteiro.format(v)}`;
};

function useLargura() {
  const ref = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setLargura(el.clientWidth);
    const observador = new ResizeObserver(([e]) => e && setLargura(Math.round(e.contentRect.width)));
    observador.observe(el);
    return () => observador.disconnect();
  }, []);
  return [ref, largura] as const;
}

// ---------------------------------------------------------------- moldura comum

export interface Categoria {
  chave: string;
  rotulo: string;
}

export interface LinhaDica {
  cor: string;
  nome: string;
  valor: string;
}

const ALTURA = 240;
const ROTULOS_X = 26;
const TOPO = 10;

interface Plano {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  banda: number;
  centro: (i: number) => number;
  y: (v: number) => number;
}

/**
 * Moldura: eixo y com grade, rótulos dos meses, faixa do mês ativo, dica e teclado.
 * `desenhar` recebe o plano (posições) e o índice ativo.
 */
function Moldura({
  categorias,
  dominio,
  rotuloEixo,
  descricao,
  dica,
  desenhar,
  direita = 12,
}: {
  categorias: Categoria[];
  dominio: { inicio: number; fim: number; ticks: number[] };
  rotuloEixo: (v: number) => string;
  descricao: string;
  dica: (i: number) => { titulo: string; linhas: LinhaDica[]; rodape?: string } | null;
  desenhar: (p: Plano, ativo: number | null) => ReactNode;
  direita?: number;
}) {
  const [ref, largura] = useLargura();
  const [ativo, setAtivo] = useState<number | null>(null);
  const esquerda = Math.max(...dominio.ticks.map((t) => rotuloEixo(t).length)) * 6.6 + 10;
  const x0 = esquerda;
  const x1 = Math.max(x0 + 60, largura - direita);
  const y0 = TOPO;
  const y1 = ALTURA - ROTULOS_X;
  const banda = (x1 - x0) / categorias.length;
  const y = (v: number) => y1 - ((v - dominio.inicio) / (dominio.fim - dominio.inicio || 1)) * (y1 - y0);
  const plano: Plano = { x0, x1, y0, y1, banda, centro: (i) => x0 + banda * (i + 0.5), y };
  const pulo = banda < 26 ? 2 : 1;
  const indiceEm = (e: PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.floor((e.clientX - r.left - x0) / banda);
    return i >= 0 && i < categorias.length ? i : null;
  };
  const teclado = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return;
    e.preventDefault();
    const n = categorias.length;
    setAtivo((a) => (e.key === 'Home' ? 0 : e.key === 'End' ? n - 1 : a === null ? 0 : (a + (e.key === 'ArrowRight' ? 1 : -1) + n) % n));
  };
  const conteudo = ativo !== null ? dica(ativo) : null;
  const xDica = ativo !== null ? plano.centro(ativo) : 0;
  const larguraDica = 230;
  const esquerdaDica = xDica + banda / 2 + 8 + larguraDica > largura ? Math.max(0, xDica - banda / 2 - 8 - larguraDica) : xDica + banda / 2 + 8;
  return (
    <div
      ref={ref}
      className="grafico"
      tabIndex={0}
      role="group"
      aria-label={`${descricao}. Use as setas para ver cada mês; a tabela tem todos os números.`}
      onKeyDown={teclado}
      onFocus={() => setAtivo((a) => a ?? categorias.length - 1)}
      onBlur={() => setAtivo(null)}
    >
      {largura > 0 && (
        <svg width={largura} height={ALTURA} onPointerMove={(e) => setAtivo(indiceEm(e))} onPointerLeave={() => setAtivo(null)} aria-hidden="true">
          {ativo !== null && <rect className="faixa-ativa" x={x0 + banda * ativo} y={y0} width={banda} height={y1 - y0} />}
          {dominio.ticks.map((t) => (
            <g key={t}>
              <line className={t === 0 ? 'eixo-zero' : 'grade'} x1={x0} x2={x1} y1={Math.round(y(t)) + 0.5} y2={Math.round(y(t)) + 0.5} />
              <text className="marca-y" x={x0 - 8} y={y(t)} dy="0.32em" textAnchor="end">
                {rotuloEixo(t)}
              </text>
            </g>
          ))}
          {categorias.map((c, i) =>
            i % pulo === 0 || i === ativo ? (
              <text key={c.chave} className="marca-x" x={plano.centro(i)} y={ALTURA - 8} textAnchor="middle">
                {c.rotulo}
              </text>
            ) : null,
          )}
          {desenhar(plano, ativo)}
        </svg>
      )}
      {conteudo && (
        <div className="dica" style={{ left: esquerdaDica, width: larguraDica }} role="status">
          <strong className="dica-titulo">{conteudo.titulo}</strong>
          {conteudo.linhas.map((l) => (
            <div key={l.nome} className="dica-linha">
              <span className="dica-chave" style={{ background: l.cor }} aria-hidden="true" />
              <strong>{l.valor}</strong>
              <span>{l.nome}</span>
            </div>
          ))}
          {conteudo.rodape && <span className="dica-rodape">{conteudo.rodape}</span>}
        </div>
      )}
    </div>
  );
}

/** Retângulo com os dois cantos de cima arredondados (a base fica reta, no eixo). */
function pontaArredondada(x: number, topo: number, largura: number, base: number, raio = 4) {
  const r = Math.max(0, Math.min(raio, largura / 2, base - topo));
  return `M${x},${base}V${topo + r}Q${x},${topo} ${x + r},${topo}H${x + largura - r}Q${x + largura},${topo} ${x + largura},${topo + r}V${base}Z`;
}

// ---------------------------------------------------------------- colunas

export interface SerieGrafico {
  id: string;
  nome: string;
  cor: string;
  valores: (number | null)[];
}

/** Colunas por mês: agrupadas (uma ao lado da outra) ou empilhadas (o total do mês é a altura da pilha). */
export function GraficoColunas({
  categorias,
  series,
  empilhado = false,
  formato,
  rotuloEixo,
  inteira = false,
  descricao,
  rodapeDica,
}: {
  categorias: Categoria[];
  series: SerieGrafico[];
  empilhado?: boolean;
  formato: (v: number) => string;
  rotuloEixo?: (ticks: number[]) => (v: number) => string;
  inteira?: boolean;
  descricao: string;
  rodapeDica?: (i: number) => string | undefined;
}) {
  const valor = (s: SerieGrafico, i: number) => Math.max(0, s.valores[i] ?? 0);
  const maximo = Math.max(
    0,
    ...categorias.map((_, i) => (empilhado ? series.reduce((t, s) => t + valor(s, i), 0) : Math.max(0, ...series.map((s) => valor(s, i))))),
  );
  const dominio = escala(0, maximo, { inteira });
  const rotulo = (rotuloEixo ?? ((_t: number[]) => (v: number) => (inteira ? inteiro.format(v) : curto.format(v))))(dominio.ticks);
  return (
    <Moldura
      categorias={categorias}
      dominio={dominio}
      rotuloEixo={rotulo}
      descricao={descricao}
      dica={(i) => {
        if (series.every((s) => s.valores[i] === null)) return null;
        const total = series.reduce((t, s) => t + valor(s, i), 0);
        return {
          titulo: categorias[i]!.rotulo,
          // Na pilha, a dica lista de cima para baixo, na mesma ordem em que os blocos aparecem.
          linhas: (empilhado ? [...series].reverse() : series).map((s) => ({ cor: s.cor, nome: s.nome, valor: s.valores[i] === null ? '—' : formato(valor(s, i)) })),
          rodape: [empilhado && series.length > 1 ? `Total: ${formato(total)}` : '', rodapeDica?.(i) ?? ''].filter(Boolean).join(' · ') || undefined,
        };
      }}
      desenhar={(p) =>
        categorias.map((c, i) => {
          if (empilhado) {
            const largura = Math.min(24, p.banda * 0.6);
            const x = p.centro(i) - largura / 2;
            const visiveis = series.filter((s) => valor(s, i) > 0);
            let acumulado = 0;
            return (
              <g key={c.chave}>
                {visiveis.map((s, k) => {
                  const base = p.y(acumulado);
                  acumulado += valor(s, i);
                  const topo = p.y(acumulado);
                  // 2 px de folga (cor do fundo) entre um bloco e o de baixo.
                  const baseComFolga = base - (k > 0 ? 2 : 0);
                  if (baseComFolga - topo < 0.5) return null;
                  const ultimo = k === visiveis.length - 1;
                  return ultimo ? (
                    <path key={s.id} d={pontaArredondada(x, topo, largura, baseComFolga)} fill={s.cor} />
                  ) : (
                    <rect key={s.id} x={x} y={topo} width={largura} height={baseComFolga - topo} fill={s.cor} />
                  );
                })}
              </g>
            );
          }
          const n = series.length;
          const largura = Math.max(2, Math.min(24, (p.banda * 0.72 - (n - 1) * 2) / n));
          const grupo = n * largura + (n - 1) * 2;
          return (
            <g key={c.chave}>
              {series.map((s, k) => {
                const v = valor(s, i);
                if (v <= 0) return null;
                const x = p.centro(i) - grupo / 2 + k * (largura + 2);
                return <path key={s.id} d={pontaArredondada(x, p.y(v), largura, p.y(0))} fill={s.cor} />;
              })}
            </g>
          );
        })
      }
    />
  );
}

// ---------------------------------------------------------------- linhas

/** Linhas por mês (mesma unidade, um eixo só), com ponto em cada mês e rótulo no fim de cada linha quando cabe. */
export function GraficoLinhas({
  categorias,
  series,
  formato,
  rotuloEixo,
  descricao,
  rodapeDica,
}: {
  categorias: Categoria[];
  series: SerieGrafico[];
  formato: (v: number) => string;
  rotuloEixo: (ticks: number[]) => (v: number) => string;
  descricao: string;
  rodapeDica?: (i: number) => string | undefined;
}) {
  const todos = series.flatMap((s) => s.valores).filter((v): v is number => v !== null && Number.isFinite(v));
  const dominio = escala(Math.min(0, ...todos), Math.max(0, ...todos));
  const rotulo = rotuloEixo(dominio.ticks);
  const ultimo = (s: SerieGrafico) => {
    for (let i = s.valores.length - 1; i >= 0; i--) if (s.valores[i] !== null) return i;
    return -1;
  };
  return (
    <Moldura
      categorias={categorias}
      dominio={dominio}
      rotuloEixo={rotulo}
      descricao={descricao}
      direita={72}
      dica={(i) =>
        series.every((s) => s.valores[i] === null)
          ? null
          : { titulo: categorias[i]!.rotulo, linhas: series.map((s) => ({ cor: s.cor, nome: s.nome, valor: s.valores[i] === null ? '—' : formato(s.valores[i]!) })), rodape: rodapeDica?.(i) }
      }
      desenhar={(p, ativo) => {
        const fins = series.map((s) => {
          const i = ultimo(s);
          return i < 0 ? null : { i, y: p.y(s.valores[i]!) };
        });
        // Rótulos no fim das linhas só quando não se encostam (senão ficam a legenda e a dica).
        const separados = fins.every((a, k) => !a || fins.every((b, j) => j === k || !b || Math.abs(a.y - b.y) >= 16));
        return (
          <>
            {ativo !== null && <line className="mira" x1={p.centro(ativo)} x2={p.centro(ativo)} y1={p.y0} y2={p.y1} />}
            {series.map((s) => {
              const trechos: string[] = [];
              let atual = '';
              s.valores.forEach((v, i) => {
                if (v === null) {
                  if (atual) trechos.push(atual);
                  atual = '';
                } else atual += `${atual ? 'L' : 'M'}${p.centro(i)},${p.y(v)}`;
              });
              if (atual) trechos.push(atual);
              return (
                <g key={s.id}>
                  {trechos.map((d) => (
                    <path key={d} d={d} fill="none" stroke={s.cor} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                  ))}
                  {s.valores.map((v, i) =>
                    v === null ? null : <circle key={i} cx={p.centro(i)} cy={p.y(v)} r={i === ativo ? 5 : 4} fill={s.cor} className="ponto" />,
                  )}
                </g>
              );
            })}
            {separados &&
              series.map((s, k) => {
                const f = fins[k];
                if (!f) return null;
                // À direita do último ponto (a moldura reserva essa margem).
                return (
                  <text key={s.id} className="rotulo-direto" x={p.centro(f.i) + 9} y={f.y} dy="0.32em" textAnchor="start">
                    {reaisCurto(s.valores[f.i])}
                  </text>
                );
              })}
          </>
        );
      }}
    />
  );
}

// ---------------------------------------------------------------- velas

export interface VelaGrafico extends Categoria {
  abertura: number;
  fechamento: number;
  maxima: number;
  minima: number;
  entradas: number;
  saidas: number;
  resultado: number;
  lancamentos: number;
}

/**
 * Velas do caixa: o corpo vai do saldo do começo do mês ao do fim; os pavios, até o maior e o menor saldo do mês.
 * Azul = mês em alta (entrou mais do que saiu); laranja = mês em baixa. A dica mostra quanto entrou e quanto saiu.
 */
export function GraficoVelas({ velas, categorias, descricao }: { velas: (VelaGrafico | null)[]; categorias: Categoria[]; descricao: string }) {
  const presentes = velas.filter((v): v is VelaGrafico => v !== null);
  const baixo = Math.min(...presentes.map((v) => v.minima));
  const alto = Math.max(...presentes.map((v) => v.maxima));
  // O eixo não precisa começar no zero (as velas mostram variação); com saldo negativo, o zero aparece.
  const dominio = escala(baixo, alto, { incluirZero: baixo <= 0 });
  const rotulo = rotuloReais(dominio.ticks);
  return (
    <Moldura
      categorias={categorias}
      dominio={dominio}
      rotuloEixo={rotulo}
      descricao={descricao}
      dica={(i) => {
        const v = velas[i];
        if (!v) return null;
        const subiu = v.fechamento > v.abertura;
        const desceu = v.fechamento < v.abertura;
        return {
          titulo: `${categorias[i]!.rotulo} · ${subiu ? '▲ em alta' : desceu ? '▼ em baixa' : 'sem variação'}`,
          linhas: [
            { cor: 'var(--serie-1)', nome: 'entrou', valor: reaisPleno(v.entradas) },
            { cor: 'var(--serie-2)', nome: 'saiu', valor: reaisPleno(v.saidas) },
            { cor: 'var(--texto-suave)', nome: 'resultado do mês', valor: (v.resultado > 0 ? '+' : '') + reaisPleno(v.resultado) },
          ],
          rodape: `Saldo: ${reaisPleno(v.abertura)} → ${reaisPleno(v.fechamento)} · ${v.lancamentos} lançamento(s)`,
        };
      }}
      desenhar={(p, ativo) =>
        velas.map((v, i) => {
          if (!v) return null;
          const cx = p.centro(i);
          const corpo = Math.max(6, Math.min(14, p.banda * 0.5));
          const subiu = v.fechamento >= v.abertura;
          const cor = v.fechamento > v.abertura ? 'var(--serie-1)' : v.fechamento < v.abertura ? 'var(--serie-2)' : 'var(--texto-suave)';
          const topo = p.y(Math.max(v.abertura, v.fechamento));
          const base = p.y(Math.min(v.abertura, v.fechamento));
          return (
            <g key={v.chave} className={i === ativo ? 'vela ativa' : 'vela'}>
              <line x1={cx} x2={cx} y1={p.y(v.maxima)} y2={p.y(v.minima)} stroke={cor} strokeWidth={1.5} strokeLinecap="round" />
              {base - topo < 2 ? (
                <line x1={cx - corpo / 2} x2={cx + corpo / 2} y1={(topo + base) / 2} y2={(topo + base) / 2} stroke={cor} strokeWidth={2} strokeLinecap="round" />
              ) : (
                <rect x={cx - corpo / 2} y={topo} width={corpo} height={base - topo} rx={2} fill={cor} data-sentido={subiu ? 'alta' : 'baixa'} />
              )}
            </g>
          );
        })
      }
    />
  );
}

const moedaPlena = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const reaisPleno = (v: number) => moedaPlena.format(v);

// ---------------------------------------------------------------- cartão, legenda e tabela

export interface ItemLegenda {
  nome: string;
  cor: string;
  forma?: 'barra' | 'linha';
  detalhe?: string;
}

export function Legenda({ itens }: { itens: ItemLegenda[] }) {
  return (
    <ul className="legenda">
      {itens.map((i) => (
        <li key={i.nome}>
          <span className={i.forma === 'linha' ? 'chave-linha' : 'chave-barra'} style={{ background: i.cor }} aria-hidden="true" />
          <span>{i.nome}</span>
          {i.detalhe && <span className="fino"> · {i.detalhe}</span>}
        </li>
      ))}
    </ul>
  );
}

export interface ColunaTabela {
  nome: string;
  valores: string[];
  total?: string;
}

/** A versão em tabela de um gráfico (todos os números, sem depender de cor nem de dica). */
export function TabelaDoGrafico({ titulo, categorias, colunas, rotuloLinha = 'Mês' }: { titulo: string; categorias: Categoria[]; colunas: ColunaTabela[]; rotuloLinha?: string }) {
  const comTotal = colunas.some((c) => c.total !== undefined);
  return (
    <div className="rolagem">
      <table className="tabela compacta tabela-grafico">
        <caption className="escondido">{titulo}</caption>
        <thead>
          <tr>
            <th scope="col">{rotuloLinha}</th>
            {colunas.map((c) => (
              <th key={c.nome} scope="col" className="valor">
                {c.nome}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {categorias.map((cat, i) => (
            <tr key={cat.chave}>
              <th scope="row">{cat.rotulo}</th>
              {colunas.map((c) => (
                <td key={c.nome} className="valor">
                  {c.valores[i]}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
        {comTotal && (
          <tfoot>
            <tr>
              <th scope="row">Total</th>
              {colunas.map((c) => (
                <td key={c.nome} className="valor">
                  {c.total ?? ''}
                </td>
              ))}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/** Cartão de um gráfico: título, subtítulo, legenda, o gráfico (ou a tabela) e uma nota. */
export function CartaoGrafico({
  titulo,
  subtitulo,
  legenda,
  tabela,
  vazio,
  nota,
  children,
}: {
  titulo: string;
  subtitulo?: ReactNode;
  legenda?: ItemLegenda[];
  tabela: ReactNode;
  /** Texto no lugar do gráfico quando ainda não há dados. */
  vazio?: string | null;
  nota?: ReactNode;
  children: ReactNode;
}) {
  const [verTabela, setVerTabela] = useState(false);
  return (
    <section className="cartao cartao-grafico" aria-label={titulo}>
      <div className="barra-titulo cabecalho-grafico">
        <div>
          <h2>{titulo}</h2>
          {subtitulo && <p className="fino subtitulo-grafico">{subtitulo}</p>}
        </div>
        {!vazio && (
          <button className="secundario pequeno" onClick={() => setVerTabela(!verTabela)} aria-pressed={verTabela}>
            {verTabela ? 'Ver gráfico' : 'Ver tabela'}
          </button>
        )}
      </div>
      {vazio ? (
        <p className="vazio-grafico">{vazio}</p>
      ) : (
        <>
          {legenda && legenda.length > 1 && !verTabela && <Legenda itens={legenda} />}
          {verTabela ? tabela : children}
        </>
      )}
      {nota && <p className="fino nota-relatorio">{nota}</p>}
    </section>
  );
}
