import { useMemo, useState, useSyncExternalStore } from 'react';
import { maisRecentes } from '../ordem';
import { ETAPAS_PRODUCAO, TIPOS_DESPESA_EXTRA } from '../../shared/opcoes';
import type { Registro } from '../../shared/tabelas';
import { dados, useConexao, useTabela } from '../dados';
import { usePode, useUsuario } from '../sessao';
import { CampoAuto, CampoNumero, mensagemDeErro, useEdicao, TelaConflito, useExcluir } from '../componentes/Formulario';
import { EditorRegistro, FormularioNovo, combina } from '../componentes/Registro';
import { Anexos } from '../componentes/Anexos';
import { NotasFiscais } from '../componentes/NotasFiscais';
import { data, reais } from '../formato';
import { calendario, hojeEmSaoPaulo } from '../../regras';
import { comDespesasExtras, financasDoProjeto, mudancaDeEtapa, prazoDoProjeto } from '../../regras/producao';
import { itemTotal, cents } from '../../regras/nucleo/precificacao';
import { materialLabels } from '../../regras/nucleo/custos';
import { useOrcamentos, tituloOrcamento, type Orcamento } from './orcamentos/dados';
import { Linhas } from './orcamentos/Editor';
import { qtd, useEstoque } from './estoque/dados';
import { useDescricaoMovimentacao } from './estoque/EntradaSaida';
import { usePlanoDeEquipes, type PrevisaoDaAgenda } from './plano';

const assinar = (f: () => void) => {
  window.addEventListener('hashchange', f);
  return () => window.removeEventListener('hashchange', f);
};
const abrir = (id: string | null, aba?: string) => {
  location.hash = id ? `/producao?id=${id}${aba ? `&aba=${aba}` : ''}` : '/producao';
};
const NOME_DESPESA: Record<string, string> = { 'hora-extra': 'Hora extra', alimentacao: 'Alimentação', 'compra-extra': 'Compra extra de material' };
const UNIDADE_DESPESA: Record<string, string> = { 'hora-extra': 'hora', alimentacao: 'unidade', 'compra-extra': 'unidade' };

/** Tudo o que a produção precisa saber de cada projeto (orçamento, cliente, equipe, prazo). */
export function useProjetos() {
  const producao = useTabela('producao');
  const clientes = useTabela('clientes');
  const equipes = useTabela('equipes');
  const feriados = useTabela('feriados');
  const pOrc = usePode('orcamentos');
  const { lista: orcamentos } = useOrcamentos();
  const cal = useMemo(() => calendario(feriados.lista as never), [feriados.lista]);
  const hoje = hojeEmSaoPaulo();
  // Buscas por código em Map (antes: find linear por projeto, a cada tecla na busca e a cada aviso).
  const lista = useMemo(() => {
    const orcPorId = new Map(orcamentos.map((x) => [x.orcamento.id, x]));
    const clientePorId = new Map(clientes.lista.map((c) => [c.id, c]));
    const equipePorId = new Map(equipes.lista.map((e) => [e.id, e]));
    return producao.lista.map((p) => {
      const o = pOrc.ler ? orcPorId.get(String(p.orcamento_id)) : undefined;
      // O cliente do orçamento; sem orçamento (ou para quem não vê orçamentos), o guardado no projeto.
      const cliente = clientePorId.get(String(o?.orcamento.cliente_id || p.cliente_id));
      const equipe = equipePorId.get(String(p.equipe_id)) ?? equipePorId.get(String(o?.orcamento.equipe_id));
      const prazo = prazoDoProjeto(p, o?.calc.projeto, cal);
      return { p, o, cliente, equipe, prazo, atrasado: Boolean(prazo && prazo < hoje && p.etapa !== 'Concluído') };
    });
  }, [producao.lista, orcamentos, clientes.lista, equipes.lista, cal, hoje, pOrc.ler]);
  return { lista, carregada: producao.carregada, cal, hoje };
}
export type Projeto = ReturnType<typeof useProjetos>['lista'][number];

/**
 * Resumo financeiro do projeto (o mesmo do v84): venda aprovada, materiais (presumido ou ajuste manual),
 * mão de obra (dias × diária da equipe), despesas do orçamento + extras, e lucro direto.
 */
export function calcularFinancas(projeto: Projeto, extrasDoProjeto: Registro[], nomeEquipe: (id: unknown) => string | undefined) {
  const { p, o } = projeto;
  if (!o) return undefined;
  const reais = Object.fromEntries([['mdfFita', p.custo_real_mdf], ['ferragens', p.custo_real_ferragens]].filter(([, v]) => typeof v === 'number'));
  return financasDoProjeto(
    comDespesasExtras(
      { ...o.calc.projeto, actualFinances: { ...o.calc.projeto.actualFinances, days: typeof p.dias_trabalhados === 'number' ? p.dias_trabalhados : undefined, groupedMaterialCosts: reais } },
      extrasDoProjeto,
      nomeEquipe,
      projeto.equipe?.terceirizada && typeof p.custo_terceirizado === 'number' ? p.custo_terceirizado : undefined,
    ),
    o.calc.resultado.error ? undefined : o.calc.resultado.sale,
    typeof projeto.equipe?.custo_diario === 'number' ? (projeto.equipe.custo_diario as number) : undefined,
  );
}

function SeletorEtapa({ projeto, hoje }: { projeto: Projeto; hoje: string }) {
  const pode = usePode('producao');
  const conexao = useConexao();
  const equipes = useTabela('equipes');
  const [erro, setErro] = useState<string | null>(null);
  // Finalizar exige equipe: sem equipe marcada, a pessoa escolhe aqui antes de concluir.
  const [escolhendoEquipe, setEscolhendoEquipe] = useState(false);
  async function mudar(etapa: string, equipeId?: string) {
    setErro(null);
    try {
      const nomeEquipe = (equipeId ? (equipes.lista.find((q) => q.id === equipeId)?.nome as string | undefined) : undefined) ?? (projeto.equipe?.nome as string | undefined);
      const mudanca = mudancaDeEtapa(projeto.p, etapa, hoje, projeto.prazo, nomeEquipe, projeto.o?.calc.projeto);
      await dados.alterar('producao', projeto.p, equipeId ? { ...mudanca, equipe_id: equipeId } : mudanca);
      setEscolhendoEquipe(false);
    } catch (err) {
      setErro(mensagemDeErro(err));
    }
  }
  const desabilitado = !pode.gravar || conexao !== 'conectado';
  return (
    <>
      <select
        aria-label={`Etapa de ${projeto.p.nome_projeto}`}
        value={String(projeto.p.etapa)}
        disabled={desabilitado}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          if (e.target.value === 'Concluído' && projeto.p.etapa !== 'Concluído' && !projeto.p.equipe_id) {
            setErro(null);
            setEscolhendoEquipe(true);
            return;
          }
          setEscolhendoEquipe(false);
          void mudar(e.target.value);
        }}
      >
        {ETAPAS_PRODUCAO.map((x) => (
          <option key={x}>{x}</option>
        ))}
      </select>
      {escolhendoEquipe && (
        <span className="erro" onClick={(e) => e.stopPropagation()}>
          Para finalizar, marque a equipe do projeto:{' '}
          <select aria-label={`Equipe para finalizar ${projeto.p.nome_projeto}`} defaultValue="" disabled={desabilitado} onChange={(e) => e.target.value && void mudar('Concluído', e.target.value)}>
            <option value="">Escolha a equipe…</option>
            {equipes.lista.map((q) => (
              <option key={q.id} value={q.id}>
                {q.nome as string}
              </option>
            ))}
          </select>{' '}
          <button type="button" onClick={() => setEscolhendoEquipe(false)}>
            Cancelar
          </button>
        </span>
      )}
      {erro && <span className="erro">{erro}</span>}
    </>
  );
}

function Cartao({ projeto, hoje, agenda }: { projeto: Projeto; hoje: string; agenda: Map<string, PrevisaoDaAgenda> }) {
  const previsao = projeto.p.etapa !== 'Concluído' ? agenda.get(String(projeto.p.orcamento_id)) : undefined;
  const aprovados = projeto.o?.ambientes.filter((a) => a.aprovado).map((a) => a.nome) ?? [];
  return (
    <article className="kanban-cartao" onClick={() => abrir(projeto.p.id)}>
      <strong>{(projeto.cliente?.nome as string) ?? 'Cliente não vinculado'}</strong>
      <span>{projeto.p.nome_projeto as string}</span>
      <span className="fino">
        {[projeto.equipe ? `Equipe ${projeto.equipe.nome}` : 'Sem equipe', projeto.p.data_conclusao ? `Entregue ${data(projeto.p.data_conclusao)}` : projeto.prazo ? `Prazo ${data(projeto.prazo)}` : '']
          .filter(Boolean)
          .join(' · ')}
      </span>
      {previsao && <span className="fino">Agenda da equipe: {data(previsao.inicio).slice(0, 5)} a {data(previsao.fim).slice(0, 5)}</span>}
      {aprovados.length > 0 && <span className="fino">Ambientes: {aprovados.join(', ')}</span>}
      {projeto.atrasado && <span className="situacao situacao-parcialmente-aprovado">Atrasado</span>}
      <SeletorEtapa projeto={projeto} hoje={hoje} />
    </article>
  );
}

// ------------------------------------------------------------ ficha do projeto

/** Material que saiu do estoque para este projeto (com o valor pelo custo cadastrado, para a administração). */
function SaidasDoProjeto({ producaoId, admin, podeLancar }: { producaoId: string; admin: boolean; podeLancar: boolean }) {
  const estoque = useEstoque();
  const descrever = useDescricaoMovimentacao();
  // Saídas para o projeto e os retornos (material que voltou): o retorno entra com sinal negativo e abate o total.
  const saidas = estoque.movimentacoes.lista
    .filter((m) => m.producao_id === producaoId && (m.sentido === 'saida' || Boolean(m.retorno)))
    .sort(maisRecentes);
  const sinal = (m: Registro) => (m.sentido === 'saida' ? 1 : -1);
  const valor = (m: Registro) => (typeof m.custo_unitario === 'number' ? sinal(m) * cents(Number(m.quantidade) * m.custo_unitario) : NaN);
  const total = saidas.reduce((t, m) => t + (Number.isFinite(valor(m)) ? valor(m) : 0), 0);
  const semCusto = saidas.filter((m) => !Number.isFinite(valor(m))).length;
  return (
    <div className="cartao">
      <div className="barra-titulo">
        <h2>Saídas do estoque para este projeto</h2>
        {podeLancar && (
          <span className="acoes">
            <a className="botao secundario" href={`#/entrada-saida?modo=saida&projeto=${producaoId}`}>
              Registrar saída
            </a>
            <a className="botao secundario" href={`#/entrada-saida?modo=retorno&projeto=${producaoId}`}>
              Registrar retorno
            </a>
          </span>
        )}
      </div>
      {saidas.length ? (
        <div className="rolagem">
          <table className="tabela compacta">
            <thead>
              <tr>
                <th>Data</th>
                <th>Material</th>
                <th>Qtd.</th>
                <th>Detalhes</th>
                {admin && <th>Valor</th>}
              </tr>
            </thead>
            <tbody>
              {saidas.map((m) => {
                const mat = estoque.material(m.material_id);
                return (
                  <tr key={m.id}>
                    <td>{data(m.data)}</td>
                    <td>{(mat?.nome as string) ?? 'Material'}</td>
                    <td className="valor">{m.sentido === 'saida' ? '' : '−'}{qtd(Number(m.quantidade), mat?.unidade)}</td>
                    <td>{descrever(m)}</td>
                    {admin && <td className="valor">{reais(valor(m))}</td>}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="fino">Nenhuma saída de material lançada para este projeto.</p>
      )}
      {admin && saidas.length > 0 && (
        <p className="total-linha">
          Material retirado, já descontados os retornos (custo cadastrado) <strong>{reais(total)}</strong>
        </p>
      )}
      {admin && semCusto > 0 && <p className="fino">{semCusto} saída(s) de material sem custo cadastrado.</p>}
      <p className="fino">Informativo: o custo real do projeto continua sendo o presumido dos ambientes aprovados ou o ajuste manual em “Materiais e mão de obra”.</p>
    </div>
  );
}

function LinhaDespesa({ x }: { x: Registro }) {
  const remover = useExcluir();
  const e = useEdicao('despesas_extras', x);
  const pode = usePode('despesas_extras');
  const off = !pode.gravar;
  const num = (c: string, r: string) => (
    <CampoNumero rotulo={r} desativado={off} valor={e.valor(c)} aoMudar={(n) => e.mudar(c, n)} aoSair={() => e.alterados.length && void e.salvar()} />
  );
  const total = cents(itemTotal({ qty: Number(x.quantidade ?? NaN), cost: Number(x.valor_unitario ?? NaN), loss: 0 }));
  return (
    <tr onKeyDown={(v) => v.key === 'Enter' && (v.target as HTMLElement).blur()}>
      <td>
        <select aria-label="Tipo" disabled={off} value={String(e.valor('tipo'))} onChange={(v) => e.salvarValores({ tipo: v.target.value })}>
          {TIPOS_DESPESA_EXTRA.map((t) => (
            <option key={t} value={t}>
              {NOME_DESPESA[t]}
            </option>
          ))}
        </select>
      </td>
      <td>
        <input aria-label="Data" type="date" disabled={off} value={(e.valor('data') as string) ?? ''} onChange={(v) => e.salvarValores({ data: v.target.value || null })} />
      </td>
      <td>
        <input aria-label="Descrição" className="largo-campo" disabled={off} value={(e.valor('descricao') as string) ?? ''} onChange={(v) => e.mudar('descricao', v.target.value)} onBlur={() => e.alterados.length && void e.salvar()} />
      </td>
      <td>
        <input aria-label="Unidade" disabled={off} value={(e.valor('unidade') as string) ?? ''} onChange={(v) => e.mudar('unidade', v.target.value)} onBlur={() => e.alterados.length && void e.salvar()} />
      </td>
      <td>{num('quantidade', 'Quantidade')}</td>
      {'valor_unitario' in x && <td>{num('valor_unitario', 'Valor unitário')}</td>}
      {'valor_unitario' in x && <td className="valor">{Number.isFinite(total) ? reais(total) : '—'}</td>}
      <td>
        {pode.gravar && (
          <button className="link perigo-texto" aria-label="Remover despesa" onClick={() => remover.excluir('despesas_extras', x)}>
            ×
          </button>
        )}
        {e.erro && <span className="erro">{e.erro}</span>}
        {remover.erro && <span className="erro">{remover.erro}</span>}
        {e.conflito && <TelaConflito tabela="despesas_extras" conflito={e.conflito} meus={Object.fromEntries(e.alterados.map((c) => [c, e.valor(c)]))} aoResolver={(r) => void e.resolver(r)} />}
      </td>
    </tr>
  );
}

function Ficha({ projeto, hoje, agenda }: { projeto: Projeto; hoje: string; agenda: Map<string, PrevisaoDaAgenda> }) {
  const previsao = projeto.p.etapa !== 'Concluído' ? agenda.get(String(projeto.p.orcamento_id)) : undefined;
  const hash = useSyncExternalStore(assinar, () => location.hash);
  const aba = new URLSearchParams(hash.split('?')[1] ?? '').get('aba') ?? 'cronograma';
  const u = useUsuario();
  const admin = u.perfil === 'administrador';
  const extras = useTabela('despesas_extras');
  const equipes = useTabela('equipes');
  const briefings = useTabela('briefings');
  const podeExtra = usePode('despesas_extras');
  const podeAnexos = usePode('anexos');
  const podeNotas = usePode('notas_fiscais');
  const podeCustoReal = u.perfil === 'administrador' || u.perfil === 'almoxarifado';
  const podeMov = usePode('movimentacoes');
  const [erro, setErro] = useState<string | null>(null);
  const p = projeto.p;
  const minhas = extras.lista.filter((x) => x.producao_id === p.id).sort(maisRecentes);
  const nomeEquipe = (id: unknown) => equipes.lista.find((e) => e.id === id)?.nome as string | undefined;
  const o: Orcamento | undefined = projeto.o;
  const financas = calcularFinancas(projeto, minhas, nomeEquipe);
  const briefingsDoProjeto = briefings.lista.filter((b) => o && b.orcamento_id === o.orcamento.id);
  const abas = [
    ['cronograma', 'Cronograma e status'],
    ...(admin ? [['custos', 'Materiais e mão de obra']] : []),
    ...(podeExtra.ler ? [['despesas', 'Despesas extras']] : []),
    ...(podeMov.ler ? [['estoque', 'Saídas do estoque']] : []),
    ...(admin ? [['resultado', 'Resultado']] : []),
    ...(podeNotas.ler ? [['notas', 'Notas fiscais']] : []),
    ['arquivos', 'Arquivos'],
  ];
  return (
    <section className="pagina">
      <p>
        <button className="link" onClick={() => abrir(null)}>
          ← Projetos em produção
        </button>
      </p>
      <h1>{(projeto.cliente?.nome as string) ?? (p.nome_projeto as string)}</h1>
      <p className="lead">
        {p.nome_projeto as string} · {p.etapa as string}
        {projeto.prazo ? ` · prazo ${data(projeto.prazo)}` : ''}
        {previsao ? ` · agenda da equipe ${previsao.equipe}: ${data(previsao.inicio)} a ${data(previsao.fim)}` : ''}
        {projeto.atrasado ? ' · atrasado' : ''}
      </p>
      <div className="abas" role="tablist">
        {abas.map(([id, nome]) => (
          <a key={id} role="tab" aria-selected={id === aba} href={`#/producao?id=${p.id}&aba=${id}`}>
            {nome}
          </a>
        ))}
      </div>
      {aba === 'cronograma' && (
        <>
          <div className="cartao">
            <div className="grade-campos">
              <label className="campo">
                <span className="campo-rotulo">Etapa</span>
                <SeletorEtapa projeto={projeto} hoje={hoje} />
              </label>
            </div>
          </div>
          <EditorRegistro
            tabela="producao"
            registro={p}
            campos={['nome_projeto', 'cliente_id', 'responsavel', 'equipe_id', 'prazo', 'inicio_previsto', 'termino_previsto', 'inicio_real', 'data_conclusao', 'observacoes']}
            multilinha={['observacoes']}
            aoExcluir={() => abrir(null)}
            rodape={
              o && (
                <p className="fino">
                  Orçamento: <a href={`#/orcamentos?id=${o.orcamento.id}`}>{tituloOrcamento(o.orcamento)}</a>
                  {projeto.prazo ? ` · prazo calculado pelos ambientes aprovados: ${data(projeto.prazo)}` : ''}
                </p>
              )
            }
          />
        </>
      )}
      {aba === 'custos' && financas && (
        <div className="grade-duas">
          <div className="cartao">
            <h2>Custos de materiais</h2>
            <p className="fino">{o?.calc.projeto.status === 'Parcialmente aprovado' ? 'O presumido vem dos ambientes aprovados.' : 'O presumido vem do orçamento.'} Custo real em branco usa o presumido; 0 registra custo zero.</p>
            <table className="tabela compacta">
              <thead>
                <tr>
                  <th>Categoria</th>
                  <th>Presumido</th>
                  <th>Real (R$)</th>
                </tr>
              </thead>
              <tbody>
                {(['mdfFita', 'ferragens', 'outros'] as const).map((k) => (
                  <tr key={k}>
                    <td>{materialLabels[k]}</td>
                    <td className="valor">{reais(financas.estimatedMaterials[k])}</td>
                    <td>{k === 'outros' ? '—' : <CampoAuto tabela="producao" registro={p} campo={k === 'mdfFita' ? 'custo_real_mdf' : 'custo_real_ferragens'} semRotulo />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="cartao">
            <h2>Mão de obra</h2>
            <div className="grade-campos">
              {projeto.equipe?.terceirizada ? <CampoAuto tabela="producao" registro={p} campo="custo_terceirizado" /> : <CampoAuto tabela="producao" registro={p} campo="dias_trabalhados" />}
            </div>
            {Boolean(projeto.equipe?.terceirizada) && <p className="fino">Equipe terceirizada: cobra por projeto, sem diária. O valor combinado entra sozinho nas despesas do projeto no Financeiro.</p>}
            <Linhas
              linhas={[
                ['Equipe responsável', (projeto.equipe?.nome as string) ?? 'Sem equipe'],
                ...(projeto.equipe?.terceirizada
                  ? ([['Custo da equipe terceirizada (por projeto)', reais(p.custo_terceirizado)]] as [string, string][])
                  : ([['Diária da equipe', reais(financas.dailyRate)], ['Mão de obra (dias × diária)', reais(financas.labor)]] as [string, string][])),
              ]}
            />
            {financas.dailyRate === undefined && !projeto.equipe?.terceirizada && <p className="fino">{projeto.equipe ? 'Cadastre o custo diário da equipe em Configurações → Equipes.' : 'Defina a equipe responsável.'}</p>}
          </div>
        </div>
      )}
      {aba === 'custos' && !financas && <p className="fino">Este projeto não está ligado a um orçamento.</p>}
      {aba === 'despesas' && (
        <div className="cartao">
          <div className="barra-titulo">
            <h2>Despesas extras</h2>
            {podeExtra.gravar && (
              <div className="acoes">
                {TIPOS_DESPESA_EXTRA.map((t) => (
                  <button
                    key={t}
                    className="secundario"
                    onClick={() =>
                      void dados
                        .criar('despesas_extras', { producao_id: p.id, tipo: t, equipe_id: p.equipe_id ?? projeto.equipe?.id ?? null, data: hoje, descricao: NOME_DESPESA[t], unidade: UNIDADE_DESPESA[t], quantidade: 1 })
                        .catch((e) => setErro(mensagemDeErro(e)))
                    }
                  >
                    + {NOME_DESPESA[t]}
                  </button>
                ))}
              </div>
            )}
          </div>
          {erro && <p className="erro">{erro}</p>}
          {minhas.length ? (
            <div className="rolagem">
              <table className="tabela compacta tabela-itens">
                <thead>
                  <tr>
                    <th>Tipo</th>
                    <th>Data</th>
                    <th>Descrição</th>
                    <th>Unidade</th>
                    <th>Qtd.</th>
                    {admin && <th>Valor unit.</th>}
                    {admin && <th>Total</th>}
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {minhas.map((x) => (
                    <LinhaDespesa key={x.id} x={x} />
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <p className="fino">Nenhuma despesa extra lançada.</p>
          )}
          {admin && financas && (
            <p className="total-linha">
              Despesas do projeto (orçamento + extras) <strong>{reais(financas.extras)}</strong>
            </p>
          )}
        </div>
      )}
      {aba === 'resultado' && financas && (
        <div className="cartao">
          <h2>Resultado do projeto</h2>
          <Linhas
            linhas={[
              [financas.manualSale ? 'Valor final da venda aprovada' : financas.legacySale ? 'Valor do orçamento aprovado' : o?.calc.projeto.status === 'Parcialmente aprovado' ? 'Valor aprovado dos ambientes' : 'Valor da venda aprovada', reais(financas.sale)],
              ['Custo de materiais considerado', reais(financas.materials)],
              ['Custo de mão de obra', reais(financas.labor)],
              ['Despesas', reais(financas.extras)],
              ['Custo total do projeto', reais(financas.cost)],
              ['Lucro do projeto', reais(financas.profit)],
            ]}
          />
          <p className="fino">Lucro sobre os custos diretos, antes de impostos, comissões e taxas.</p>
        </div>
      )}
      {aba === 'estoque' && podeMov.ler && <SaidasDoProjeto producaoId={p.id} admin={admin} podeLancar={podeMov.gravar} />}
      {aba === 'notas' && podeNotas.ler && (
        <>
          {podeCustoReal && (
            <div className="cartao">
              <h2>Custo real do projeto</h2>
              <p className="fino">Some as notas fiscais anexadas abaixo e informe o custo real de cada grupo.</p>
              <div className="grade-campos">
                <CampoAuto tabela="producao" registro={p} campo="custo_real_mdf" />
                <CampoAuto tabela="producao" registro={p} campo="custo_real_ferragens" />
              </div>
            </div>
          )}
          <NotasFiscais producaoId={p.id} />
        </>
      )}
      {aba === 'arquivos' && (
        <div className="cartao">
          {briefingsDoProjeto.length ? (
            briefingsDoProjeto.map((b) => (
              <div key={b.id}>
                <h2>
                  <a href={`#/briefings?id=${b.id}`}>{b.nome_projeto as string}</a>
                </h2>
                <Anexos briefingId={b.id} categoria="briefing" />
                {podeAnexos.ler && u.perfil !== 'almoxarifado' && <Anexos briefingId={b.id} categoria="detalhamento" />}
              </div>
            ))
          ) : (
            <p className="fino">Nenhum briefing ligado ao orçamento deste projeto. No briefing, escolha o orçamento vinculado.</p>
          )}
        </div>
      )}
    </section>
  );
}

export function Producao() {
  const { lista, carregada, hoje } = useProjetos();
  // O mesmo plano da Agenda de equipes e dos Relatórios de equipe.
  const { porOrcamento: agenda } = usePlanoDeEquipes();
  const pode = usePode('producao');
  const hash = useSyncExternalStore(assinar, () => location.hash);
  const id = new URLSearchParams(hash.split('?')[1] ?? '').get('id');
  const [vista, setVista] = useState<'andamento' | 'finalizados'>('andamento');
  const [busca, setBusca] = useState('');
  const aberto = lista.find((x) => x.p.id === id);
  if (aberto) return <Ficha key={aberto.p.id} projeto={aberto} hoje={hoje} agenda={agenda} />;
  const filtrados = lista.filter((x) => combina({ ...x.p, _c: x.cliente?.nome ?? '', _e: x.equipe?.nome ?? '' }, busca, ['nome_projeto', '_c', '_e', 'responsavel']));
  const andamento = filtrados.filter((x) => x.p.etapa !== 'Concluído');
  // Agrupados pelo mês da conclusão (mais recente primeiro); dentro do mês, o mais recente criado/alterado primeiro.
  const finalizados = filtrados
    .filter((x) => x.p.etapa === 'Concluído')
    .sort((a, b) => String(b.p.data_conclusao ?? '').slice(0, 7).localeCompare(String(a.p.data_conclusao ?? '').slice(0, 7)) || maisRecentes(a.p, b.p));
  const meses = new Map<string, Projeto[]>();
  for (const x of finalizados) {
    const m = String(x.p.data_conclusao ?? '').slice(0, 7);
    if (!meses.has(m)) meses.set(m, []);
    meses.get(m)!.push(x);
  }
  const nomeMes = (m: string) => (m ? new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(m + '-01T00:00:00Z')) : 'Sem data de conclusão');
  return (
    <section className="pagina">
      <h1>Produção</h1>
      <p className="lead">{carregada ? `${andamento.length} em andamento · ${lista.filter((x) => x.atrasado).length} atrasados` : 'Carregando…'}</p>
      <div className="cartao filtros">
        <label className="campo">
          <span className="campo-rotulo">Buscar</span>
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Projeto, cliente, equipe…" />
        </label>
        <div className="campo">
          <span className="campo-rotulo">Ver</span>
          <div className="alternar">
            <button className={vista === 'andamento' ? 'primario' : 'secundario'} onClick={() => setVista('andamento')}>
              Em andamento ({andamento.length})
            </button>
            <button className={vista === 'finalizados' ? 'primario' : 'secundario'} onClick={() => setVista('finalizados')}>
              Finalizados ({finalizados.length})
            </button>
          </div>
        </div>
      </div>
      {vista === 'andamento' ? (
        <div className="kanban">
          {ETAPAS_PRODUCAO.filter((e) => e !== 'Concluído').map((etapa) => {
            const coluna = andamento.filter((x) => x.p.etapa === etapa);
            return (
              <section key={etapa} className="kanban-coluna" aria-label={etapa}>
                <h2>
                  {etapa} <span className="selo">{coluna.length}</span>
                </h2>
                {coluna.map((x) => (
                  <Cartao key={x.p.id} projeto={x} hoje={hoje} agenda={agenda} />
                ))}
              </section>
            );
          })}
        </div>
      ) : (
        [...meses.entries()].map(([m, xs]) => (
          <section key={m} className="cartao">
            <h2 className="primeira-maiuscula">{nomeMes(m)}</h2>
            <div className="grade-orcamentos">
              {xs.map((x) => (
                <Cartao key={x.p.id} projeto={x} hoje={hoje} agenda={agenda} />
              ))}
            </div>
          </section>
        ))
      )}
      {vista === 'finalizados' && !finalizados.length && <p className="fino">Nenhum projeto concluído.</p>}
      {pode.gravar && <FormularioNovo tabela="producao" titulo="Projeto sem orçamento" campos={['nome_projeto', 'cliente_id', 'etapa', 'equipe_id', 'prazo', 'responsavel']} iniciais={{ etapa: 'Medição técnica' }} aoCriar={(r) => abrir(r.id)} />}
    </section>
  );
}
