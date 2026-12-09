// Financeiro (só administradores): fluxo de caixa com contas a pagar e receber e exportação CSV,
// gráfico mensal do ano, resumo financeiro e lucro real por projeto, e simulador de cartão e boleto.

import { useMemo, useState } from 'react';
import { maisRecentes } from '../../ordem';
import { dados, useConexao, useTabela } from '../../dados';
import { mensagemDeErro } from '../../componentes/Formulario';
import { EditorRegistro, FormularioNovo, combina } from '../../componentes/Registro';
import { GraficoTabela } from '../../componentes/Grafico';
import { data as dataBr, lerNumero, pct, reais } from '../../formato';
import { baixarArquivo } from '../../pdf';
import { hojeEmSaoPaulo, taxaDoPlano } from '../../../regras';
import { cashFlowForYear } from '../../../regras/nucleo/relatorios';
import { csvDoFinanceiro, paraRelatorio, resumoDoCaixa, simular } from '../../../regras/financeiro';
import { useOrcamentos, tituloOrcamento } from '../orcamentos/dados';
import { Linhas } from '../orcamentos/Editor';
import { irPara, useConsulta } from '../estoque/dados';
import { anosDe, useLancamentos, useResumoDosProjetos } from './dados';
import { CAMPOS_LANCAMENTO as CAMPOS, ExtrasDoLancamento } from './Lancamento';
import { FinanceiroPorProjeto } from './PorProjeto';


function Indicador({ rotulo, valor, nota }: { rotulo: string; valor: string; nota?: string }) {
  return (
    <div className="cartao">
      <span className="fino">{rotulo}</span>
      <strong className="numero-grande">{valor}</strong>
      {nota && <span className="fino">{nota}</span>}
    </div>
  );
}

function FluxoDeCaixa() {
  const lancamentos = useLancamentos();
  const { lista: orcamentos } = useOrcamentos();
  const conexao = useConexao();
  const consulta = useConsulta();
  const [busca, setBusca] = useState('');
  const [tipo, setTipo] = useState('');
  const [situacao, setSituacao] = useState('');
  const [mes, setMes] = useState('');
  const [novo, setNovo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const hoje = hojeEmSaoPaulo();
  const clientes = useTabela('clientes');
  const tituloPorId = useMemo(() => {
    const nomes = new Map(clientes.lista.map((c) => [c.id, String(c.nome ?? '')]));
    return new Map(orcamentos.map((x) => [x.orcamento.id, [nomes.get(String(x.orcamento.cliente_id)), tituloOrcamento(x.orcamento)].filter(Boolean).join(' · ')]));
  }, [orcamentos, clientes.lista]);
  const titulo = (id: unknown) => tituloPorId.get(String(id)) ?? '';
  const impostoDe = (id: unknown) => {
    const v = orcamentos.find((x) => x.orcamento.id === id)?.orcamento.imposto;
    return typeof v === 'number' ? v : undefined;
  };
  const resumo = resumoDoCaixa(lancamentos.lista);
  const lista = lancamentos.lista
    .filter(
      (l) =>
        (!tipo || l.tipo === tipo) &&
        (!situacao || l.situacao === situacao) &&
        (!mes || String(l.vencimento ?? '').startsWith(mes)) &&
        combina({ ...l, _orc: titulo(l.orcamento_id) }, busca, ['descricao', 'categoria', '_orc']),
    )
    .sort(maisRecentes);
  const aberto = consulta.get('id') ? lancamentos.lista.find((l) => l.id === consulta.get('id')) : undefined;
  const categorias = [...new Set(lancamentos.lista.map((l) => l.categoria).filter((c): c is string => typeof c === 'string' && Boolean(c)))].sort();
  return (
    <>
      <div className="grade-cartoes indicadores">
        <Indicador rotulo="Saldo realizado" valor={reais(resumo.saldoRealizado)} nota="receitas − despesas liquidadas" />
        <Indicador rotulo="A receber" valor={reais(resumo.aReceber)} />
        <Indicador rotulo="A pagar" valor={reais(resumo.aPagar)} />
        <Indicador rotulo="Saldo projetado" valor={reais(resumo.saldoProjetado)} nota="realizado + a receber − a pagar" />
      </div>
      <div className="grade-duas">
        <div className="cartao">
          <h2>Resultado simplificado</h2>
          <Linhas
            linhas={[
              ['Receitas liquidadas', reais(resumo.receitas)],
              ['Despesas liquidadas', reais(resumo.despesas)],
              ['Saldo projetado', reais(resumo.saldoProjetado)],
              ...resumo.porCategoria.map(([r, v]) => [r, reais(v)] as [string, string]),
            ]}
          />
        </div>
        <div className="cartao">
          <h2>Exportar</h2>
          <p className="fino">Planilha (CSV) com todos os lançamentos, para abrir no Excel: separada por ponto e vírgula, valores com vírgula e datas em dd/mm/aaaa.</p>
          <button
            className="secundario"
            disabled={!lancamentos.lista.length}
            onClick={() => baixarArquivo(new TextEncoder().encode(csvDoFinanceiro(lancamentos.lista, titulo)), `financeiro-oficina-${hoje}.csv`, 'text/csv;charset=utf-8')}
          >
            Exportar financeiro CSV
          </button>
        </div>
      </div>
      {aberto && (
        <EditorRegistro
          tabela="lancamentos"
          registro={aberto}
          campos={CAMPOS}
          titulo="Lançamento"
          aoFechar={() => irPara('financeiro')}
          aoExcluir={() => irPara('financeiro')}
          extra={(valor, mudar) => <ExtrasDoLancamento valor={valor} mudar={mudar} impostoDoOrcamento={impostoDe(aberto.orcamento_id)} />}
        />
      )}
      <div className="cartao filtros">
        <label className="campo">
          <span className="campo-rotulo">Buscar</span>
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Descrição, categoria, orçamento…" />
        </label>
        <label className="campo">
          <span className="campo-rotulo">Tipo</span>
          <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
            <option value="">Todos</option>
            <option>Receita</option>
            <option>Despesa</option>
          </select>
        </label>
        <label className="campo">
          <span className="campo-rotulo">Situação</span>
          <select value={situacao} onChange={(e) => setSituacao(e.target.value)}>
            <option value="">Todas</option>
            <option>Pendente</option>
            <option>Liquidado</option>
          </select>
        </label>
        <label className="campo">
          <span className="campo-rotulo">Mês do vencimento</span>
          <input type="month" value={mes} onChange={(e) => setMes(e.target.value)} />
        </label>
        <button className="primario" onClick={() => setNovo(!novo)}>
          {novo ? 'Fechar' : 'Novo lançamento'}
        </button>
      </div>
      {novo && (
        <FormularioNovo
          tabela="lancamentos"
          titulo="Novo lançamento"
          campos={CAMPOS}
          iniciais={{ tipo: 'Receita', situacao: 'Pendente', vencimento: hoje }}
          rotuloBotao="Lançar"
          aoCriar={() => setNovo(false)}
          extra={(valores, mudar) => (
            <>
              {categorias.length ? <p className="fino">Categorias já usadas: {categorias.join(', ')}.</p> : null}
              <ExtrasDoLancamento valor={(c) => valores[c]} mudar={mudar} impostoDoOrcamento={impostoDe(valores.orcamento_id)} />
            </>
          )}
        />
      )}
      {erro && <p className="erro">{erro}</p>}
      <div className="cartao sem-margem">
        {!lancamentos.carregada ? (
          <p className="fino">Carregando…</p>
        ) : !lista.length ? (
          <p className="fino">{lancamentos.lista.length ? 'Nenhum lançamento com esses filtros.' : 'Nenhum lançamento ainda. Use “Novo lançamento” para contas a pagar e a receber.'}</p>
        ) : (
          <div className="rolagem">
            <table className="tabela tabela-lancamentos">
              <thead>
                <tr>
                  <th>Vencimento</th>
                  <th>Descrição</th>
                  <th>Valor</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {lista.map((l) => {
                  const atrasado = l.situacao === 'Pendente' && String(l.vencimento ?? '') < hoje;
                  return (
                    <tr key={l.id} className={`clicavel ${aberto?.id === l.id ? 'selecionada' : ''}`} onClick={() => irPara('financeiro', { id: l.id })}>
                      <td className="c-venc">
                        {dataBr(l.vencimento)}
                        {atrasado && <span className="selo alerta">vencido</span>}
                      </td>
                      <td className="c-desc">
                        <strong>{l.descricao as string}</strong>
                        <span className="fino bloco">{[l.tipo, l.categoria, titulo(l.orcamento_id)].filter(Boolean).join(' · ')}</span>
                      </td>
                      <td className={`valor c-valor ${l.tipo === 'Despesa' ? 'negativo' : 'positivo'}`}>
                        {l.tipo === 'Despesa' ? '− ' : '+ '}
                        {reais(l.valor)}
                      </td>
                      <td className="c-sit">{l.situacao === 'Liquidado' ? `Liquidado ${dataBr(l.data_liquidacao)}` : 'Pendente'}</td>
                      <td className="acoes-linha c-acoes" onClick={(e) => e.stopPropagation()}>
                        {l.situacao === 'Pendente' && (
                          <button
                            className="secundario"
                            disabled={conexao !== 'conectado'}
                            onClick={async () => {
                              setErro(null);
                              try {
                                await dados.alterar('lancamentos', l, { situacao: 'Liquidado', data_liquidacao: hoje });
                              } catch (e) {
                                setErro(mensagemDeErro(e));
                              }
                            }}
                          >
                            Liquidar hoje
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}

function GraficoAnual() {
  const lancamentos = useLancamentos();
  const atual = hojeEmSaoPaulo().slice(0, 4);
  const [ano, setAno] = useState(atual);
  const liquidados = lancamentos.lista.filter((l) => l.situacao === 'Liquidado').map(paraRelatorio);
  const anos = anosDe(liquidados.map((l) => l.settledOn), atual);
  const semData = liquidados.filter((l) => !l.settledOn).length;
  const linhas = cashFlowForYear(ano, liquidados);
  const total = (i: number) => linhas.reduce((t, l) => t + (l.values[i] ?? 0), 0);
  return (
    <div className="cartao">
      <div className="linha-titulo-filtro">
        <h2>Fluxo de caixa mensal</h2>
        <label className="campo">
          <span className="campo-rotulo">Ano</span>
          <select value={ano} onChange={(e) => setAno(e.target.value)}>
            {anos.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
      </div>
      <GraficoTabela titulo={`Fluxo de caixa de ${ano}`} linhas={linhas.map((l) => ({ rotulo: l.label, valores: l.values }))} series={['Entradas recebidas', 'Saídas pagas']} formato={reais} />
      <p className="fino nota-relatorio">
        No ano: entradas {reais(total(0))} · saídas {reais(total(1))} · saldo {reais(total(0) - total(1))}. Lançamentos liquidados, agrupados pela data de pagamento ou recebimento.
        {semData ? ` ${semData} lançamento(s) liquidado(s) sem data de liquidação ficaram fora do gráfico.` : ''}
      </p>
    </div>
  );
}

function LucroPorProjeto() {
  const { lista, carregada } = useResumoDosProjetos();
  const lancamentos = useLancamentos();
  const [filtro, setFiltro] = useState<'todos' | 'andamento' | 'concluidos'>('todos');
  const recebido = (orcamentoId: unknown) =>
    lancamentos.lista.filter((l) => l.orcamento_id === orcamentoId && l.tipo === 'Receita' && l.situacao === 'Liquidado').reduce((t, l) => t + (Number(l.valor) || 0), 0);
  const linhas = lista
    .filter(({ projeto }) => (filtro === 'todos' ? true : filtro === 'concluidos' ? projeto.p.etapa === 'Concluído' : projeto.p.etapa !== 'Concluído'))
    .sort((a, b) => maisRecentes(a.projeto.p, b.projeto.p));
  const somar = (f: (x: (typeof linhas)[number]) => number | undefined) => linhas.reduce((t, x) => t + (Number.isFinite(f(x)) ? (f(x) as number) : 0), 0);
  return (
    <div className="cartao sem-margem">
      <div className="linha-titulo-filtro" style={{ padding: '16px 16px 0' }}>
        <h2>Resumo financeiro e lucro real por projeto</h2>
        <label className="campo">
          <span className="campo-rotulo">Projetos</span>
          <select value={filtro} onChange={(e) => setFiltro(e.target.value as typeof filtro)}>
            <option value="todos">Todos</option>
            <option value="andamento">Em produção</option>
            <option value="concluidos">Concluídos</option>
          </select>
        </label>
      </div>
      {!carregada ? (
        <p className="fino">Carregando…</p>
      ) : !linhas.length ? (
        <p className="fino">Nenhum projeto na produção.</p>
      ) : (
        <div className="rolagem">
          <table className="tabela compacta">
            <thead>
              <tr>
                <th>Projeto</th>
                <th>Venda aprovada</th>
                <th>Materiais</th>
                <th>Mão de obra</th>
                <th>Despesas</th>
                <th>Lucro direto</th>
                <th>Margem</th>
                <th>Recebido</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map(({ projeto, financas }) => {
                const f = financas;
                const margem = f && Number.isFinite(f.profit) && f.sale ? (100 * f.profit!) / f.sale : undefined;
                return (
                  <tr key={projeto.p.id} className="clicavel" onClick={() => (location.hash = `/producao?id=${projeto.p.id}&aba=resultado`)}>
                    <td>
                      <strong>{(projeto.cliente?.nome as string) ?? (projeto.p.nome_projeto as string)}</strong>
                      <span className="fino bloco">
                        {projeto.p.nome_projeto as string} · {projeto.p.etapa as string}
                        {projeto.p.data_conclusao ? ` em ${dataBr(projeto.p.data_conclusao)}` : ''}
                      </span>
                    </td>
                    <td className="valor">{reais(f?.sale)}</td>
                    <td className="valor">{reais(f?.materials)}</td>
                    <td className="valor">{reais(f?.labor)}</td>
                    <td className="valor">{reais(f?.extras)}</td>
                    <td className={`valor ${f && (f.profit ?? 0) < 0 ? 'negativo' : ''}`}>
                      <strong>{reais(f?.profit)}</strong>
                    </td>
                    <td className="valor">{pct(margem)}</td>
                    <td className="valor">{projeto.o ? reais(recebido(projeto.o.orcamento.id)) : '—'}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr>
                <th>Total ({linhas.length})</th>
                <th className="valor">{reais(somar((x) => x.financas?.sale))}</th>
                <th className="valor">{reais(somar((x) => x.financas?.materials))}</th>
                <th className="valor">{reais(somar((x) => x.financas?.labor))}</th>
                <th className="valor">{reais(somar((x) => x.financas?.extras))}</th>
                <th className="valor">{reais(somar((x) => x.financas?.profit))}</th>
                <th />
                <th />
              </tr>
            </tfoot>
          </table>
        </div>
      )}
      <p className="fino">
        Lucro direto: venda aprovada menos materiais (presumido ou ajuste manual), mão de obra (dias × diária da equipe) e despesas, antes de impostos, comissões e taxas. Um traço indica dado pendente (ex.: diária da equipe ou dias trabalhados). “Recebido” soma as receitas liquidadas ligadas ao orçamento.
      </p>
    </div>
  );
}

function Simulador() {
  const taxas = useTabela('taxas');
  const [valorTexto, setValorTexto] = useState('10000');
  const [forma, setForma] = useState<'debito' | 'credito' | 'santander'>('credito');
  const [parcelas, setParcelas] = useState(10);
  const [carencia, setCarencia] = useState(30);
  const valor = lerNumero(valorTexto) ?? NaN;
  const lista = taxas.lista as unknown as { forma: string; parcelas: number; carencia: number; taxa: number }[];
  const maxParcelas = forma === 'santander' ? 24 : Math.max(1, ...lista.filter((t) => t.forma === 'credito').map((t) => t.parcelas));
  const taxa = taxaDoPlano(lista, forma, forma === 'debito' ? 1 : parcelas, carencia);
  const r = simular(valor, taxa);
  const tabela = useMemo(() => {
    if (forma === 'debito') return [];
    return Array.from({ length: maxParcelas }, (_, i) => {
      const t = taxaDoPlano(lista, forma, i + 1, carencia);
      return { parcelas: i + 1, s: simular(valor, t) };
    }).filter((x) => x.s);
  }, [lista, forma, carencia, valor, maxParcelas]);
  return (
    <div className="grade-duas">
      <div className="cartao">
        <h2>Simulador de cartão e boleto</h2>
        <p className="fino">Usa as taxas cadastradas em Configurações → Taxas. A taxa é retida do valor recebido, como nos orçamentos.</p>
        <div className="grade-campos">
          <label className="campo">
            <span className="campo-rotulo">Valor da venda (R$)</span>
            <input inputMode="decimal" value={valorTexto} onChange={(e) => setValorTexto(e.target.value)} />
          </label>
          <label className="campo">
            <span className="campo-rotulo">Forma</span>
            <select value={forma} onChange={(e) => setForma(e.target.value as typeof forma)}>
              <option value="debito">Cartão de débito</option>
              <option value="credito">Cartão de crédito</option>
              <option value="santander">Boleto Santander</option>
            </select>
          </label>
          {forma !== 'debito' && (
            <label className="campo">
              <span className="campo-rotulo">Parcelas</span>
              <select value={parcelas} onChange={(e) => setParcelas(Number(e.target.value))}>
                {Array.from({ length: maxParcelas }, (_, i) => (
                  <option key={i + 1} value={i + 1}>
                    {i + 1}×
                  </option>
                ))}
              </select>
            </label>
          )}
          {forma === 'santander' && (
            <label className="campo">
              <span className="campo-rotulo">Carência</span>
              <select value={carencia} onChange={(e) => setCarencia(Number(e.target.value))}>
                {[30, 60, 90].map((c) => (
                  <option key={c} value={c}>
                    {c} dias
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        {r ? (
          <Linhas
            linhas={[
              ['Taxa do plano', pct(r.taxaPercentual)],
              ['Valor da taxa', reais(r.taxa)],
              ['Você recebe (líquido)', reais(r.liquido)],
              [`Para receber ${reais(valor)} líquidos, cobre`, reais(r.paraReceber)],
              ...(forma === 'credito' ? [[`Parcela do cliente no cartão (${parcelas}×)`, reais(Math.round((valor / parcelas) * 100) / 100)] as [string, string]] : []),
            ]}
          />
        ) : (
          <p className="erro">{!(valor > 0) ? 'Informe o valor da venda.' : 'Não há taxa cadastrada para este plano.'}</p>
        )}
        {forma === 'santander' && <p className="fino">Referência da planilha Santander. O valor da parcela do cliente e o CET dependem do simulador do banco.</p>}
      </div>
      {tabela.length > 0 && (
        <div className="cartao">
          <h2>
            {forma === 'credito' ? 'Crédito' : `Santander · carência de ${carencia} dias`}: todas as parcelas
          </h2>
          <div className="rolagem">
            <table className="tabela compacta">
              <thead>
                <tr>
                  <th>Parcelas</th>
                  <th>Taxa</th>
                  <th>Líquido</th>
                  <th>Cobrar para receber {reais(valor)}</th>
                </tr>
              </thead>
              <tbody>
                {tabela.map(({ parcelas: n, s }) => (
                  <tr key={n} className={n === parcelas ? 'selecionada' : ''}>
                    <td>{n}×</td>
                    <td className="valor">{pct(s!.taxaPercentual)}</td>
                    <td className="valor">{reais(s!.liquido)}</td>
                    <td className="valor">{reais(s!.paraReceber)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

export function Financeiro() {
  const consulta = useConsulta();
  const abas = [
    ['caixa', 'Fluxo de caixa'],
    ['porprojeto', 'Por projeto'],
    ['grafico', 'Gráfico do ano'],
    ['projetos', 'Lucro por projeto'],
    ['simulador', 'Cartão e boleto'],
  ];
  const aba = abas.some(([a]) => a === consulta.get('aba')) ? consulta.get('aba')! : 'caixa';
  return (
    <section className="pagina">
      <h1>Financeiro</h1>
      <div className="abas" role="tablist">
        {abas.map(([a, nome]) => (
          <a key={a} role="tab" aria-selected={a === aba} href={`#/financeiro?aba=${a}`}>
            {nome}
          </a>
        ))}
      </div>
      {aba === 'caixa' && <FluxoDeCaixa />}
      {aba === 'porprojeto' && <FinanceiroPorProjeto />}
      {aba === 'grafico' && <GraficoAnual />}
      {aba === 'projetos' && <LucroPorProjeto />}
      {aba === 'simulador' && <Simulador />}
    </section>
  );
}

