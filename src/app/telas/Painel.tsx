// Painel: cada perfil vê os indicadores das suas áreas. Tudo vem das listas em tempo real,
// então os números e gráficos se atualizam sozinhos quando alguém lança algo (e o "hoje" vira à meia-noite).
// Administração: tudo, com os gráficos do caixa (velas, receita × gastos, receita × receita líquida),
//   entregas por equipe (quantidade e valor) e os fluxos de entregas e recebimentos.
// Vendas: clientes novos sem orçamento, orçamentos, produção, entregas por equipe (quantidade) e estoque baixo,
//   sem nenhum valor do financeiro.
// Almoxarifado: estoque baixo, lançamentos de hoje e projetos em produção.

import { useEffect, useState, type ReactNode } from 'react';
import { maisRecentes } from '../ordem';
import type { UsuarioAtual } from '../../shared/api';
import { NOME_PERFIL } from '../../shared/opcoes';
import { useConexao, useTabela } from '../dados';
import { useClienteDoProjeto } from '../projetos';
import { GraficoTabela } from '../componentes/Grafico';
import { CartaoGrafico, GraficoColunas, GraficoLinhas, GraficoVelas, TabelaDoGrafico, corDaSerie, reaisCurto, rotuloReais } from '../componentes/Graficos';
import { clientesNovosSemOrcamento, entregasPorEquipe, mesesDoAno, receitaEGastos, velasDoCaixa } from '../../regras/painel';
import { data as dataBr, reais } from '../formato';
import { hojeEmSaoPaulo } from '../../regras';
import { monthlyFlow, reportMonths } from '../../regras/nucleo/relatorios';
import { entregasDaProducao, paraRelatorio, resumoDoCaixa } from '../../regras/financeiro';
import { useOrcamentos, type Orcamento } from './orcamentos/dados';
import { anosDe, useResumoDosProjetos, vendaAprovada, type ResumoProjeto } from './financeiro/dados';
import { qtd, useEstoque } from './estoque/dados';

function Numero({ valor, rotulo, href, alerta }: { valor: string | number; rotulo: string; href?: string; alerta?: boolean }) {
  const conteudo = (
    <>
      <strong className={String(valor).length > 9 ? 'longo' : undefined}>{valor}</strong>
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
  const baixos = estoque.doEstoque.filter((m) => estoque.baixo(m)).sort(maisRecentes);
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
  const nomeProjeto = useClienteDoProjeto();
  const hoje = hojeEmSaoPaulo();
  const deHoje = estoque.movimentacoes.lista.filter((m) => m.data === hoje);
  const emProducao = producao.lista.filter((p) => p.etapa !== 'Concluído').sort(maisRecentes);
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
                    <td>{nomeProjeto.rotulo(p)}</td>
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

/** "Hoje" em São Paulo, que vira sozinho à meia-noite (o painel fica aberto o dia todo). */
function useHoje() {
  const [hoje, setHoje] = useState(hojeEmSaoPaulo);
  useEffect(() => {
    const t = setInterval(() => setHoje(hojeEmSaoPaulo()), 60_000);
    return () => clearInterval(t);
  }, []);
  return hoje;
}

const diasAtras = (dia: string, hoje: string) => {
  const n = Math.round((Date.parse(hoje + 'T12:00:00Z') - Date.parse(dia + 'T12:00:00Z')) / 86_400_000);
  return n <= 0 ? 'hoje' : n === 1 ? 'ontem' : `há ${n} dias`;
};

/** Clientes cadastrados nos últimos 7 dias que ainda não receberam orçamento. */
function ClientesNovos({ hoje }: { hoje: string }) {
  const clientes = useTabela('clientes');
  const orcamentos = useTabela('orcamentos');
  const lista = clientesNovosSemOrcamento(clientes.lista, orcamentos.lista, hoje);
  const pronto = clientes.carregada && orcamentos.carregada;
  const [todos, setTodos] = useState(false);
  const LIMITE = 6;
  return (
    <div className="cartao">
      <div className="barra-titulo cabecalho-grafico">
        <div>
          <h2>Clientes novos sem orçamento enviado</h2>
          <p className="fino subtitulo-grafico">Cadastrados nos últimos 7 dias{pronto ? ` · ${lista.length}` : ''}</p>
        </div>
        <a href="#/clientes">Clientes</a>
      </div>
      {!pronto ? (
        <p className="fino">Carregando…</p>
      ) : lista.length ? (
        <ul className="lista-clientes-novos">
          {(todos ? lista : lista.slice(0, LIMITE)).map(({ cliente, dia, rascunhos }) => (
            <li key={cliente.id}>
              <a href={`#/clientes?id=${cliente.id}`}>
                <span>
                  <strong>{cliente.nome as string}</strong>
                  <span className="fino">
                    Cadastrado {diasAtras(dia, hoje)} ({dataBr(dia)}){cliente.etapa ? ` · ${cliente.etapa as string}` : ''}
                  </span>
                </span>
                <span className={rascunhos ? 'selo' : 'selo alerta'}>{rascunhos ? `${rascunhos} em rascunho` : 'sem orçamento'}</span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="fino">Nenhum cliente novo esperando orçamento.</p>
      )}
      {lista.length > LIMITE && (
        <button className="link" onClick={() => setTodos(!todos)}>
          {todos ? 'Mostrar menos' : `Ver todos (${lista.length})`}
        </button>
      )}
      <p className="fino nota-relatorio">Saem da lista assim que um orçamento deles é marcado como Enviado (ou aprovado/recusado).</p>
    </div>
  );
}

/** Os três gráficos do caixa (só administração): velas, receita × gastos e receita × receita líquida. */
function GraficosDoCaixa({ ano, hoje, entregas }: { ano: string; hoje: string; entregas: ReactNode }) {
  const lancamentos = useTabela('lancamentos');
  const movimentos = lancamentos.lista.map(paraRelatorio);
  const { velas, saldoAntes } = velasDoCaixa(ano, movimentos, hoje);
  const meses = receitaEGastos(ano, movimentos, hoje);
  const categorias = mesesDoAno(ano);
  const comMovimento = velas.some((v) => v && v.lancamentos > 0);
  const vazio = !lancamentos.carregada
    ? 'Carregando…'
    : comMovimento || saldoAntes !== 0
      ? null
      : `Ainda não há lançamentos liquidados em ${ano}. Os gráficos se preenchem sozinhos conforme as contas são pagas e recebidas no Financeiro.`;
  const ultima = [...velas].reverse().find((v) => v !== null) ?? null;
  const soma = (k: 'receita' | 'gastos' | 'liquida') => meses.reduce((t, m) => t + (m[k] ?? 0), 0);
  const nomeMes = (i: number) => `${categorias[i]!.rotulo}/${ano.slice(2)}`;
  const fmt = (v: number | null) => (v === null ? '—' : reais(v));
  const margem = (i: number) => {
    const m = meses[i]!;
    return m.receita ? `Receita líquida = ${Math.round(((m.liquida ?? 0) / m.receita) * 100)}% da receita` : undefined;
  };
  return (
    <>
      <div className="grade-graficos">
        <CartaoGrafico
          titulo="Entradas e saídas do caixa"
          subtitulo={
            ultima ? (
              <>
                Saldo no fim de {nomeMes(velas.indexOf(ultima))}: <strong>{reais(ultima.fechamento)}</strong> ({ultima.resultado >= 0 ? '+' : ''}
                {reais(ultima.resultado)} no mês)
              </>
            ) : undefined
          }
          vazio={vazio}
          legenda={[
            { nome: 'Mês em alta (entrou mais do que saiu)', cor: 'var(--serie-1)' },
            { nome: 'Mês em baixa (saiu mais do que entrou)', cor: 'var(--serie-2)' },
          ]}
          nota="Cada vela é um mês: o corpo vai do saldo do começo ao do fim do mês, e os pavios marcam o maior e o menor saldo do mês. Lançamentos liquidados, pela data de pagamento ou recebimento."
          tabela={
            <TabelaDoGrafico
              titulo={`Caixa de ${ano}`}
              categorias={categorias}
              colunas={[
                { nome: 'Abertura', valores: velas.map((v) => fmt(v?.abertura ?? null)) },
                { nome: 'Entrou', valores: velas.map((v) => fmt(v?.entradas ?? null)), total: reais(soma('receita')) },
                { nome: 'Saiu', valores: velas.map((v) => fmt(v?.saidas ?? null)), total: reais(soma('gastos')) },
                { nome: 'Resultado', valores: velas.map((v) => fmt(v?.resultado ?? null)), total: reais(soma('liquida')) },
                { nome: 'Fechamento', valores: velas.map((v) => fmt(v?.fechamento ?? null)) },
                { nome: 'Máxima', valores: velas.map((v) => fmt(v?.maxima ?? null)) },
                { nome: 'Mínima', valores: velas.map((v) => fmt(v?.minima ?? null)) },
              ]}
            />
          }
        >
          <GraficoVelas velas={velas} categorias={categorias} descricao={`Velas do caixa por mês de ${ano}`} />
        </CartaoGrafico>
        <CartaoGrafico
          titulo="Receita × gastos por mês"
          subtitulo={`No ano: ${reais(soma('receita'))} de receita e ${reais(soma('gastos'))} de gastos`}
          vazio={vazio}
          legenda={[
            { nome: 'Receita (recebida)', cor: 'var(--serie-1)' },
            { nome: 'Gastos (pagos)', cor: 'var(--serie-2)' },
          ]}
          nota="Lançamentos liquidados no Financeiro, pela data de pagamento ou recebimento."
          tabela={
            <TabelaDoGrafico
              titulo={`Receita e gastos de ${ano}`}
              categorias={categorias}
              colunas={[
                { nome: 'Receita', valores: meses.map((m) => fmt(m.receita)), total: reais(soma('receita')) },
                { nome: 'Gastos', valores: meses.map((m) => fmt(m.gastos)), total: reais(soma('gastos')) },
              ]}
            />
          }
        >
          <GraficoColunas
            categorias={categorias}
            descricao={`Receita e gastos por mês de ${ano}`}
            series={[
              { id: 'receita', nome: 'Receita', cor: 'var(--serie-1)', valores: meses.map((m) => m.receita) },
              { id: 'gastos', nome: 'Gastos', cor: 'var(--serie-2)', valores: meses.map((m) => m.gastos) },
            ]}
            formato={reais}
            rotuloEixo={rotuloReais}
            rodapeDica={(i) => (meses[i]!.liquida === null ? undefined : `Receita líquida: ${reais(meses[i]!.liquida)}`)}
          />
        </CartaoGrafico>
      </div>
      <div className="grade-graficos">
        <CartaoGrafico
          titulo="Receita e receita líquida"
          subtitulo={`No ano: ${reais(soma('liquida'))} de receita líquida sobre ${reais(soma('receita'))} de receita`}
          vazio={vazio}
          legenda={[
            { nome: 'Receita', cor: 'var(--serie-1)', forma: 'linha' },
            { nome: 'Receita líquida (receita − gastos)', cor: 'var(--serie-3)', forma: 'linha' },
          ]}
          nota="Receita líquida = receita recebida menos os gastos pagos no mês. Abaixo da linha do zero, o mês gastou mais do que recebeu."
          tabela={
            <TabelaDoGrafico
              titulo={`Receita e receita líquida de ${ano}`}
              categorias={categorias}
              colunas={[
                { nome: 'Receita', valores: meses.map((m) => fmt(m.receita)), total: reais(soma('receita')) },
                { nome: 'Receita líquida', valores: meses.map((m) => fmt(m.liquida)), total: reais(soma('liquida')) },
                { nome: '% da receita', valores: meses.map((m) => (m.receita ? `${Math.round(((m.liquida ?? 0) / m.receita) * 100)}%` : '—')) },
              ]}
            />
          }
        >
          <GraficoLinhas
            categorias={categorias}
            descricao={`Receita e receita líquida por mês de ${ano}`}
            series={[
              { id: 'receita', nome: 'Receita', cor: 'var(--serie-1)', valores: meses.map((m) => m.receita) },
              { id: 'liquida', nome: 'Receita líquida', cor: 'var(--serie-3)', valores: meses.map((m) => m.liquida) },
            ]}
            formato={reais}
            rotuloEixo={rotuloReais}
            rodapeDica={margem}
          />
        </CartaoGrafico>
        {entregas}
      </div>
    </>
  );
}

/** Entregas de cada equipe por mês: quantidade de projetos (todos que veem o painel) ou valor (só administração). */
function EntregasPorEquipe({ ano, hoje, medida, resumos, carregada }: { ano: string; hoje: string; medida: 'quantidade' | 'valor'; resumos: ResumoProjeto[]; carregada: boolean }) {
  const producao = useTabela('producao');
  const equipes = useTabela('equipes');
  const porProducao = new Map(resumos.map((r) => [r.projeto.p.id, r]));
  const entregas = entregasDaProducao(producao.lista as never, (id) => {
    const r = porProducao.get(id);
    return { equipe: r?.projeto.equipe?.nome as string | undefined, prazo: r?.projeto.prazo || undefined };
  }).map((e) => ({ date: e.date, team: e.team, value: porProducao.get(e.producaoId)?.venda }));
  const series = entregasPorEquipe(ano, entregas, equipes.lista as never);
  const categorias = mesesDoAno(ano);
  const mesAtual = hoje.slice(0, 7);
  const futuro = (i: number) => categorias[i]!.chave > mesAtual;
  const valores = (s: (typeof series)[number]) => (medida === 'quantidade' ? s.quantidade : s.valor).map((v, i) => (futuro(i) && !v ? null : v));
  const total = series.reduce((t, s) => t + (medida === 'quantidade' ? s.totalQuantidade : s.totalValor), 0);
  const semValor = series.reduce((t, s) => t + s.semValor, 0);
  const semData = entregas.filter((e) => !e.date).length;
  const qtdTexto = (n: number) => `${n} projeto${n === 1 ? '' : 's'}`;
  const formato = medida === 'quantidade' ? (v: number) => qtdTexto(v) : (v: number) => reais(v);
  const titulo = medida === 'quantidade' ? 'Projetos entregues por equipe' : 'Valor entregue por equipe';
  return (
    <CartaoGrafico
      titulo={titulo}
      subtitulo={`${ano}: ${medida === 'quantidade' ? qtdTexto(total) : reais(total)} no total`}
      vazio={!carregada || !producao.carregada ? 'Carregando…' : total ? null : `Nenhum projeto concluído em ${ano} ainda.`}
      legenda={series.map((s) => ({
        nome: s.nome,
        cor: corDaSerie(s.cor),
        detalhe: medida === 'quantidade' ? String(s.totalQuantidade) : reaisCurto(s.totalValor),
      }))}
      nota={
        <>
          Projetos concluídos na Produção, pela data de conclusão, com a equipe registrada na conclusão.
          {medida === 'valor' ? ' O valor é o da venda aprovada no orçamento.' : ''}
          {medida === 'valor' && semValor ? ` ${qtdTexto(semValor)} sem valor aprovado ${semValor === 1 ? 'ficou' : 'ficaram'} fora da soma.` : ''}
          {semData ? ` ${qtdTexto(semData)} sem data de conclusão ${semData === 1 ? 'ficou' : 'ficaram'} fora.` : ''}
        </>
      }
      tabela={
        <TabelaDoGrafico
          titulo={`${titulo} em ${ano}`}
          categorias={categorias}
          colunas={[
            ...series.map((s) => ({
              nome: s.nome,
              valores: valores(s).map((v) => (v === null ? '—' : medida === 'quantidade' ? String(v) : reais(v))),
              total: medida === 'quantidade' ? String(s.totalQuantidade) : reais(s.totalValor),
            })),
            {
              nome: 'Total',
              valores: categorias.map((_, i) => {
                const t = series.reduce((x, s) => x + ((medida === 'quantidade' ? s.quantidade : s.valor)[i] ?? 0), 0);
                return futuro(i) && !t ? '—' : medida === 'quantidade' ? String(t) : reais(t);
              }),
              total: medida === 'quantidade' ? String(total) : reais(total),
            },
          ]}
        />
      }
    >
      <GraficoColunas
        categorias={categorias}
        empilhado
        inteira={medida === 'quantidade'}
        descricao={`${titulo} por mês de ${ano}`}
        series={series.map((s) => ({ id: s.id, nome: s.nome, cor: corDaSerie(s.cor), valores: valores(s) }))}
        formato={formato}
        rotuloEixo={medida === 'valor' ? rotuloReais : undefined}
      />
    </CartaoGrafico>
  );
}

/** Fluxos dos últimos 3 meses e dos próximos 2 (como o v84): entregas e, para a administração, recebimentos. */
function Fluxos({ admin, resumos, orcamentos }: { admin: boolean; resumos: ResumoProjeto[]; orcamentos: Orcamento[] }) {
  const lancamentos = useTabela('lancamentos', admin);
  const producao = useTabela('producao');
  const hoje = hojeEmSaoPaulo();
  const porProducao = new Map(resumos.map((r) => [r.projeto.p.id, r]));
  const entregas = entregasDaProducao(producao.lista as never, (id) => {
    const r = porProducao.get(id);
    return { equipe: r?.projeto.equipe?.nome as string | undefined, prazo: r?.projeto.prazo || undefined };
  });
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
    </>
  );
}

/** Filtro do ano (vale para todos os gráficos abaixo dele) e os gráficos de cada perfil. */
function Graficos({ admin, hoje, resumos, carregada, orcamentos }: { admin: boolean; hoje: string; resumos: ResumoProjeto[]; carregada: boolean; orcamentos: Orcamento[] }) {
  const lancamentos = useTabela('lancamentos', admin);
  const producao = useTabela('producao');
  const atual = hoje.slice(0, 4);
  const [ano, setAno] = useState(atual);
  const anos = anosDe(
    [...(admin ? lancamentos.lista.map((l) => l.data_liquidacao) : []), ...producao.lista.filter((p) => p.etapa === 'Concluído').map((p) => p.data_conclusao)],
    atual,
  );
  return (
    <>
      <div className="filtro-painel">
        <h2>Indicadores de {ano}</h2>
        <label className="campo">
          <span className="campo-rotulo">Ano dos gráficos</span>
          <select value={ano} onChange={(e) => setAno(e.target.value)}>
            {anos.map((a) => (
              <option key={a}>{a}</option>
            ))}
          </select>
        </label>
      </div>
      {admin ? (
        <>
          <GraficosDoCaixa ano={ano} hoje={hoje} entregas={<EntregasPorEquipe ano={ano} hoje={hoje} medida="quantidade" resumos={resumos} carregada={carregada} />} />
          <div className="grade-graficos">
            <EntregasPorEquipe ano={ano} hoje={hoje} medida="valor" resumos={resumos} carregada={carregada} />
            <div>
              <Fluxos admin resumos={resumos} orcamentos={orcamentos} />
            </div>
          </div>
        </>
      ) : (
        <div className="grade-graficos">
          <EntregasPorEquipe ano={ano} hoje={hoje} medida="quantidade" resumos={resumos} carregada={carregada} />
          <div>
            <Fluxos admin={false} resumos={resumos} orcamentos={orcamentos} />
          </div>
        </div>
      )}
    </>
  );
}

function PainelGestao({ admin }: { admin: boolean }) {
  const clientes = useTabela('clientes');
  const briefings = useTabela('briefings');
  const lancamentos = useTabela('lancamentos', admin);
  const { lista: orcamentos, carregado } = useOrcamentos();
  const { lista: resumos, carregada } = useResumoDosProjetos();
  const hoje = useHoje();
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
        <ClientesNovos hoje={hoje} />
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
      </div>
      <Graficos admin={admin} hoje={hoje} resumos={resumos} carregada={carregada} orcamentos={orcamentos} />
      <div className="grade-duas" style={{ marginTop: 18 }}>
        <EstoqueBaixo limite={6} />
      </div>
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
