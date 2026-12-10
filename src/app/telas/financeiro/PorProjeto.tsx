// Financeiro por projeto: cada projeto aprovado tem os recebimentos (já líquidos da taxa), as despesas que vêm da
// produção (materiais, horas extras, alimentação, compras extras) e as notas fiscais lançadas, tudo no mesmo lugar.
import { useMemo, useState } from 'react';
import { dados, useConexao, useTabela } from '../../dados';
import { mensagemDeErro } from '../../componentes/Formulario';
import { EditorRegistro, FormularioNovo } from '../../componentes/Registro';
import { NotasFiscais } from '../../componentes/NotasFiscais';
import { data as dataBr, reais } from '../../formato';
import { hojeEmSaoPaulo } from '../../../regras';
import { cents } from '../../../regras/nucleo/precificacao';
import { useOrcamentos, tituloOrcamento } from '../orcamentos/dados';
import { irPara, useConsulta } from '../estoque/dados';
import { CAMPOS_LANCAMENTO, ExtrasDoLancamento } from './Lancamento';
import { useLancamentos, vendaAprovada } from './dados';

const APROVADAS = ['Aprovado', 'Parcialmente aprovado'];
const soma = (xs: Record<string, unknown>[]) => cents(xs.reduce((t, x) => t + (typeof x.valor === 'number' ? x.valor : 0), 0));

function Cartao({ rotulo, valor, nota }: { rotulo: string; valor: string; nota?: string }) {
  return (
    <div className="cartao">
      <span className="fino">{rotulo}</span>
      <strong className="numero-grande">{valor}</strong>
      {nota && <span className="fino">{nota}</span>}
    </div>
  );
}

export function FinanceiroPorProjeto() {
  const consulta = useConsulta();
  const lancamentos = useLancamentos();
  const producao = useTabela('producao');
  const clientes = useTabela('clientes');
  const nomeDoCliente = (id: unknown) => String(clientes.lista.find((c) => c.id === id)?.nome ?? '—');
  const conexao = useConexao();
  const { lista: orcamentos } = useOrcamentos();
  const hoje = hojeEmSaoPaulo();
  const [erro, setErro] = useState<string | null>(null);
  const [novo, setNovo] = useState(false);

  const projetos = useMemo(
    () =>
      orcamentos
        .filter((o) => APROVADAS.includes(String(o.orcamento.situacao)))
        .map((o) => {
          const ls = lancamentos.lista.filter((l) => l.orcamento_id === o.orcamento.id);
          const receitas = ls.filter((l) => l.tipo === 'Receita');
          const despesas = ls.filter((l) => l.tipo === 'Despesa');
          const recebido = soma(receitas.filter((l) => l.situacao === 'Liquidado'));
          const aReceber = soma(receitas.filter((l) => l.situacao === 'Pendente'));
          const gasto = soma(despesas);
          return { o, receitas, despesas, recebido, aReceber, gasto, saldo: cents(recebido + aReceber - gasto), realizado: cents(recebido - gasto) };
        })
        .sort((a, b) => String(b.o.orcamento.data_aprovacao ?? '').localeCompare(String(a.o.orcamento.data_aprovacao ?? ''))),
    [orcamentos, lancamentos.lista],
  );

  const escolhido = consulta.get('projeto');
  const p = escolhido ? projetos.find((x) => x.o.orcamento.id === escolhido) : undefined;
  const aberto = consulta.get('id') ? lancamentos.lista.find((l) => l.id === consulta.get('id')) : undefined;

  if (!p) {
    return (
      <div className="cartao sem-margem">
        <p className="fino" style={{ padding: '8px 12px' }}>
          Cada projeto aprovado entra aqui sozinho, com os recebimentos já descontadas as taxas de cartão e boleto, e as despesas que você lança na produção.
        </p>
        {!lancamentos.carregada ? (
          <p className="fino">Carregando…</p>
        ) : !projetos.length ? (
          <p className="fino">Nenhum projeto aprovado ainda.</p>
        ) : (
          <div className="rolagem">
            <table className="tabela">
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Projeto</th>
                  <th>Aprovado em</th>
                  <th>Venda</th>
                  <th>Recebido</th>
                  <th>A receber</th>
                  <th>Despesas</th>
                  <th>Saldo previsto</th>
                </tr>
              </thead>
              <tbody>
                {projetos.map((x) => (
                  <tr key={x.o.orcamento.id} className="clicavel" onClick={() => irPara('financeiro', { aba: 'porprojeto', projeto: x.o.orcamento.id })}>
                    <td>
                      <strong>{nomeDoCliente(x.o.orcamento.cliente_id)}</strong>
                    </td>
                    <td>
                      {tituloOrcamento(x.o.orcamento)}
                    </td>
                    <td>{dataBr(x.o.orcamento.data_aprovacao)}</td>
                    <td className="valor">{reais(vendaAprovada(x.o))}</td>
                    <td className="valor positivo">{reais(x.recebido)}</td>
                    <td className="valor">{reais(x.aReceber)}</td>
                    <td className="valor negativo">{reais(x.gasto)}</td>
                    <td className="valor">{reais(x.saldo)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    );
  }

  const orc = p.o.orcamento;
  const projetoProducao = producao.lista.find((x) => x.orcamento_id === orc.id);
  const impostoDoOrcamento = typeof orc.imposto === 'number' ? orc.imposto : undefined;
  const impostoDe = (l: Record<string, unknown>) => {
    const o = orcamentos.find((x) => x.orcamento.id === l.orcamento_id);
    return typeof o?.orcamento.imposto === 'number' ? o.orcamento.imposto : undefined;
  };
  const voltar = () => irPara('financeiro', { aba: 'porprojeto', projeto: orc.id });

  const tabela = (titulo: string, linhas: typeof p.receitas, acao?: 'receber') => (
    <div className="cartao sem-margem">
      <h2 style={{ padding: '8px 12px 0' }}>{titulo}</h2>
      {!linhas.length ? (
        <p className="fino" style={{ padding: '0 12px 8px' }}>Nada lançado ainda.</p>
      ) : (
        <div className="rolagem">
          <table className="tabela tabela-lancamentos">
            <thead>
              <tr>
                <th>Vencimento</th>
                <th>Descrição</th>
                <th>Cobrado</th>
                <th>Taxa</th>
                <th>Imposto</th>
                <th>{acao ? 'Líquido' : 'Valor'}</th>
                <th>Situação</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {[...linhas].sort((a, b) => String(a.vencimento).localeCompare(String(b.vencimento))).map((l) => {
                const atrasado = l.situacao === 'Pendente' && String(l.vencimento ?? '') < hoje;
                return (
                  <tr key={l.id} className="clicavel" onClick={() => irPara('financeiro', { aba: 'porprojeto', projeto: orc.id, id: l.id })}>
                    <td>
                      {dataBr(l.vencimento)}
                      {atrasado && <span className="selo alerta">vencido</span>}
                    </td>
                    <td>
                      <strong>{l.descricao as string}</strong>
                      {l.forma === 'cheque' && (l.cheque_numero || l.cheque_emissor || l.cheque_fornecedor) ? (
                        <span className="fino bloco">
                          Cheque {String(l.cheque_numero ?? '')} · emissor {String(l.cheque_emissor ?? '—')} · fornecedor {String(l.cheque_fornecedor ?? '—')}
                        </span>
                      ) : null}
                    </td>
                    <td className="valor">{l.valor_bruto != null ? reais(l.valor_bruto) : '—'}</td>
                    <td className="valor">{l.taxa_valor ? `− ${reais(l.taxa_valor)}` : '—'}</td>
                    <td className="valor">{l.imposto_valor ? `− ${reais(l.imposto_valor)}` : '—'}</td>
                    <td className={`valor ${l.tipo === 'Despesa' ? 'negativo' : 'positivo'}`}>{reais(l.valor)}</td>
                    <td>{l.situacao === 'Liquidado' ? `${l.tipo === 'Receita' ? 'Recebido' : 'Pago'} ${dataBr(l.data_liquidacao)}` : 'A receber'}</td>
                    <td className="acoes-linha" onClick={(e) => e.stopPropagation()}>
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
                          {l.tipo === 'Receita' ? 'Recebido hoje' : 'Pago hoje'}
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
  );

  return (
    <>
      <p>
        <button className="link" onClick={() => irPara('financeiro', { aba: 'porprojeto' })}>
          ← Projetos
        </button>
      </p>
      <h2>{nomeDoCliente(orc.cliente_id)}</h2>
      <p className="lead">{tituloOrcamento(orc)}</p>
      <p className="fino">
        Aprovado em {dataBr(orc.data_aprovacao)} · venda {reais(vendaAprovada(p.o))}
        {projetoProducao ? <> · <a href={`#/producao?id=${projetoProducao.id}`}>abrir na produção</a></> : ''}
      </p>
      <div className="grade-cartoes indicadores">
        <Cartao rotulo="Recebido" valor={reais(p.recebido)} nota="já descontadas as taxas" />
        <Cartao rotulo="A receber" valor={reais(p.aReceber)} />
        <Cartao rotulo="Despesas" valor={reais(p.gasto)} nota="materiais, horas extras e outras" />
        <Cartao rotulo="Saldo previsto" valor={reais(p.saldo)} nota={`já em caixa: ${reais(p.realizado)}`} />
      </div>
      {erro && <p className="erro">{erro}</p>}
      {aberto && aberto.orcamento_id === orc.id && (
        <EditorRegistro
          tabela="lancamentos"
          registro={aberto}
          campos={CAMPOS_LANCAMENTO}
          titulo="Lançamento"
          aoFechar={voltar}
          aoExcluir={voltar}
          extra={(valor, mudar) => <ExtrasDoLancamento valor={valor} mudar={mudar} impostoDoOrcamento={impostoDe(aberto)} />}
        />
      )}
      {tabela('Recebimentos', p.receitas, 'receber')}
      {tabela('Despesas do projeto', p.despesas)}
      <div className="acoes" style={{ justifyContent: 'flex-start' }}>
        <button className="secundario" onClick={() => setNovo(!novo)}>
          {novo ? 'Fechar' : 'Novo lançamento neste projeto'}
        </button>
      </div>
      {novo && (
        <FormularioNovo
          tabela="lancamentos"
          titulo="Novo lançamento do projeto"
          campos={CAMPOS_LANCAMENTO}
          iniciais={{ tipo: 'Receita', situacao: 'Pendente', vencimento: hoje, orcamento_id: orc.id }}
          rotuloBotao="Lançar"
          aoCriar={() => setNovo(false)}
          extra={(valores, mudar) => <ExtrasDoLancamento valor={(c) => valores[c]} mudar={mudar} impostoDoOrcamento={impostoDoOrcamento} />}
        />
      )}
      {projetoProducao ? <NotasFiscais producaoId={projetoProducao.id} /> : <p className="fino">As notas fiscais aparecem aqui quando o projeto entra na produção.</p>}
    </>
  );
}
