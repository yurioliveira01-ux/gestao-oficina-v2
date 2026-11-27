// Gráfico de barras dentro de uma tabela (como os relatórios do v84): cada coluna é uma medida,
// cada linha um mês ou uma equipe. O valor fica escrito ao lado da barra (a tabela é a própria
// visão acessível) e o cabeçalho de cada coluna traz a amostra de cor, que serve de legenda.

import type { ReactNode } from 'react';

export interface LinhaGrafico {
  rotulo: string;
  valores: (number | undefined)[];
  /** Coluna extra opcional (ex.: pontualidade). */
  extra?: ReactNode;
}

export function GraficoTabela({
  linhas,
  series,
  formato,
  rotuloLinha = 'Mês',
  extra,
  titulo,
}: {
  linhas: LinhaGrafico[];
  series: string[];
  formato: (v: number | undefined) => string;
  rotuloLinha?: string;
  extra?: string;
  titulo?: string;
}) {
  // Uma escala só para todas as colunas (as medidas de um gráfico têm a mesma unidade).
  const maximo = Math.max(1, ...linhas.flatMap((l) => l.valores).filter((v): v is number => Number.isFinite(v)));
  return (
    <div className="rolagem">
      <table className="grafico-tabela" aria-label={titulo}>
        <thead>
          <tr>
            <th scope="col">{rotuloLinha}</th>
            {series.map((s, i) => (
              <th key={s} scope="col">
                {series.length > 1 && <span className={`amostra serie-${i + 1}`} aria-hidden="true" />}
                {s}
              </th>
            ))}
            {extra && <th scope="col">{extra}</th>}
          </tr>
        </thead>
        <tbody>
          {linhas.map((l) => (
            <tr key={l.rotulo}>
              <th scope="row">{l.rotulo}</th>
              {l.valores.map((v, i) => (
                <td key={i} title={`${l.rotulo} · ${series[i]}: ${formato(v)}`}>
                  <span className="medida">
                    <span className="trilho" aria-hidden="true">
                      <span className={`barra serie-${i + 1}`} style={{ width: `${(Math.max(0, v ?? 0) / maximo) * 100}%` }} />
                    </span>
                    <span className="valor-grafico">{formato(v)}</span>
                  </span>
                </td>
              ))}
              {extra && <td>{l.extra ?? '—'}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Barra de proporção (ex.: pontualidade 3/4). */
export function Proporcao({ parte, total }: { parte: number; total: number }) {
  if (!total) return <>—</>;
  return (
    <span className="medida" title={`${parte} de ${total}`}>
      <span className="trilho" aria-hidden="true">
        <span className="barra serie-1" style={{ width: `${(parte / total) * 100}%` }} />
      </span>
      <span className="valor-grafico">
        {Math.round((parte / total) * 100)}% · {parte}/{total}
      </span>
    </span>
  );
}
