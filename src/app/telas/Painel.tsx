// Painel: cada perfil vê os indicadores das suas áreas (como o painel do v84).
// Administração: tudo, com fluxo de caixa, entregas por equipe e fluxos de entregas e recebimentos.
// Vendas: clientes, orçamentos, aprovações, produção, entregas e estoque baixo (sem o financeiro).
// Almoxarifado: estoque baixo, lançamentos de hoje e projetos em produção.

import { useState } from 'react';
import type { UsuarioAtual } from '../../shared/api';
import { NOME_PERFIL } from '../../shared/opcoes';
import { useConexao, useTabela } from '../dados';
import { GraficoTabela } from '../componentes/Grafico';
import { data as dataBr, reais } from '../formato';
import { hojeEmSaoPaulo } from '../../regras';
import { cashFlowForYear, deliveredProjectTotals, monthlyFlow, reportMonths } from '../../regras/nucleo/relatorios';
import { entregasDaProducao, paraRelatorio, resumoDoCaixa } from '../../regras/financeiro';
import { useOrcamentos } from './orcamentos/dados';
import { anosDe, useResumoDosProjetos, vendaAprovada } from './financeiro/dados';
import { qtd, useEstoque } from './estoque/dados';

function Numero({ valor, rotulo, href, alerta }: { valor: string | number; rotulo: string; href?: string; alerta?: boolean }) {
  const conteudo = (
    <>
      <strong>{valor}</strong>
      <span>{rotulo}</span>
    </>
  );
  return href ? (
    <a className={`numero ${alerta ? 'numero-alerta' : ''}`} href={href}>
      {conteudo}
    </a>
  ) : (
    <div className={`numero ${alerta ? 'numero-alerta' : ''}`}>{conteudo}</div>
  );
}

function EstoqueBaixo({ limite = 8 }: { limite?: number }) {
  const estoque = useEstoque();
  const baixos = estoque.doEstoque.filter((m) => estoque.baixo(m)).sort((a, b) => estoque.saldoDe(a.id) - estoque.saldoDe(b.id));
  return (
    <div className="cartao">
      <div className="barra-titulo">
        <h2>Estoque baixo</h2>
        <a href="#/estoque">Ver estoque</a>
      </div>
      {!estoque.carregado ? (
        <p className="fino">Carregando…</p>
      ) : baixos.length ? (
        <table className="tabela compacta">
          <tbody>
            {baixos.slice(0, limite).map((m) => (
              <tr key={m.id} className="clicavel" onClick={() => (location.hash = `/estoque?id=${m.id}`)}>
                <td>{m.nome as string}</td>
                <td className="valor">
                  {qtd(estoque.saldoDe(m.id), m.unidade)} <span className="fino">mín. {m.estoque_minimo == null ? 0 : qtd(Number(m.estoque_minimo))}</span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="fino">Nenhum material abaixo do mínimo.</p>
      )}
      {baixos.length > limite && <p className="fino">E mais {baixos.length - limite}.</p>}
    </div>
  );
}

function PainelAlmoxarifado() {
  const estoque = useEstoque();
  const producao = useTabela('producao');
  const hoje = hojeEmSaoPaulo();
  const deHoje = estoque.movimentacoes.lista.filter((m) => m.data === hoje);
  const emProducao = producao.lista.filter((p) => p.etapa !== 'Concluído').sort((a, b) => String(a.nome_projeto).localeCompare(String(b.nome_projeto), 'pt-BR'));
  return (
    <>
      <div className="numeros">
        <Numero valor={estoque.carregado ? estoque.doEstoque.filter((m) => estoque.baixo(m)).length : '…'} rotulo="itens com estoque baixo" href="#/estoque" alerta />
        <Numero valor={estoque.carregado ? deHoje.filter((m) => m.sentido === 'entrada').length : '…'} rotulo="entradas hoje" href="#/entrada-saida" />
        <Numero valor={estoque.carregado ? deHoje.filter((m) => m.sentido === 'saida').length : '…'} rotulo="saídas hoje" href="#/entrada-saida" />
        <Numero valor={producao.carregada ? emProducao.length : '…'} rotulo="projetos em produção" href="#/producao" />
      </div>
      <div className="grade-duas">
        <EstoqueBaixo />
        <div className="cartao">
          <h2>Projetos em produção</h2>
          {emProducao.length ? (
            <table className="tabela compacta">
              <tbody>
                {emProducao.map((p) => (
                  <tr key={p.id}>
                    <td>{p.nome_projeto as string}</td>
                    <td className="fino">{p.etapa as string}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="fino">Nenhum projeto em produção.</p>
          )}
        </div>
      </div>
    </>
  );
}

function Graficos({ admin }: { admin: boolean }) {
  const { lista: resumos } = useResumoDosProjetos();
  const lancamentos = useTabela('lancamentos', admin);
  const equipes = useTabela('equipes');
  const producao = useTabela('producao');
  const { lista: orcamentos } = useOrcamentos();
  const hoje = hojeEmSaoPaulo();
  const atual = hoje.slice(0, 4);
  const [ano, setAno] = useState(atual);
  const nomes = equipes.lista.filter((e) => e.ativa !== false).map((e) => String(e.nome)).sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const porProducao = new Map(resumos.map((r) => [r.projeto.p.id, r]));
  const entregas = entregasDaProducao(producao.lista as never, (id) => {
    const r = porProducao.get(id);
    return { equipe: r?.projeto.equipe?.nome as string | undefined, prazo: r?.projeto.prazo || undefined };
  });
  const liquidados = admin ? lancamentos.lista.filter((l) => l.situacao === 'Liquidado').map(paraRelatorio) : [];
  const anos = anosDe([...liquidados.map((l) => l.settledOn), ...entregas.map((e) => e.date)], atual);
  const doAno = entregas.filter((e) => e.date?.startsWith(ano + '-')).map((e) => ({ team: e.team, value: porProducao.get(e.producaoId)?.venda }));
  const porEquipe = deliveredProjectTotals(nomes, doAno);
  const semValor = porEquipe.reduce((t, r) => t + r.missingValue, 0);
  const semEquipe = doAno.filter((e) => !nomes.includes(e.team ?? '')).length;
  // Fluxos dos últimos 3 meses e próximos 2 (como o v84).
  const meses = reportMonths(hoje);
  const comProducao = new Set(producao.lista.map((p) => p.orcamento_id).filter(Boolean));
  const pendentes = [
    ...resumos.filter((r) => r.projeto.p.etapa !== 'Concluído').map((r) => ({ date: r.projeto.prazo || undefined, value: 1 })),
    ...orcamentos
      .filter((o) => (o.orcamento.situacao === 'Aprovado' || o.orcamento.situacao === 'Parcialmente aprovado') && !comProducao.has(o.orcamento.id))
      .map((o) => ({ date: o.entrega || undefined, value: 1 })),
  ];
  const fluxoEntregas = monthlyFlow(meses, entregas.map((e) => ({ date: e.date, value: 1 })), pendentes);
  const receitas = admin ? lancamentos.lista.filter((l) => l.tipo === 'Receita').map(paraRelatorio) : [];
  const fluxoRecebimentos = monthlyFlow(
    meses,
    receitas.filter((r) => r.status === 'Liquidado').map((r) => ({ date: r.settledOn, value: r.amount })),
    receitas.filter((r) => r.status === 'Pendente').map((r) => ({ date: r.date, value: r.amount })),
  );
  const semData = entregas.filter((e) => !e.date).length;
  return (
    <>
      <div className="cartao">
        <div className="linha-titulo-filtro">
          <h2>Indicadores do ano</h2>
          <label className="campo">
            <span className="campo-rotulo">Ano dos gráficos</span>
            <select value={ano} onChange={(e) => setAno(e.target.value)}>
              {anos.map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
          </label>
        </div>
        {admin && (
          <>
            <h3>Fluxo de caixa mensal</h3>
            <GraficoTabela titulo={`Fluxo de caixa de ${ano}`} linhas={cashFlowForYear(ano, liquidados).map((l) => ({ rotulo: l.label, valores: l.values }))} series={['Entradas recebidas', 'Saídas pagas']} formato={reais} />
            <p className="fino nota-relatorio">Lançamentos liquidados no Financeiro, pela data de pagamento ou recebimento.</p>
          </>
        )}
        <h3>Entregas por equipe</h3>
        <GraficoTabela titulo={`Projetos entregues em ${ano}`} rotuloLinha="Equipe" linhas={porEquipe.map((r) => ({ rotulo: r.label, valores: [r.count] }))} series={['Projetos entregues']} formato={(v) => String(v ?? 0)} />
        {admin && (
          <GraficoTabela titulo={`Valor entregue em ${ano}`} rotuloLinha="Equipe" linhas={porEquipe.map((r) => ({ rotulo: r.label, valores: [r.value] }))} series={['Valor dos projetos entregues']} formato={reais} />
        )}
        <p className="fino nota-relatorio">
          Projetos concluídos no ano selecionado.{admin ? ' O valor vem do orçamento aprovado.' : ''}
          {admin && semValor ? ' Projetos sem valor aprovado entram na contagem e ficam fora da soma.' : ''}
          {semEquipe ? ` ${semEquipe} projeto(s) sem equipe ficaram fora do comparativo.` : ''}
        </p>
      </div>
      <div>
        <div className="cartao">
          <h2>Fluxo de entregas</h2>
          <GraficoTabela titulo="Entregas por mês" linhas={fluxoEntregas.map((l) => ({ rotulo: l.label, valores: l.values }))} series={['Entregues', 'Em aberto pelo prazo']} formato={(v) => String(v ?? 0)} />
          <p className="fino nota-relatorio">
            Entregas pela data de conclusão; projetos em aberto pelo prazo.{semData ? ` ${semData} entrega(s) sem data ficaram fora.` : ''}
          </p>
        </div>
        {admin && (
          <div className="cartao">
            <h2>Fluxo de recebimentos</h2>
            <GraficoTabela titulo="Recebimentos por mês" linhas={fluxoRecebimentos.map((l) => ({ rotulo: l.label, valores: l.values }))} series={['Recebido', 'A receber pelo vencimento']} formato={reais} />
            <p className="fino nota-relatorio">Recebimentos pela data de liquidação; valores em aberto pelo vencimento.</p>
          </div>
        )}
      </div>
    </>
  );
}

function PainelGestao({ admin }: { admin: boolean }) {
  const clientes = useTabela('clientes');
  const briefings = useTabela('briefings');
  const lancamentos = useTabela('lancamentos', admin);
  const { lista: orcamentos, carregado } = useOrcamentos();
  const { lista: resumos, carregada, hoje } = useResumoDosProjetos();
  const estoque = useEstoque();
  const aprovados = orcamentos.filter((o) => o.orcamento.situacao === 'Aprovado' || o.orcamento.situacao === 'Parcialmente aprovado');
  const enviados = orcamentos.filter((o) => o.orcamento.situacao === 'Enviado');
  const emProducao = resumos.filter((r) => r.projeto.p.etapa !== 'Concluído');
  const atrasados = emProducao.filter((r) => r.projeto.atrasado);
  const caixa = resumoDoCaixa(lancamentos.lista);
  const aguardandoCusto = estoque.movimentacoes.lista.filter((m) => m.sentido === 'entrada' && m.custo_unitario == null).length;
  const proximas = emProducao
    .filter((r) => r.projeto.prazo)
    .sort((a, b) => String(a.projeto.prazo).localeCompare(String(b.projeto.prazo)))
    .slice(0, 6);
  const c = (v: number | string, pronto: boolean) => (pronto ? v : '…');
  return (
    <>
      <div className="numeros">
        <Numero valor={c(clientes.lista.length, clientes.carregada)} rotulo="clientes" href="#/clientes" />
        <Numero valor={c(briefings.lista.length, briefings.carregada)} rotulo="briefings" href="#/briefings" />
        <Numero valor={c(enviados.length, carregado)} rotulo="orçamentos enviados aguardando resposta" href="#/orcamentos" />
        <Numero valor={c(reais(aprovados.reduce((t, o) => t + (vendaAprovada(o) ?? 0), 0)), carregado)} rotulo={`em vendas aprovadas (${aprovados.length})`} href="#/orcamentos" />
        <Numero valor={c(emProducao.length, carregada)} rotulo="projetos em produção" href="#/producao" />
        <Numero valor={c(atrasados.length, carregada)} rotulo="projetos atrasados" href="#/producao" alerta={atrasados.length > 0} />
        {admin && <Numero valor={c(reais(caixa.aReceber), lancamentos.carregada)} rotulo="a receber" href="#/financeiro" />}
        {admin && <Numero valor={c(reais(caixa.aPagar), lancamentos.carregada)} rotulo="a pagar" href="#/financeiro" />}
        <Numero valor={c(estoque.doEstoque.filter((m) => estoque.baixo(m)).length, estoque.carregado)} rotulo="itens com estoque baixo" href="#/estoque" alerta />
        {admin && <Numero valor={c(aguardandoCusto, estoque.carregado)} rotulo="entradas aguardando custo" href="#/aguardando-custo" alerta={aguardandoCusto > 0} />}
      </div>
      <div className="grade-duas">
        <div className="cartao">
          <div className="barra-titulo">
            <h2>Próximas entregas</h2>
            <a href="#/agenda">Agenda</a>
          </div>
          {proximas.length ? (
            <table className="tabela compacta">
              <tbody>
                {proximas.map((r) => (
                  <tr key={r.projeto.p.id} className="clicavel" onClick={() => (location.hash = `/producao?id=${r.projeto.p.id}`)}>
                    <td>
                      {(r.projeto.cliente?.nome as string) ?? (r.projeto.p.nome_projeto as string)}
                      <span className="fino bloco">
                        {r.projeto.p.etapa as string}
                        {r.projeto.equipe ? ` · Equipe ${r.projeto.equipe.nome}` : ''}
                      </span>
                    </td>
                    <td className="valor">
                      {dataBr(r.projeto.prazo)}
                      {r.projeto.prazo < hoje && <span className="selo alerta">atrasado</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="fino">Nenhum projeto em produção com prazo.</p>
          )}
        </div>
        <EstoqueBaixo limite={6} />
      </div>
      <Graficos admin={admin} />
    </>
  );
}

export function Painel({ usuario }: { usuario: UsuarioAtual }) {
  const conexao = useConexao();
  return (
    <section className="pagina">
      <h1>Olá, {usuario.nome.split(' ')[0]}</h1>
      <p className="lead">
        Perfil {NOME_PERFIL[usuario.perfil]} · {conexao === 'conectado' ? 'conectado em tempo real' : 'conectando…'}
      </p>
      {usuario.perfil === 'almoxarifado' ? <PainelAlmoxarifado /> : <PainelGestao admin={usuario.perfil === 'administrador'} />}
    </section>
  );
}
