import { useState } from 'react';
import type { Registro } from '../../../shared/tabelas';
import { FORMAS_PAGAMENTO, NOME_FORMA_PAGAMENTO } from '../../../shared/opcoes';
import { dados, useConexao, useTabela } from '../../dados';
import { usePode } from '../../sessao';
import { CampoAuto, CampoNumero, TelaConflito, mensagemDeErro, useEdicao, useExcluir } from '../../componentes/Formulario';
import { pct, reais } from '../../formato';
import { taxaDoPlano } from '../../../regras';
import { textoParcelas } from '../../../regras/orcamento';
import { hasFee, maxInstallments } from '../../../regras/nucleo/pagamento';
import type { Orcamento } from './dados';
import { Linhas } from './Editor';

type Taxas = Parameters<typeof taxaDoPlano>[0];

/** Modelos prontos do v84. */
const MODELOS: Record<string, { nome: string; partes: { forma: string; tipo_valor: string; valor: number | null; parcelas?: number }[] }> = {
  dividido: { nome: '50% de entrada e 50% na entrega', partes: [{ forma: 'entrada', tipo_valor: 'percentual', valor: 50 }, { forma: 'entrega', tipo_valor: 'saldo', valor: null }] },
  cheque: { nome: 'Cheque em até 4×', partes: [{ forma: 'cheque', tipo_valor: 'saldo', valor: null, parcelas: 4 }] },
  misto: { nome: 'Entrada + saldo no cartão', partes: [{ forma: 'entrada', tipo_valor: 'percentual', valor: 20 }, { forma: 'cartao', tipo_valor: 'saldo', valor: null }] },
  vista: { nome: 'À vista / Pix', partes: [{ forma: 'vista', tipo_valor: 'saldo', valor: null }] },
};

function LinhaParte({ parte, taxas }: { parte: Registro; taxas: Taxas }) {
  const remover = useExcluir();
  const e = useEdicao('orcamento_pagamentos', parte);
  const pode = usePode('orcamento_pagamentos');
  const conexao = useConexao();
  const off = !pode.gravar || conexao !== 'conectado';
  const v = (c: string) => e.valor(c);
  const forma = String(v('forma'));
  // Ao trocar forma, parcelas ou carência, a taxa vem das Configurações (como no v84).
  const trocar = (mudancas: Record<string, unknown>) => {
    const f = String(mudancas.forma ?? forma);
    const parcelas = Math.min(Number(mudancas.parcelas ?? v('parcelas') ?? 1), maxInstallments[f] ?? 1);
    const carencia = Number(mudancas.carencia ?? v('carencia') ?? 30);
    const taxa = hasFee(f) ? taxaDoPlano(taxas, f, parcelas, carencia) : 0;
    e.salvarValores({ ...mudancas, parcelas, taxa });
  };
  return (
    <tr onKeyDown={(x) => x.key === 'Enter' && (x.target as HTMLElement).blur()}>
      <td>
        <select aria-label="Forma" disabled={off} value={forma} onChange={(x) => trocar({ forma: x.target.value })}>
          {FORMAS_PAGAMENTO.map((f) => (
            <option key={f} value={f}>
              {NOME_FORMA_PAGAMENTO[f]}
            </option>
          ))}
        </select>
      </td>
      <td>
        <select aria-label="Tipo de valor" disabled={off} value={String(v('tipo_valor'))} onChange={(x) => e.salvarValores({ tipo_valor: x.target.value, ...(x.target.value === 'saldo' ? { valor: null } : {}) })}>
          <option value="percentual">Percentual</option>
          <option value="valor">Valor fixo</option>
          <option value="saldo">Saldo restante</option>
        </select>
      </td>
      <td>
        {v('tipo_valor') !== 'saldo' && (
          <CampoNumero rotulo="Valor" desativado={off} valor={v('valor')} aoMudar={(n) => e.mudar('valor', n)} aoSair={() => e.alterados.length && void e.salvar()} />
        )}
      </td>
      <td>
        {(maxInstallments[forma] ?? 1) > 1 && (
          <select aria-label="Parcelas" disabled={off} value={String(v('parcelas') ?? 1)} onChange={(x) => trocar({ parcelas: Number(x.target.value) })}>
            {Array.from({ length: maxInstallments[forma]! }, (_, i) => i + 1).map((n) => (
              <option key={n} value={n}>
                {n}×
              </option>
            ))}
          </select>
        )}
      </td>
      <td>
        {forma === 'santander' && (
          <select aria-label="Carência" disabled={off} value={String(v('carencia') ?? 30)} onChange={(x) => trocar({ carencia: Number(x.target.value) })}>
            {[30, 60, 90].map((n) => (
              <option key={n} value={n}>
                {n} dias
              </option>
            ))}
          </select>
        )}
      </td>
      <td>
        {hasFee(forma) && (
          <CampoNumero rotulo="Taxa (%)" desativado={off} valor={v('taxa')} aoMudar={(n) => e.mudar('taxa', n)} aoSair={() => e.alterados.length && void e.salvar()} />
        )}
      </td>
      <td>
        {pode.gravar && (
          <button className="link perigo-texto" aria-label="Remover parte" onClick={() => remover.excluir('orcamento_pagamentos', parte)}>
            ×
          </button>
        )}
        {e.erro && <span className="erro">{e.erro}</span>}
        {remover.erro && <span className="erro">{remover.erro}</span>}
        {e.conflito && (
          <TelaConflito tabela="orcamento_pagamentos" conflito={e.conflito} meus={Object.fromEntries(e.alterados.map((c) => [c, e.valor(c)]))} aoResolver={(r) => void e.resolver(r)} />
        )}
      </td>
    </tr>
  );
}

export function AbaPagamento({ o }: { o: Orcamento }) {
  const pode = usePode('orcamentos');
  const taxas = useTabela('taxas').lista as unknown as Taxas;
  const conexao = useConexao();
  const [erro, setErro] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const r = o.orcamento;
  const q = o.calc.resultado;
  const formato = String(r.pagamento_formato);
  const acao = (f: () => Promise<unknown>) => async () => {
    if (ocupado) return;
    setErro(null);
    setOcupado(true);
    try {
      await f();
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
    setOcupado(false);
  };
  /** Troca todas as partes pelas do modelo numa transação só (antes: uma a uma, e um toque duplo duplicava). */
  function aplicarModelo(chave: string) {
    return dados.gravarJunto([
      ...o.partes.map((p) => ({ acao: 'excluir' as const, tabela: 'orcamento_pagamentos' as const, registro: p })),
      ...MODELOS[chave]!.partes.map((p, ordem) => ({
        acao: 'criar' as const,
        tabela: 'orcamento_pagamentos' as const,
        dados: {
          orcamento_id: r.id,
          ordem,
          forma: p.forma,
          tipo_valor: p.tipo_valor,
          valor: p.valor,
          parcelas: p.parcelas ?? 1,
          carencia: 30,
          taxa: hasFee(p.forma) ? taxaDoPlano(taxas, p.forma, p.parcelas ?? 1, 30) : 0,
        },
      })),
      { acao: 'alterar' as const, tabela: 'orcamentos' as const, registro: r, dados: { pagamento_formato: 'partes', pagamento_metodo: chave } },
    ]);
  }
  const travado = !pode.gravar || ocupado || conexao !== 'conectado';
  // Formato antigo: a taxa Santander escolhida fica guardada com o plano (como no v84).
  const plano = `${r.santander_parcelas}:${r.santander_carencia}`;
  const taxaSantander = taxaDoPlano(taxas, 'santander', Number(r.santander_parcelas), Number(r.santander_carencia));
  const campo = (c: string, ajuda?: string) => <CampoAuto tabela="orcamentos" registro={r} campo={c} desativado={!pode.gravar} ajuda={ajuda} />;

  return (
    <>
      <div className="cartao">
        <h2>Forma de pagamento</h2>
        <div className="alternar">
          <button className={formato === 'antigo' ? 'primario' : 'secundario'} disabled={travado} onClick={acao(() => dados.alterar('orcamentos', r, { pagamento_formato: 'antigo' }))}>
            Cartão e Santander (%)
          </button>
          <button
            className={formato === 'partes' ? 'primario' : 'secundario'}
            disabled={travado}
            onClick={acao(async () => (o.partes.length ? dados.alterar('orcamentos', r, { pagamento_formato: 'partes' }) : aplicarModelo('vista')))}
          >
            Composto (até 12 partes)
          </button>
        </div>
        {erro && <p className="erro">{erro}</p>}
      </div>

      {formato === 'partes' ? (
        <div className="cartao">
          <div className="barra-titulo">
            <h2>Partes do pagamento</h2>
            {pode.gravar && (
              <div className="acoes">
                {Object.entries(MODELOS).map(([k, m]) => (
                  <button key={k} className="secundario" disabled={travado} onClick={acao(() => aplicarModelo(k))}>
                    {m.nome}
                  </button>
                ))}
              </div>
            )}
          </div>
          <div className="rolagem">
            <table className="tabela compacta">
              <thead>
                <tr>
                  <th>Forma</th>
                  <th>Tipo</th>
                  <th>Valor</th>
                  <th>Parcelas</th>
                  <th>Carência</th>
                  <th>Taxa %</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {o.partes.map((p) => (
                  <LinhaParte key={p.id} parte={p} taxas={taxas} />
                ))}
              </tbody>
            </table>
          </div>
          {pode.gravar && o.partes.length < 12 && (
            <button
              className="secundario"
              onClick={acao(() =>
                dados.criar('orcamento_pagamentos', {
                  orcamento_id: r.id,
                  ordem: Math.max(-1, ...o.partes.map((p) => Number(p.ordem) || 0)) + 1,
                  forma: 'vista',
                  tipo_valor: o.partes.some((p) => p.tipo_valor === 'saldo') ? 'percentual' : 'saldo',
                  valor: null,
                  parcelas: 1,
                  carencia: 30,
                  taxa: 0,
                }),
              )}
            >
              Adicionar parte
            </button>
          )}
          {q.error ? (
            <p className="aviso-colega">{q.error}</p>
          ) : (
            <Linhas
              linhas={[
                ...(q.paymentParts ?? [])
                  .filter((l) => l.amount > 0)
                  .map((l) => [NOME_FORMA_PAGAMENTO[l.method as keyof typeof NOME_FORMA_PAGAMENTO] + textoParcelas(l), `${reais(l.amount)}${l.fee ? ` (taxa ${reais(l.fee)})` : ''}`] as [string, string]),
                ['Custo do cartão', reais(q.card)],
                ['Custo Santander', reais(q.bank)],
              ]}
            />
          )}
        </div>
      ) : (
        <div className="grade-duas">
          <div className="cartao">
            <h2>Cartão de crédito ou débito</h2>
            <div className="grade-campos">
              {campo('cartao_percentual')}
              {campo('cartao_parcelas')}
              {campo('cartao_taxa', `Cadastrada para ${r.cartao_parcelas ?? 1}×: ${pct(taxaDoPlano(taxas, 'cartao', Number(r.cartao_parcelas ?? 1)))}`)}
            </div>
            {pode.gravar && (
              <button className="secundario" onClick={acao(() => dados.alterar('orcamentos', r, { cartao_taxa: taxaDoPlano(taxas, 'cartao', Number(r.cartao_parcelas ?? 1)) ?? 0 }))}>
                Usar a taxa cadastrada
              </button>
            )}
          </div>
          <div className="cartao">
            <h2>Boleto Santander</h2>
            <div className="grade-campos">
              {campo('santander_percentual')}
              {campo('santander_parcelas')}
              {campo('santander_carencia')}
            </div>
            <p className="fino">
              Retenção do plano: <strong>{pct((q.retention ?? NaN) * 100)}</strong>
              {r.santander_plano === plano ? ' (taxa guardada neste orçamento)' : ' (tabela de referência 06/2025)'}
            </p>
            {pode.gravar && taxaSantander != null && (
              <button className="secundario" onClick={acao(() => dados.alterar('orcamentos', r, { santander_plano: plano, santander_taxa: taxaSantander }))}>
                Usar a taxa cadastrada ({pct(taxaSantander)})
              </button>
            )}
          </div>
          <div className="cartao">
            <h2>Resultado</h2>
            {q.error ? (
              <p className="aviso-colega">{q.error}</p>
            ) : (
              <Linhas
                linhas={[
                  ['Valor financiado', reais(q.funded)],
                  ['Custo Santander', reais(q.bank)],
                  ['Custo do cartão', reais(q.card)],
                ]}
              />
            )}
            <p className="fino">O valor da parcela do cliente e o CET dependem do simulador do banco.</p>
          </div>
        </div>
      )}
    </>
  );
}
