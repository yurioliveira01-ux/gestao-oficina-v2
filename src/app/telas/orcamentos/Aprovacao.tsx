import { useState } from 'react';
import { dados, useConexao, useTabela } from '../../dados';
import { usePode } from '../../sessao';
import { CampoAuto, mensagemDeErro } from '../../componentes/Formulario';
import { data, reais } from '../../formato';
import { hojeEmSaoPaulo, calendario } from '../../../regras';
import { normalizeName } from '../../../regras/nucleo/precificacao';
import { datasDaAprovacao, validarDataDaAprovacao } from '../../../regras/aprovacao';
import { deliveryDate, validDeliveryDays } from '../../../regras/nucleo/prazos';
import { approvedQuoteSale } from '../../../regras/nucleo/custos';
import { condicoesDePagamento } from '../../../regras/orcamento';
import { baixarArquivo, gerarPropostaPdf } from '../../pdf';
import { situacaoMostrada, tituloOrcamento, type Orcamento } from './dados';
import { CartaoContrato } from './Contrato';

const MANUAIS = ['Rascunho', 'Enviado', 'Recusado'];

export function AbaAprovacao({ o }: { o: Orcamento }) {
  const pode = usePode('orcamentos');
  const podeProducao = usePode('producao');
  const conexao = useConexao();
  const clientes = useTabela('clientes');
  const config = useTabela('configuracoes').lista[0];
  const feriados = useTabela('feriados');
  const producao = useTabela('producao');
  const r = o.orcamento;
  const q = o.calc.resultado;
  const salas = o.calc.ambientes.filter((a) => a.key !== '');
  const ambientePorChave = new Map(o.ambientes.map((a) => [normalizeName(a.nome), a]));
  // Só o que a pessoa mudou nesta tela; o resto acompanha o banco (ex.: um colega aprovou outro ambiente).
  const [mudancas, setMudancas] = useState<Map<string, boolean>>(() => new Map());
  const marcados = new Set(o.ambientes.filter((a) => (mudancas.has(a.id) ? mudancas.get(a.id) : Boolean(a.aprovado))).map((a) => a.id));
  const [aviso, setAviso] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  // Data da aprovação: a dos ambientes que serão aprovados agora (começa em hoje, mas dá para informar um dia passado) e as correções de datas já gravadas.
  const [dataNova, setDataNova] = useState(() => (!salas.length && r.data_aprovacao ? String(r.data_aprovacao) : hojeEmSaoPaulo()));
  const [corrigidas, setCorrigidas] = useState<Map<string, string>>(() => new Map());
  const situacao = situacaoMostrada(o);
  const temAprovacao = o.ambientes.some((a) => a.aprovado);
  const cal = calendario(feriados.lista as never);
  const projeto = producao.lista.find((p) => p.orcamento_id === r.id);
  const vendaAprovada = approvedQuoteSale(o.calc.projeto, q.error ? undefined : q.sale);

  async function executar(f: () => Promise<void>) {
    setAviso(null);
    setOcupado(true);
    try {
      await f();
    } catch (e) {
      setAviso(mensagemDeErro(e));
    }
    setOcupado(false);
  }

  /** Aprova os ambientes marcados, com a data da aprovação informada (padrão: hoje) e o valor de cada um. */
  const salvarAprovacao = () =>
    executar(async () => {
      const hoje = hojeEmSaoPaulo();
      const escolhidos = o.ambientes.filter((a) => marcados.has(a.id));
      if (escolhidos.some((a) => !a.aprovado)) {
        const erro = validarDataDaAprovacao(dataNova, hoje);
        if (erro) throw new Error(erro);
      }
      for (const [, d] of corrigidas) {
        const erro = validarDataDaAprovacao(d, hoje);
        if (erro) throw new Error(erro);
      }
      const { porAmbiente, cabecalho } = datasDaAprovacao(
        o.ambientes.map((a) => ({ id: a.id, aprovado: Boolean(a.aprovado), data: (a.data_aprovacao as string | null) || null })),
        marcados,
        dataNova,
        corrigidas,
      );
      if (!escolhidos.length && !temAprovacao) throw new Error('Marque ao menos um ambiente para aprovar.');
      if (escolhidos.length && !validDeliveryDays(r.prazo_dias_uteis)) throw new Error('Preencha o prazo de entrega em dias úteis antes de aprovar.');
      const vendaDe = (a: (typeof o.ambientes)[number]) => salas.find((s) => s.key === normalizeName(a.nome))?.sale;
      for (const a of escolhidos) if (!a.aprovado && !Number.isFinite(vendaDe(a))) throw new Error(`Calcule o valor do ambiente "${a.nome}" antes de aprovar.`);
      const operacoes: Parameters<typeof dados.gravarJunto>[0] = [];
      for (const a of o.ambientes) {
        const marcar = marcados.has(a.id);
        if (marcar && !a.aprovado) operacoes.push({ acao: 'alterar', tabela: 'orcamento_ambientes', registro: a, dados: { aprovado: true, data_aprovacao: porAmbiente.get(a.id), venda_aprovada: vendaDe(a) } });
        // Ambiente que já estava aprovado e teve a data corrigida (ou preenchida, nos projetos do sistema antigo).
        if (marcar && a.aprovado && porAmbiente.get(a.id) !== ((a.data_aprovacao as string | null) || null)) operacoes.push({ acao: 'alterar', tabela: 'orcamento_ambientes', registro: a, dados: { data_aprovacao: porAmbiente.get(a.id) ?? null } });
        if (!marcar && a.aprovado) operacoes.push({ acao: 'alterar', tabela: 'orcamento_ambientes', registro: a, dados: { aprovado: false, data_aprovacao: null, venda_aprovada: null } });
      }
      const todos = escolhidos.length === salas.length;
      const antes = ['Rascunho', 'Enviado', 'Recusado'].includes(String(r.situacao)) ? String(r.situacao) : 'Enviado';
      operacoes.push({
        acao: 'alterar',
        tabela: 'orcamentos',
        registro: r,
        dados: {
          situacao: !escolhidos.length ? String(r.situacao_antes_aprovacao_parcial ?? 'Enviado') : todos ? 'Aprovado' : 'Parcialmente aprovado',
          situacao_antes_aprovacao_parcial: !temAprovacao && escolhidos.length ? antes : r.situacao_antes_aprovacao_parcial,
          data_aprovacao: escolhidos.length ? cabecalho : null,
          venda_aprovada: null,
        },
      });
      // Ambientes e cabeçalho juntos: ou tudo é gravado, ou nada (antes, uma falha no meio deixava meio aprovado).
      await dados.gravarJunto(operacoes);
      setMudancas(new Map());
      setCorrigidas(new Map());
      setAviso(escolhidos.length ? (todos ? 'Orçamento aprovado.' : 'Aprovação parcial salva.') : 'Aprovação desfeita.');
    });

  /** Orçamento sem ambientes (valor definido ou estimado): aprova o total. */
  const aprovarInteiro = () =>
    executar(async () => {
      if (!validDeliveryDays(r.prazo_dias_uteis)) throw new Error('Preencha o prazo de entrega em dias úteis antes de aprovar.');
      const erroData = validarDataDaAprovacao(dataNova, hojeEmSaoPaulo());
      if (erroData) throw new Error(erroData);
      const venda = [q.error ? undefined : q.sale, r.ultima_venda_proposta as number | undefined].find((x) => Number.isFinite(x));
      if (venda === undefined) throw new Error('Calcule o valor de venda antes de aprovar. ' + (q.error ?? ''));
      await dados.alterar('orcamentos', r, { situacao: 'Aprovado', data_aprovacao: dataNova, venda_aprovada: venda });
      setAviso('Orçamento aprovado.');
    });

  /** Orçamento já aprovado sem ambientes: corrige a data da aprovação. */
  const salvarDataDoOrcamento = () =>
    executar(async () => {
      const erro = validarDataDaAprovacao(dataNova, hojeEmSaoPaulo());
      if (erro) throw new Error(erro);
      await dados.alterar('orcamentos', r, { data_aprovacao: dataNova });
      setAviso('Data da aprovação salva.');
    });

  const gerarPdf = () =>
    executar(async () => {
      if (q.error) throw new Error(q.error);
      const ambientes = o.calc.ambientes;
      if (ambientes.some((a) => !Number.isFinite(a.sale))) throw new Error('Lance custos nos ambientes para detalhar os valores antes de gerar o PDF.');
      const cliente = clientes.lista.find((c) => c.id === r.cliente_id);
      const dataHoje = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'America/Sao_Paulo' }).format(new Date());
      const prazo = validDeliveryDays(r.prazo_dias_uteis) ? `${r.prazo_dias_uteis} ${r.prazo_dias_uteis === 1 ? 'dia útil' : 'dias úteis'} após a aprovação` : (r.prazo_texto as string);
      const bytes = await gerarPropostaPdf({
        empresa: String(config?.nome_proposta ?? 'Oficina Móveis Planejados'),
        projeto: String(r.nome_projeto || 'Móveis planejados'),
        descricao: String(r.descricao ?? '').trim(),
        detalhes: [
          ['Cliente', cliente?.nome as string],
          ['Contato', cliente?.telefone as string],
          ['Proposta', r.numero ? `#${r.numero}` : ''],
          ['Data', dataHoje],
          ['Validade', r.validade as string],
          ['Prazo de entrega', prazo],
          ['Previsão de entrega', data(o.entrega) === '—' ? '' : data(o.entrega)],
          ['Forma de pagamento', condicoesDePagamento(o.calc.projeto, q)],
        ],
        ambientes: ambientes.map((a) => ({ nome: a.key === '' ? 'Itens gerais' : a.name, venda: a.sale as number })),
        total: q.sale as number,
      });
      baixarArquivo(bytes, `proposta-${String(r.numero || 'oficina').replace(/[^a-z0-9-]/gi, '-').slice(0, 60)}.pdf`);
      // Gerar o PDF é mandar a proposta: um orçamento em rascunho passa para "Enviado" (as outras situações ficam como estão).
      const mudancas: Record<string, unknown> = {};
      if (r.ultima_venda_proposta !== q.sale) mudancas.ultima_venda_proposta = q.sale;
      if (r.situacao === 'Rascunho') mudancas.situacao = 'Enviado';
      if (pode.gravar && Object.keys(mudancas).length) await dados.alterar('orcamentos', r, mudancas);
      if (pode.gravar && mudancas.situacao) setAviso('PDF gerado. O orçamento passou de Rascunho para Enviado.');
    });

  const enviarParaProducao = () =>
    executar(async () => {
      const p = await dados.criar('producao', {
        orcamento_id: r.id,
        nome_projeto: tituloOrcamento(r),
        etapa: 'Medição técnica',
        equipe_id: r.equipe_id ?? null,
        prazo: o.entrega || null,
      });
      location.hash = `/producao?id=${p.id}`;
    });

  return (
    <>
      <div className="cartao">
        <h2>Situação: {situacao}</h2>
        <div className="grade-campos">
          <CampoAuto tabela="orcamentos" registro={r} campo="prazo_dias_uteis" desativado={!pode.gravar} ajuda={o.entrega ? `Previsão de entrega: ${data(o.entrega)}` : undefined} />
          {!temAprovacao && situacao !== 'Aprovado' && (
            <label className="campo">
              <span className="campo-rotulo">Mudar situação</span>
              <select
                disabled={!pode.gravar || ocupado || conexao !== 'conectado'}
                value={MANUAIS.includes(situacao) ? situacao : ''}
                onChange={(e) => void executar(() => dados.alterar('orcamentos', r, { situacao: e.target.value }).then(() => undefined))}
              >
                {!MANUAIS.includes(situacao) && <option value="">{situacao}</option>}
                {MANUAIS.map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </label>
          )}
        </div>
        {(temAprovacao || situacao === 'Aprovado') && (
          <p>
            Total aprovado: <strong>{reais(vendaAprovada)}</strong>
          </p>
        )}
      </div>

      <div className="cartao">
        <h2>Ambientes aprovados pelo cliente</h2>
        {salas.length ? (
          <>
            {pode.gravar && (
              <label className="campo" style={{ maxWidth: 260 }}>
                <span className="campo-rotulo">Data da aprovação (dos ambientes marcados agora)</span>
                <input type="date" max={hojeEmSaoPaulo()} value={dataNova} onChange={(e) => setDataNova(e.target.value)} />
                <span className="fino">Para projeto antigo, informe o dia em que o cliente aprovou. A entrega prevista conta a partir dela.</span>
              </label>
            )}
            <ul className="lista-aprovacao">
              {salas.map((s) => {
                const a = ambientePorChave.get(s.key);
                if (!a) return null;
                const entrega = a.aprovado ? deliveryDate(String(a.data_aprovacao), r.prazo_dias_uteis, cal) : '';
                return (
                  <li key={a.id}>
                    <label className="campo-marcar">
                      <input
                        type="checkbox"
                        disabled={!pode.gravar}
                        checked={marcados.has(a.id)}
                        onChange={(e) => {
                          const n = new Map(mudancas);
                          if (e.target.checked === Boolean(a.aprovado)) n.delete(a.id);
                          else n.set(a.id, e.target.checked);
                          setMudancas(n);
                        }}
                      />
                      <span>
                        <strong>{s.name}</strong> · {reais(a.aprovado ? a.venda_aprovada : s.sale)}
                        {Boolean(a.aprovado) && (
                          <span className="fino">
                            {' '}
                            · {a.data_aprovacao ? `aprovado em ${data(a.data_aprovacao)}` : 'aprovado sem data'}
                            {entrega ? ` · entrega prevista ${data(entrega)}` : ''}
                          </span>
                        )}
                      </span>
                    </label>
                    {pode.gravar && Boolean(a.aprovado) && marcados.has(a.id) && (
                      <label className="campo data-do-ambiente">
                        <span className="campo-rotulo">Data da aprovação de {s.name}</span>
                        <input
                          type="date"
                          max={hojeEmSaoPaulo()}
                          value={corrigidas.get(a.id) ?? String(a.data_aprovacao ?? '')}
                          onChange={(e) => {
                            const n = new Map(corrigidas);
                            if (!e.target.value || e.target.value === String(a.data_aprovacao ?? '')) n.delete(a.id);
                            else n.set(a.id, e.target.value);
                            setCorrigidas(n);
                          }}
                        />
                      </label>
                    )}
                  </li>
                );
              })}
            </ul>
            {pode.gravar && (
              <button className="primario" disabled={ocupado || conexao !== 'conectado'} onClick={() => void salvarAprovacao()}>
                Salvar aprovação
              </button>
            )}
          </>
        ) : (
          <>
            <p className="fino">Este orçamento não tem ambientes: a aprovação vale para o total.</p>
            {pode.gravar && (
              <label className="campo" style={{ maxWidth: 260 }}>
                <span className="campo-rotulo">Data da aprovação</span>
                <input type="date" max={hojeEmSaoPaulo()} value={dataNova} onChange={(e) => setDataNova(e.target.value)} />
                <span className="fino">Para projeto antigo, informe o dia em que o cliente aprovou.</span>
              </label>
            )}
            {pode.gravar && situacao !== 'Aprovado' && (
              <button className="primario" disabled={ocupado || conexao !== 'conectado'} onClick={() => void aprovarInteiro()}>
                Aprovar orçamento
              </button>
            )}
            {pode.gravar && situacao === 'Aprovado' && (
              <button className="secundario" disabled={ocupado || conexao !== 'conectado'} onClick={() => void salvarDataDoOrcamento()}>
                Salvar data da aprovação
              </button>
            )}
          </>
        )}
      </div>

      <div className="cartao">
        <h2>Proposta e produção</h2>
        <div className="acoes" style={{ justifyContent: 'flex-start' }}>
          <button className="primario" disabled={ocupado} onClick={() => void gerarPdf()}>
            Gerar PDF da proposta
          </button>
          {projeto ? (
            <a className="botao secundario" href={`#/producao?id=${projeto.id}`}>
              Ver na Produção ({projeto.etapa as string})
            </a>
          ) : (
            podeProducao.gravar &&
            (situacao === 'Aprovado' || situacao === 'Parcialmente aprovado') && (
              <button className="secundario" disabled={ocupado || conexao !== 'conectado'} onClick={() => void enviarParaProducao()}>
                Enviar para a Produção
              </button>
            )
          )}
        </div>
        <p className="fino">
          O PDF mostra ambientes, valores, total e condições. Custos, comissões, impostos e retenções ficam só aqui dentro.
          {r.situacao === 'Rascunho' && ' Ao gerar o PDF, o orçamento passa de Rascunho para Enviado.'}
        </p>
      </div>
      <CartaoContrato o={o} />
      {aviso && (
        <p className="aviso-colega" role="status">
          {aviso}
        </p>
      )}
    </>
  );
}
