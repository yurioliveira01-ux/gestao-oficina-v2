// Relatórios de equipe (administrador): projetos em andamento (início, tempo para finalizar) e, por mês, entregas, valor e lucro direto, custo mensal
// (regular + horas extras das despesas extras), pontualidade e manutenções/pós-vendas. Mesmas contas do v84.

import { useEffect, useRef, useState } from 'react';
import { maisRecentes } from '../ordem';
import type { Registro } from '../../shared/tabelas';
import { dados, useConexao, useTabela } from '../dados';
import { mensagemDeErro } from '../componentes/Formulario';
import { GraficoTabela, Proporcao } from '../componentes/Grafico';
import { data as dataBr, lerNumero, reais } from '../formato';
import { diaEmSaoPaulo } from '../../regras/painel';
import { hojeEmSaoPaulo } from '../../regras';
import { cents, itemTotal } from '../../regras/nucleo/precificacao';
import { inMonth, teamPerformance } from '../../regras/nucleo/relatorios';
import { entregasDaProducao } from '../../regras/financeiro';
import { useResumoDosProjetos } from './financeiro/dados';
import { ProjetosEmAndamento } from './ProjetosEmAndamento';
import { ProjetosFinalizados } from './ProjetosFinalizados';
import { usePlanoDeEquipes } from './plano';

/** Soma que só existe quando todos os valores existem (um traço indica dado pendente, como no v84). */
const somaCompleta = (valores: (number | undefined)[]) => (valores.every((v) => Number.isFinite(v)) ? cents(valores.reduce<number>((t, v) => t + (v as number), 0)) : undefined);

function CustoRegular({ equipe, mes, registro, padrao }: { equipe: Registro; mes: string; registro?: Registro; padrao?: number }) {
  const conexao = useConexao();
  const atual = typeof registro?.valor === 'number' ? registro.valor : undefined;
  const [texto, setTexto] = useState(atual === undefined ? '' : String(atual));
  const [erro, setErro] = useState<string | null>(null);
  const [salvo, setSalvo] = useState(false);
  const editando = useRef(false);
  // Outra pessoa alterou o valor (tempo real): atualiza o campo se ninguém estiver digitando nele.
  useEffect(() => {
    if (!editando.current) setTexto(atual === undefined ? '' : String(atual));
  }, [atual]);
  const gravar = async () => {
    editando.current = false;
    const t = texto.trim();
    const valor = lerNumero(t);
    if (valor !== null && !(valor >= 0)) return setErro('Valor inválido.');
    if (valor === atual || (valor === null && atual === undefined)) return;
    setErro(null);
    try {
      if (valor === null && registro) await dados.excluir('custos_mensais_equipe', registro);
      else if (registro) await dados.alterar('custos_mensais_equipe', registro, { valor });
      else if (valor !== null) await dados.criar('custos_mensais_equipe', { equipe_id: equipe.id, mes, valor });
      setSalvo(true);
      setTimeout(() => setSalvo(false), 1500);
    } catch (e) {
      setErro(mensagemDeErro(e));
    }
  };
  return (
    <>
      <input
        aria-label={`Custo regular de ${equipe.nome} em ${mes}`}
        inputMode="decimal"
        value={texto}
        disabled={conexao !== 'conectado'}
        placeholder={padrao !== undefined ? `padrão ${reais(padrao)}` : '—'}
        onChange={(e) => ((editando.current = true), setTexto(e.target.value))}
        onBlur={() => void gravar()}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      {salvo && <span className="fino"> Salvo</span>}
      {erro && <span className="erro">{erro}</span>}
    </>
  );
}

export function RelatoriosEquipe() {
  const [mes, setMes] = useState(hojeEmSaoPaulo().slice(0, 7));
  const { lista: resumos, carregada, hoje, cal } = useResumoDosProjetos();
  const { porOrcamento: agenda } = usePlanoDeEquipes();
  const equipesT = useTabela('equipes');
  const custos = useTabela('custos_mensais_equipe');
  const extras = useTabela('despesas_extras');
  const producao = useTabela('producao');
  const posvenda = useTabela('posvenda');
  const equipes = equipesT.lista.filter((e) => e.ativa !== false).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  const nomes = equipes.map((e) => String(e.nome));
  const nomeEquipe = (id: unknown) => equipesT.lista.find((e) => e.id === id)?.nome as string | undefined;
  const porProducao = new Map(resumos.map((r) => [r.projeto.p.id, r]));
  const entregas = entregasDaProducao(producao.lista as never, (id) => {
    const r = porProducao.get(id);
    return { equipe: r?.projeto.equipe?.nome as string | undefined, prazo: r?.projeto.prazo || undefined };
  });
  const doMes = entregas.filter((e) => inMonth(e.date, mes));
  const concluidos = doMes
    .map((e) => ({ entrega: e, resumo: porProducao.get(e.producaoId), registro: producao.lista.find((p) => p.id === e.producaoId)! }))
    .sort((a, b) => maisRecentes(a.registro, b.registro));
  const linhaDaEquipe = (nome: string, lista: typeof concluidos) => ({ equipe: nome, quantos: lista.length, venda: somaCompleta(lista.map((c) => c.resumo?.financas?.sale)), lucro: somaCompleta(lista.map((c) => c.resumo?.financas?.profit)) });
  const porEquipe = nomes.map((n) => linhaDaEquipe(n, concluidos.filter((c) => c.entrega.team === n)));
  // Concluídos do mês sem equipe (ou de equipe que não está mais ativa) entram numa linha própria, para o total fechar.
  const semEquipeNoMes = concluidos.filter((c) => !nomes.includes(c.entrega.team ?? ''));
  const linhasPorEquipe = semEquipeNoMes.length ? [...porEquipe, linhaDaEquipe('Sem equipe', semEquipeNoMes)] : porEquipe;
  // Horas extras: despesas extras do tipo hora extra com data no mês, pela equipe do lançamento (ou do projeto).
  const equipeDoProjeto = (producaoId: unknown) => porProducao.get(String(producaoId))?.projeto.equipe?.nome as string | undefined;
  const horasExtras = extras.lista.filter((x) => x.tipo === 'hora-extra' && inMonth(x.data ?? diaEmSaoPaulo(x.criado_em), mes));
  const custoMensal = equipes.map((e) => {
    const nome = String(e.nome);
    const registros = horasExtras.filter((x) => (nomeEquipe(x.equipe_id) ?? equipeDoProjeto(x.producao_id)) === nome);
    const valores = registros.map((x) => (typeof x.quantidade === 'number' && typeof x.valor_unitario === 'number' ? itemTotal({ qty: x.quantidade, cost: x.valor_unitario, loss: 0 }) : undefined));
    const extrasMes = somaCompleta(valores);
    const registro = custos.lista.find((c) => c.equipe_id === e.id && c.mes === mes);
    const padrao = typeof e.custo_mensal === 'number' ? e.custo_mensal : undefined;
    const base = typeof registro?.valor === 'number' ? registro.valor : padrao;
    return { equipe: e, registro, padrao, base, extras: extrasMes, total: Number.isFinite(base) && Number.isFinite(extrasMes) ? cents(base! + extrasMes!) : undefined };
  });
  const rendimento = teamPerformance(nomes, doMes);
  const semClassificar = doMes.filter((e) => !e.date || !nomes.includes(e.team ?? '')).length;
  const servicos = posvenda.lista
    .filter((r) => (r.tipo === 'Manutenção' || r.tipo === 'Pós-venda') && inMonth(r.data, mes))
    .sort(maisRecentes);
  const titulo = (r: (typeof concluidos)[number]) => (r.resumo?.projeto.cliente?.nome as string) ?? (producao.lista.find((p) => p.id === r.entrega.producaoId)?.nome_projeto as string) ?? 'Projeto';
  return (
    <section className="pagina">
      <div className="linha-titulo-filtro">
        <h1>Relatórios de equipe</h1>
        <label className="campo">
          <span className="campo-rotulo">Mês dos relatórios</span>
          <input type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
        </label>
      </div>
      {!carregada ? (
        <p className="fino">Carregando…</p>
      ) : (
        <>
          <ProjetosEmAndamento resumos={resumos} hoje={hoje} cal={cal} agenda={agenda} />
          <ProjetosFinalizados resumos={resumos} />
          <div>
            <div className="cartao">
              <h2>Entregas por equipe no mês</h2>
              <div className="rolagem">
                <table className="tabela compacta">
                  <thead>
                    <tr>
                      <th>Equipe</th>
                      <th>Projetos concluídos</th>
                      <th>Valor entregue</th>
                      <th>Lucro direto</th>
                    </tr>
                  </thead>
                  <tbody>
                    {linhasPorEquipe.map((r) => (
                      <tr key={r.equipe}>
                        <td>{r.equipe}</td>
                        <td className="valor">{r.quantos}</td>
                        <td className="valor">{reais(r.venda)}</td>
                        <td className="valor">{reais(r.lucro)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="fino nota-relatorio">Os valores usam o resumo financeiro de cada projeto. Um traço indica dado pendente (diária da equipe, dias trabalhados ou valor aprovado).</p>
            </div>
            <div className="cartao">
              <h2>Rendimento e pontualidade</h2>
              <GraficoTabela
                titulo="Entregas registradas e pontualidade por equipe"
                rotuloLinha="Equipe"
                series={['Entregas no mês']}
                formato={(v) => String(v ?? 0)}
                extra="No prazo"
                linhas={rendimento.map((r) => ({ rotulo: r.label, valores: r.values, extra: <Proporcao parte={r.onTime} total={r.comparable} /> }))}
              />
              <p className="fino nota-relatorio">
                A pontualidade compara a data da conclusão com o prazo registrado na conclusão.
                {semClassificar ? ` ${semClassificar} entrega(s) sem data ou sem equipe ficaram fora.` : ''}
              </p>
            </div>
          </div>
          <div className="cartao">
            <h2>Custo mensal das equipes</h2>
            <div className="rolagem">
              <table className="tabela compacta">
                <thead>
                  <tr>
                    <th>Equipe</th>
                    <th>Custo regular (R$)</th>
                    <th>Horas extras</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {custoMensal.map((c) => (
                    <tr key={c.equipe.id + mes}>
                      <td>{c.equipe.nome as string}</td>
                      <td>
                        <CustoRegular key={`${c.equipe.id}-${mes}`} equipe={c.equipe} mes={mes} registro={c.registro} padrao={c.padrao} />
                        {!c.registro && c.padrao !== undefined && <span className="fino bloco">usando o padrão da equipe</span>}
                      </td>
                      <td className="valor">{reais(c.extras)}</td>
                      <td className="valor">
                        <strong>{reais(c.total)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="fino nota-relatorio">
              O custo regular é o do mês (em branco, vale o custo mensal padrão de Configurações → Equipes). As horas extras vêm das despesas extras dos projetos, pela data do lançamento.
            </p>
          </div>
          <div className="cartao">
            <h2>Comparativo do valor entregue</h2>
            <GraficoTabela titulo="Valor dos projetos entregues por equipe" rotuloLinha="Equipe" series={['Valor dos projetos entregues']} formato={reais} linhas={porEquipe.map((r) => ({ rotulo: r.equipe, valores: [r.venda] }))} />
          </div>
          <div className="cartao">
            <h2>Projetos concluídos no mês</h2>
            {concluidos.length ? (
              <div className="rolagem">
                <table className="tabela compacta">
                  <thead>
                    <tr>
                      <th>Equipe</th>
                      <th>Projeto</th>
                      <th>Conclusão</th>
                      <th>Prazo</th>
                      <th>Valor entregue</th>
                      <th>Lucro direto</th>
                      <th>Dias trabalhados</th>
                    </tr>
                  </thead>
                  <tbody>
                    {concluidos.map((c) => (
                      <tr key={c.entrega.producaoId} className="clicavel" onClick={() => (location.hash = `/producao?id=${c.entrega.producaoId}&aba=resultado`)}>
                        <td>{c.entrega.team ?? 'Sem equipe'}</td>
                        <td>{titulo(c)}</td>
                        <td>{dataBr(c.entrega.date)}</td>
                        <td>
                          {dataBr(c.entrega.due)}
                          {c.entrega.due && c.entrega.date && c.entrega.date > c.entrega.due && <span className="selo alerta">atrasou</span>}
                        </td>
                        <td className="valor">{reais(c.resumo?.financas?.sale)}</td>
                        <td className="valor">{reais(c.resumo?.financas?.profit)}</td>
                        <td className="valor">{typeof c.resumo?.projeto.p.dias_trabalhados === 'number' ? (c.resumo.projeto.p.dias_trabalhados as number) : '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="fino">Nenhum projeto concluído com data no mês selecionado.</p>
            )}
          </div>
          <div className="cartao">
            <h2>Manutenções e pós-venda no mês</h2>
            {servicos.length ? (
              <div className="rolagem">
                <table className="tabela compacta">
                  <thead>
                    <tr>
                      <th>Equipe</th>
                      <th>Serviço</th>
                      <th>Cliente ou projeto</th>
                      <th>Data</th>
                      <th>Situação</th>
                      <th>Descrição</th>
                    </tr>
                  </thead>
                  <tbody>
                    {servicos.map((r) => (
                      <tr key={r.id} className="clicavel" onClick={() => (location.hash = `/posvenda?id=${r.id}`)}>
                        <td>{nomeEquipe(r.equipe_id) ?? 'Sem equipe'}</td>
                        <td>{r.tipo as string}</td>
                        <td>{r.nome as string}</td>
                        <td>{dataBr(r.data)}</td>
                        <td>{r.situacao as string}</td>
                        <td>{(r.descricao as string) ?? ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="fino">Nenhum serviço registrado no mês selecionado.</p>
            )}
            <p>
              <a href="#/agenda">Agendar manutenção ou pós-venda na agenda das equipes</a>
            </p>
          </div>
        </>
      )}
    </section>
  );
}
