import { useState, useSyncExternalStore } from 'react';
import { OriginalV84 } from '../../componentes/OriginalV84';
import { dados, useTabela } from '../../dados';
import { usePode } from '../../sessao';
import { CampoAuto, mensagemDeErro } from '../../componentes/Formulario';
import { data, pct, reais } from '../../formato';
import { estimatedMaterialCosts, materialLabels } from '../../../regras/nucleo/custos';
import { situacaoMostrada, tituloOrcamento, useOrcamentos, type Orcamento } from './dados';
import { abrirOrcamento } from './Carteira';
import { AbaAmbientes, AbaDespesas } from './Ambientes';
import { AbaPagamento } from './Pagamento';
import { AbaAprovacao } from './Aprovacao';
import { DuplicarOrcamento } from './Duplicar';

const ABAS = [
  { id: 'resumo', nome: 'Resumo' },
  { id: 'ambientes', nome: 'Ambientes e itens' },
  { id: 'despesas', nome: 'Despesas' },
  { id: 'pagamento', nome: 'Pagamento' },
  { id: 'aprovacao', nome: 'Aprovação e PDF' },
] as const;

const assinar = (f: () => void) => {
  window.addEventListener('hashchange', f);
  return () => window.removeEventListener('hashchange', f);
};

export function Linhas({ linhas }: { linhas: [string, string][] }) {
  return (
    <table className="tabela compacta tabela-valores">
      <tbody>
        {linhas.map(([r, v]) => (
          <tr key={r}>
            <td>{r}</td>
            <td className="valor">{v}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Indicadores({ o }: { o: Orcamento }) {
  const q = o.calc.resultado;
  const p = o.calc.projeto.payment;
  const aviso =
    q.error ||
    ((q.profit ?? 0) < 0 ? 'O preço gera prejuízo.' : o.calc.projeto.mode === 'Tradicional' && (q.margin ?? 0) + 1e-8 < (p.margin ?? 0) / 100 ? 'Margem após desconto abaixo da meta.' : '');
  return (
    <div className="cartao">
      <div className="numeros numeros-orcamento">
        <div className="numero">
          <span>Preço sugerido</span>
          <strong>{reais(q.suggested)}</strong>
        </div>
        <div className="numero">
          <span>Valor final da venda</span>
          <strong>{reais(q.sale)}</strong>
        </div>
        <div className="numero">
          <span>Lucro estimado</span>
          <strong>{reais(q.profit)}</strong>
        </div>
      </div>
      {aviso && (
        <p className="aviso-colega" role="status">
          {aviso}
        </p>
      )}
    </div>
  );
}

function AbaResumo({ o }: { o: Orcamento }) {
  const pode = usePode('orcamentos');
  const [erroPadroes, setErroPadroes] = useState<string | null>(null);
  const config = useTabela('configuracoes').lista[0];
  const materiais = useTabela('materiais');
  const q = o.calc.resultado;
  const r = o.orcamento;
  const modo = String(r.modo_precificacao ?? 'Tradicional');
  const campo = (c: string, extra: { multilinha?: boolean; ajuda?: string; rotulo?: string } = {}) => (
    <CampoAuto tabela="orcamentos" registro={r} campo={c} desativado={!pode.gravar} {...extra} />
  );
  const estoque = (id: string) => materiais.lista.find((m) => m.id === id) as never;
  const estimados = estimatedMaterialCosts(o.calc.projeto.items, estoque);
  const nome = (n: unknown) => (n ? ` · ${n}` : '');
  return (
    <>
      <Indicadores o={o} />
      <div className="grade-duas">
        <div className="cartao">
          <h2>Dados do projeto</h2>
          <div className="grade-campos">
            {campo('nome_projeto')}
            {campo('numero')}
            {campo('cliente_id')}
            {campo('validade')}
            {campo('condicoes')}
            {campo('prazo_dias_uteis', { ajuda: o.entrega ? `Previsão de entrega: ${data(o.entrega)}` : r.prazo_texto ? `Prazo anterior: ${r.prazo_texto}` : undefined })}
            {campo('equipe_id')}
          </div>
          {campo('descricao', { multilinha: true, rotulo: 'Descrição (vai na proposta)' })}
        </div>
        <div className="cartao">
          <h2>Modo de precificação</h2>
          <div className="grade-campos">
            {campo('modo_precificacao')}
            {modo === 'Multiplicador' && campo('multiplicador')}
            {modo === 'Tradicional' && campo('margem')}
            {modo === 'Estimado' && campo('area_m2')}
            {modo === 'Estimado' && campo('valor_m2')}
            {modo === 'Valor definido' && campo('preco_definido')}
          </div>
          <p className="fino">
            {modo === 'Multiplicador'
              ? 'Custo total × multiplicador; depois embute imposto, comissões e taxas.'
              : modo === 'Tradicional'
                ? 'Custo total dividido por (1 − encargos − margem). Dá para fixar o preço de cada ambiente.'
                : modo === '3× materiais'
                  ? '3 × custo dos materiais, embutindo imposto e taxas (comissões ficam fora).'
                  : modo === 'Estimado'
                    ? 'Área × valor por m², sem divisão.'
                    : 'O valor informado é o preço da proposta.'}
          </p>
          <h3>Imposto, comissões e desconto</h3>
          <div className="grade-campos">
            {campo('imposto')}
            {campo('vendedor_nome')}
            {campo('comissao_vendedor')}
            {campo('indicador_nome')}
            {campo('comissao_indicador')}
            {campo('desconto')}
            {campo('valor_final', { ajuda: 'Preenchido, vale este total exato em vez do desconto.' })}
          </div>
          {pode.gravar && config && (
            <button
              className="secundario"
              onClick={() => {
                setErroPadroes(null);
                dados
                  .alterar('orcamentos', r, {
                    imposto: config.imposto_padrao ?? null,
                    comissao_indicador: config.comissao_padrao ?? 0,
                    margem: config.margem_padrao ?? 0,
                    ...(modo === 'Multiplicador' ? { multiplicador: config.multiplicador_padrao ?? 3 } : {}),
                  })
                  .catch((e) => setErroPadroes(mensagemDeErro(e)));
              }}
            >
              Usar padrões das Configurações
            </button>
          )}
          {erroPadroes && <p className="erro">{erroPadroes}</p>}
        </div>
      </div>
      <div className="grade-duas">
        <div className="cartao">
          <h2>Custos do projeto</h2>
          <Linhas
            linhas={[
              ...Object.entries(q.totals).map(([k, v]) => [k, reais(v)] as [string, string]),
              ['Custo total', reais(q.cost)],
            ]}
          />
          <h3>Custo presumido dos materiais</h3>
          <Linhas linhas={Object.entries(materialLabels).map(([k, rot]) => [rot, reais(estimados[k as keyof typeof estimados])] as [string, string])} />
        </div>
        <div className="cartao">
          <h2>Composição da venda</h2>
          <Linhas
            linhas={[
              ['Base após multiplicação', reais(q.pricingBase)],
              ['Imposto', reais(q.tax)],
              ['Comissão do vendedor' + nome(r.vendedor_nome), reais(q.seller)],
              ['Comissão de indicação' + nome(r.indicador_nome), reais(q.referral)],
              ['Taxa de cartão', reais(q.card)],
              ['Retenção Santander', reais(q.bank)],
              ['Desconto do projeto', reais(q.discountAmount)],
              ['Margem após desconto', pct((q.margin ?? NaN) * 100)],
              ['Preço mínimo sem lucro', reais(q.minimum)],
            ]}
          />
        </div>
      </div>
    </>
  );
}

export function EditorOrcamento({ id }: { id: string }) {
  const { lista, carregado } = useOrcamentos();
  const hash = useSyncExternalStore(assinar, () => location.hash);
  const aba = new URLSearchParams(hash.split('?')[1] ?? '').get('aba') ?? 'resumo';
  const o = lista.find((x) => x.orcamento.id === id);
  const pode = usePode('orcamentos');
  const [duplicando, setDuplicando] = useState(false);
  if (!o) return <section className="pagina">{carregado ? <p>Orçamento não encontrado (pode estar na lixeira).</p> : <p>Carregando…</p>}</section>;
  return (
    <section className="pagina">
      <p>
        <button className="link" onClick={() => abrirOrcamento(null)}>
          ← Carteira de orçamentos
        </button>
      </p>
      <h1>{tituloOrcamento(o.orcamento)}</h1>
      <div className="barra-titulo">
        <p className="lead">
          {situacaoMostrada(o)} · Total {o.calc.resultado.error ? '—' : reais(o.calc.resultado.sale)}
        </p>
        {pode.gravar && !duplicando && (
          <button className="secundario" onClick={() => setDuplicando(true)}>
            Duplicar orçamento
          </button>
        )}
      </div>
      {duplicando && <DuplicarOrcamento o={o} aoFechar={() => setDuplicando(false)} />}
      <div className="abas" role="tablist">
        {ABAS.map((a) => (
          <a key={a.id} role="tab" aria-selected={a.id === aba} href={`#/orcamentos?id=${id}&aba=${a.id}`}>
            {a.nome}
          </a>
        ))}
      </div>
      {aba === 'resumo' && <AbaResumo o={o} />}
      {aba === 'resumo' && o.orcamento.id.startsWith('v84-') && <OriginalV84 registroId={o.orcamento.id} />}
      {aba === 'ambientes' && <AbaAmbientes o={o} />}
      {aba === 'despesas' && <AbaDespesas o={o} />}
      {aba === 'pagamento' && <AbaPagamento o={o} />}
      {aba === 'aprovacao' && <AbaAprovacao o={o} />}
    </section>
  );
}
