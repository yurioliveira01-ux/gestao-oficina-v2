import { useState } from 'react';
import { maisRecentes } from '../../ordem';
import { SITUACOES_ORCAMENTO } from '../../../shared/opcoes';
import { dados, useConexao, useTabela } from '../../dados';
import { usePode } from '../../sessao';
import { mensagemDeErro, useTravaDeEnvio } from '../../componentes/Formulario';
import { SelecaoRef } from '../../componentes/Formulario';
import { combina, normalizarBusca } from '../../componentes/Registro';
import { data, reais } from '../../formato';
import { situacaoMostrada, tituloOrcamento, useOrcamentos, type Orcamento } from './dados';
import { approvedQuoteSale } from '../../../regras/nucleo/custos';

export const abrirOrcamento = (id: string | null, aba?: string) => {
  location.hash = id ? `/orcamentos?id=${id}${aba ? `&aba=${aba}` : ''}` : '/orcamentos';
};

function NovoOrcamento() {
  const trava = useTravaDeEnvio();
  const config = useTabela('configuracoes').lista[0];
  const conexao = useConexao();
  const [nome, setNome] = useState('');
  const [cliente, setCliente] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <form
      className="cartao"
      onSubmit={trava.proteger(async (e) => {
        e.preventDefault();
        setErro(null);
        try {
          const o = await dados.criar('orcamentos', {
            nome_projeto: nome.trim(),
            cliente_id: cliente,
            // Mesmos padrões de um orçamento novo no v84, com os percentuais das Configurações.
            modo_precificacao: 'Multiplicador',
            multiplicador: config?.multiplicador_padrao ?? 3,
            margem: config?.margem_padrao ?? 0,
            imposto: config?.imposto_padrao ?? null,
            comissao_indicador: config?.comissao_padrao ?? 0,
            comissao_vendedor: 0,
            desconto: 0,
            pagamento_formato: 'antigo',
            situacao: 'Rascunho',
            agenda_dias_por_ambiente: config?.dias_por_ambiente ?? 5,
          });
          setNome('');
          abrirOrcamento(o.id, 'ambientes');
        } catch (err) {
          setErro(mensagemDeErro(err));
        }
      })}
    >
      <h2>Novo orçamento</h2>
      <div className="grade-campos">
        <label className="campo">
          <span className="campo-rotulo">Nome do projeto *</span>
          <input required value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Ex.: Cozinha e lavanderia" />
        </label>
        <label className="campo">
          <span className="campo-rotulo">Cliente</span>
          <SelecaoRef tabela="clientes" valor={cliente} aoMudar={setCliente} />
        </label>
      </div>
      {erro && <p className="erro">{erro}</p>}
      <div className="acoes">
        <button className="primario" disabled={trava.enviando || conexao !== 'conectado'}>
          Criar e adicionar ambientes
        </button>
      </div>
    </form>
  );
}

function CartaoOrcamento({ o }: { o: Orcamento }) {
  const q = o.calc.resultado;
  const situacao = situacaoMostrada(o);
  const aprovados = o.ambientes.filter((a) => a.aprovado).length;
  const vendaAprovada = approvedQuoteSale(o.calc.projeto, q.error ? undefined : q.sale);
  return (
    <article className="cartao-orcamento" onClick={() => abrirOrcamento(o.orcamento.id)}>
      <div className="linha-topo">
        <strong>{tituloOrcamento(o.orcamento)}</strong>
        <span className={`situacao situacao-${normalizarBusca(situacao).replace(/\s+/g, '-')}`}>{situacao}</span>
      </div>
      <div className="linha-valores">
        <span>
          Total <strong>{q.error ? '—' : reais(q.sale)}</strong>
        </span>
        {(aprovados > 0 || situacao === 'Aprovado') && (
          <span>
            Aprovado <strong>{reais(vendaAprovada)}</strong>
          </span>
        )}
        {o.entrega && <span>Entrega prevista {data(o.entrega)}</span>}
      </div>
      {o.calc.ambientes.filter((a) => a.key !== '' || o.calc.ambientes.length === 1).length > 0 && (
        <ul className="ambientes-resumo">
          {o.calc.ambientes.map((a) => {
            const amb = o.ambientes.find((x) => normalizarBusca(x.nome).trim() === normalizarBusca(a.name).trim());
            return (
              <li key={a.key || a.name}>
                <span>
                  {a.name}
                  {aprovados > 0 && <span className="fino">{amb?.aprovado ? ' · aprovado' : ' · pendente'}</span>}
                </span>
                <span className="valor">{Number.isFinite(a.sale) ? reais(a.sale) : '—'}</span>
              </li>
            );
          })}
        </ul>
      )}
      {q.error && <p className="fino aviso-texto">{q.error}</p>}
    </article>
  );
}

export function Carteira() {
  const { lista, carregado, erro } = useOrcamentos();
  const clientes = useTabela('clientes');
  const pode = usePode('orcamentos');
  const [busca, setBusca] = useState('');
  const [situacao, setSituacao] = useState('');
  const nomeCliente = new Map(clientes.lista.map((c) => [c.id, String(c.nome)]));
  const filtrados = lista
    .filter((o) => !situacao || situacaoMostrada(o) === situacao)
    .filter((o) =>
      combina(
        { ...o.orcamento, _cliente: nomeCliente.get(String(o.orcamento.cliente_id)) ?? '', _ambientes: o.ambientes.map((a) => a.nome).join(' ') },
        busca,
        ['nome_projeto', 'numero', '_cliente', '_ambientes'],
      ),
    )
    .sort((a, b) => maisRecentes(a.orcamento, b.orcamento));
  const grupos = new Map<string, Orcamento[]>();
  for (const o of filtrados) {
    const k = nomeCliente.get(String(o.orcamento.cliente_id)) ?? 'Sem cliente';
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k)!.push(o);
  }
  return (
    <section className="pagina">
      <h1>Orçamentos</h1>
      <p className="lead">{carregado ? `${lista.length} orçamentos` : 'Carregando…'}</p>
      {erro && <p className="erro">{erro}</p>}
      <div className="cartao filtros">
        <label className="campo">
          <span className="campo-rotulo">Buscar</span>
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Projeto, número, cliente ou ambiente…" />
        </label>
        <label className="campo">
          <span className="campo-rotulo">Situação</span>
          <select value={situacao} onChange={(e) => setSituacao(e.target.value)}>
            <option value="">Todas</option>
            {SITUACOES_ORCAMENTO.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </label>
      </div>
      {pode.gravar && <NovoOrcamento />}
      {[...grupos.entries()].map(([cliente, os]) => (
        <section key={cliente} className="grupo-cliente">
          <h2>{cliente}</h2>
          <div className="grade-orcamentos">
            {os.map((o) => (
              <CartaoOrcamento key={o.orcamento.id} o={o} />
            ))}
          </div>
        </section>
      ))}
      {carregado && !filtrados.length && <p className="fino">Nenhum orçamento encontrado.</p>}
    </section>
  );
}
