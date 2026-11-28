import { useState } from 'react';
import type { Registro } from '../../../shared/tabelas';
import { dados, useConexao, useTabela } from '../../dados';
import { usePode } from '../../sessao';
import { CampoAuto, TelaConflito, mensagemDeErro, useEdicao } from '../../componentes/Formulario';
import { combina } from '../../componentes/Registro';
import { reais } from '../../formato';
import { itemTotal, normalizeName } from '../../../regras/nucleo/precificacao';
import { estimatedMaterialCosts, materialCategory, materialLabels } from '../../../regras/nucleo/custos';
import type { Orcamento } from './dados';
import { Linhas } from './Editor';
import { DuplicarAmbiente } from './Duplicar';

const UNIDADE_PADRAO: Record<string, string> = { Materiais: 'unidade', 'Mão de obra': 'hora', Despesas: 'serviço' };
const numero = (v: string) => (v.trim() === '' ? null : Number(v.replace(',', '.')));

/** Uma linha de item, editável na própria tabela; salva ao sair de cada campo. */
function LinhaItem({ item, colunas, estoque }: { item: Registro; colunas: ('grupo' | 'perda')[]; estoque?: Registro }) {
  const e = useEdicao('orcamento_itens', item);
  const pode = usePode('orcamento_itens');
  const conexao = useConexao();
  const off = !pode.gravar || conexao !== 'conectado';
  const v = (c: string) => e.valor(c);
  const salvar = () => e.alterados.length && void e.salvar();
  const txt = (c: string, rotulo: string, largo = false) => (
    <input aria-label={rotulo} className={largo ? 'largo-campo' : ''} disabled={off} value={(v(c) as string) ?? ''} onChange={(x) => e.mudar(c, x.target.value)} onBlur={salvar} />
  );
  const num = (c: string, rotulo: string) => (
    <input aria-label={rotulo} type="number" inputMode="decimal" step="any" disabled={off} value={v(c) === null || v(c) === undefined ? '' : String(v(c))} onChange={(x) => e.mudar(c, numero(x.target.value))} onBlur={salvar} />
  );
  const total = itemTotal({ qty: Number(item.quantidade ?? NaN), cost: Number(item.custo_unitario ?? NaN), loss: Number(item.perda ?? 0) });
  const grupo = materialCategory(
    { name: item.nome as string, description: item.descricao as string, category: item.categoria as string, materialCategory: item.grupo_custo as string, stockId: item.material_id as string },
    estoque as never,
  );
  return (
    <tr onKeyDown={(x) => x.key === 'Enter' && (x.target as HTMLElement).blur()}>
      {colunas.includes('grupo') && (
        <td>
          <select aria-label="Grupo de custo" disabled={off} value={grupo} onChange={(x) => e.salvarValores({ grupo_custo: x.target.value })}>
            {Object.entries(materialLabels).map(([k, r]) => (
              <option key={k} value={k}>
                {r}
              </option>
            ))}
          </select>
        </td>
      )}
      <td>{txt('nome', 'Descrição', true)}</td>
      <td>{txt('unidade', 'Unidade')}</td>
      <td>{num('quantidade', 'Quantidade')}</td>
      <td>{num('custo_unitario', 'Custo unitário')}</td>
      {colunas.includes('perda') && <td>{num('perda', 'Perda (%)')}</td>}
      <td className="valor">
        {Number.isFinite(total) ? reais(total) : '—'}
        {e.estado === 'salvo' && <span className="ok-mini"> ✓</span>}
      </td>
      <td>
        {pode.gravar && (
          <button className="link perigo-texto" aria-label="Remover item" onClick={() => void dados.excluir('orcamento_itens', item).catch(() => {})}>
            ×
          </button>
        )}
        {e.erro && <span className="erro">{e.erro}</span>}
        {e.conflito && (
          <TelaConflito tabela="orcamento_itens" conflito={e.conflito} meus={Object.fromEntries(e.alterados.map((c) => [c, e.valor(c)]))} aoResolver={(r) => void e.resolver(r)} />
        )}
      </td>
    </tr>
  );
}

function TabelaItens({ itens, tipo, materiais }: { itens: Registro[]; tipo: string; materiais: Registro[] }) {
  const colunas: ('grupo' | 'perda')[] = tipo === 'Materiais' ? ['grupo', 'perda'] : [];
  if (!itens.length) return <p className="fino">Nenhum lançamento.</p>;
  return (
    <div className="rolagem">
      <table className="tabela compacta tabela-itens">
        <thead>
          <tr>
            {colunas.includes('grupo') && <th>Grupo</th>}
            <th>Descrição</th>
            <th>Unidade</th>
            <th>Qtd.</th>
            <th>Custo unit.</th>
            {colunas.includes('perda') && <th>Perda %</th>}
            <th>Total</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {itens.map((i) => (
            <LinhaItem key={i.id} item={i} colunas={colunas} estoque={materiais.find((m) => m.id === i.material_id)} />
          ))}
        </tbody>
      </table>
    </div>
  );
}

async function novoItem(o: Orcamento, ambienteId: string | null, tipo: string, semente: Record<string, unknown> = {}) {
  const ordem = Math.max(0, ...o.itens.map((i) => Number(i.ordem) || 0)) + 1;
  return dados.criar('orcamento_itens', {
    orcamento_id: o.orcamento.id,
    ambiente_id: ambienteId,
    tipo,
    nome: '',
    unidade: UNIDADE_PADRAO[tipo],
    quantidade: 1,
    perda: 0,
    ordem,
    ...semente,
  });
}

/** Busca no estoque e no catálogo de MDF (materiais de referência). */
function Catalogo({ aoEscolher }: { aoEscolher: (m: Registro) => void }) {
  const materiais = useTabela('materiais');
  const [busca, setBusca] = useState('');
  const [pagina, setPagina] = useState(0);
  const termos = busca.trim();
  const achados = materiais.lista.filter((m) => !termos || termos.split(/\s+/).every((t) => combina(m, t, ['nome', 'tipo', 'fornecedor', 'descricao'])));
  const total = Math.max(1, Math.ceil(achados.length / 15));
  const pg = Math.min(pagina, total - 1);
  return (
    <div className="catalogo">
      <label className="campo">
        <span className="campo-rotulo">Buscar materiais (estoque e catálogo de MDF)</span>
        <input type="search" value={busca} onChange={(e) => (setBusca(e.target.value), setPagina(0))} placeholder="Nome, tipo, fornecedor…" autoFocus />
      </label>
      {!materiais.carregada ? (
        <p className="fino">Carregando…</p>
      ) : !achados.length ? (
        <p className="fino">{materiais.lista.length ? 'Nenhum material encontrado.' : 'O estoque ainda está vazio (os materiais chegam com a importação do v84).'}</p>
      ) : (
        <>
          <table className="tabela compacta">
            <tbody>
              {achados.slice(pg * 15, pg * 15 + 15).map((m) => (
                <tr key={m.id}>
                  <td>
                    {m.link ? (
                      <a href={m.link as string} target="_blank" rel="noreferrer">
                        {m.nome as string}
                      </a>
                    ) : (
                      (m.nome as string)
                    )}
                    <span className="fino"> {[m.tipo, m.fornecedor, m.catalogo ? 'catálogo' : ''].filter(Boolean).join(' · ')}</span>
                  </td>
                  <td className="valor">
                    {reais(m.custo_unitario)} / {m.unidade as string}
                  </td>
                  <td>
                    <button className="secundario" onClick={() => aoEscolher(m)}>
                      Adicionar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <div className="acoes">
            <span className="fino">
              {achados.length} resultados · página {pg + 1} de {total}
            </span>
            <button className="secundario" disabled={!pg} onClick={() => setPagina(pg - 1)}>
              Anterior
            </button>
            <button className="secundario" disabled={pg + 1 >= total} onClick={() => setPagina(pg + 1)}>
              Próxima
            </button>
          </div>
        </>
      )}
    </div>
  );
}

export function AbaAmbientes({ o }: { o: Orcamento }) {
  const pode = usePode('orcamento_ambientes');
  const conexao = useConexao();
  const materiais = useTabela('materiais').lista;
  const [ativo, setAtivo] = useState<string | null>(o.ambientes[0]?.id ?? null);
  const [novo, setNovo] = useState('');
  const [catalogo, setCatalogo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [duplicando, setDuplicando] = useState<string | null>(null);
  const semAmbiente = o.itens.filter((i) => i.tipo !== 'Despesas' && (!i.ambiente_id || !o.ambientes.some((a) => a.id === i.ambiente_id)));
  const atual = o.ambientes.find((a) => a.id === ativo) ?? (ativo === 'gerais' ? null : o.ambientes[0]);
  const idAtual = atual?.id ?? null;
  const itensDoAtual = atual ? o.itens.filter((i) => i.ambiente_id === atual.id && i.tipo !== 'Despesas') : semAmbiente;
  const calcAtual = o.calc.ambientes.find((a) => (atual ? a.key === normalizeName(atual.nome) : a.key === ''));
  const modo = String(o.orcamento.modo_precificacao);
  const estoque = (id: string) => materiais.find((m) => m.id === id) as never;
  const acao = (f: () => Promise<unknown>) => () => {
    setErro(null);
    f().catch((e) => setErro(mensagemDeErro(e)));
  };
  return (
    <>
      <div className="cartao">
        <div className="abas-ambiente" role="tablist" aria-label="Ambientes">
          {o.ambientes.map((a) => (
            <button key={a.id} role="tab" aria-selected={a.id === idAtual} className={a.id === idAtual ? 'primario' : 'secundario'} onClick={() => setAtivo(a.id)}>
              {a.nome as string}
            </button>
          ))}
          {semAmbiente.length > 0 && (
            <button role="tab" aria-selected={!atual} className={!atual ? 'primario' : 'secundario'} onClick={() => setAtivo('gerais')}>
              Custos gerais
            </button>
          )}
        </div>
        {pode.gravar && (
          <form
            className="linha-adicionar"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!novo.trim()) return;
              setErro(null);
              try {
                const a = await dados.criar('orcamento_ambientes', {
                  orcamento_id: o.orcamento.id,
                  nome: novo.trim(),
                  ordem: Math.max(-1, ...o.ambientes.map((x) => Number(x.ordem) || 0)) + 1,
                  aprovado: false,
                });
                setNovo('');
                setAtivo(a.id);
              } catch (err) {
                setErro(mensagemDeErro(err));
              }
            }}
          >
            <input aria-label="Nome do novo ambiente" placeholder="Novo ambiente (ex.: Cozinha)" maxLength={80} value={novo} onChange={(e) => setNovo(e.target.value)} />
            <button className="secundario" disabled={conexao !== 'conectado'}>
              Adicionar ambiente
            </button>
          </form>
        )}
        {erro && <p className="erro">{erro}</p>}
        {!o.ambientes.length && !semAmbiente.length && <p className="fino">Adicione os ambientes deste orçamento para lançar materiais e mão de obra.</p>}
      </div>

      {(atual || semAmbiente.length > 0) && (
        <div className="cartao">
          <div className="numeros numeros-orcamento">
            <div className="numero">
              <span>Custo do ambiente</span>
              <strong>{reais(calcAtual?.cost)}</strong>
            </div>
            <div className="numero">
              <span>Venda do ambiente</span>
              <strong>{reais(calcAtual?.sale)}</strong>
            </div>
            <div className="numero">
              <span>Total do orçamento</span>
              <strong>{reais(o.calc.resultado.sale)}</strong>
            </div>
          </div>
          {o.calc.resultado.error && <p className="aviso-colega">{o.calc.resultado.error}</p>}
          {atual && pode.gravar && duplicando !== atual.id && (
            <div className="acoes" style={{ justifyContent: 'flex-start' }}>
              <button className="secundario" onClick={() => setDuplicando(atual.id)}>
                Duplicar ambiente
              </button>
            </div>
          )}
          {atual && duplicando === atual.id && (
            <DuplicarAmbiente key={atual.id} o={o} ambiente={atual} aoFechar={() => setDuplicando(null)} aoDuplicar={(id) => setAtivo(id)} />
          )}
          {atual && (
            <div className="grade-campos">
              <CampoAuto tabela="orcamento_ambientes" registro={atual} campo="nome" desativado={!pode.gravar} />
              {(modo === 'Tradicional' || modo === '') && (
                <CampoAuto tabela="orcamento_ambientes" registro={atual} campo="preco_ajustado" desativado={!pode.gravar} ajuda="Em branco, calcula pela margem." />
              )}
            </div>
          )}
          {atual && <CampoAuto tabela="orcamento_ambientes" registro={atual} campo="observacoes" multilinha desativado={!pode.gravar} />}

          <div className="barra-titulo">
            <h3>Materiais</h3>
            {pode.gravar && (
              <div className="acoes">
                <button className="secundario" onClick={() => setCatalogo(!catalogo)} aria-expanded={catalogo}>
                  {catalogo ? 'Fechar catálogo' : 'Buscar materiais'}
                </button>
                <button className="secundario" onClick={acao(() => novoItem(o, idAtual, 'Materiais'))}>
                  Material avulso
                </button>
              </div>
            )}
          </div>
          {catalogo && (
            <Catalogo
              aoEscolher={(m) =>
                void novoItem(o, idAtual, 'Materiais', {
                  nome: m.nome,
                  unidade: m.unidade,
                  custo_unitario: m.custo_unitario ?? null,
                  categoria: m.tipo ?? null,
                  descricao: m.descricao ?? null,
                  material_id: m.catalogo ? null : m.id,
                }).catch((e) => setErro(mensagemDeErro(e)))
              }
            />
          )}
          <TabelaItens itens={itensDoAtual.filter((i) => i.tipo === 'Materiais')} tipo="Materiais" materiais={materiais} />
          <h3>Custo presumido dos materiais do ambiente</h3>
          {(() => {
            const est = estimatedMaterialCosts(calcAtual?.items ?? [], estoque);
            return <Linhas linhas={Object.entries(materialLabels).map(([k, r]) => [r, reais(est[k as keyof typeof est])] as [string, string])} />;
          })()}
          <div className="barra-titulo">
            <h3>Mão de obra</h3>
            {pode.gravar && (
              <button className="secundario" onClick={acao(() => novoItem(o, idAtual, 'Mão de obra'))}>
                Adicionar mão de obra
              </button>
            )}
          </div>
          <TabelaItens itens={itensDoAtual.filter((i) => i.tipo === 'Mão de obra')} tipo="Mão de obra" materiais={materiais} />
          {atual && pode.gravar && (
            <div className="acoes" style={{ justifyContent: 'flex-start' }}>
              <button
                className="perigo"
                onClick={acao(async () => {
                  if (itensDoAtual.length) throw new Error('Remova os itens deste ambiente antes de excluí-lo.');
                  if (!confirm(`Excluir o ambiente "${atual.nome}"?`)) return;
                  await dados.excluir('orcamento_ambientes', atual);
                  setAtivo(null);
                })}
              >
                Excluir ambiente
              </button>
            </div>
          )}
        </div>
      )}
    </>
  );
}

export function AbaDespesas({ o }: { o: Orcamento }) {
  const pode = usePode('orcamento_itens');
  const materiais = useTabela('materiais').lista;
  const [erro, setErro] = useState<string | null>(null);
  const despesas = o.itens.filter((i) => i.tipo === 'Despesas');
  return (
    <div className="cartao">
      <div className="barra-titulo">
        <h2>Despesas do projeto</h2>
        {pode.gravar && (
          <button className="secundario" onClick={() => void novoItem(o, null, 'Despesas').catch((e) => setErro(mensagemDeErro(e)))}>
            Adicionar despesa
          </button>
        )}
      </div>
      <p className="fino">Frete, hospedagem, terceiros… As despesas são rateadas entre os ambientes pelo custo de cada um.</p>
      {erro && <p className="erro">{erro}</p>}
      <TabelaItens itens={despesas} tipo="Despesas" materiais={materiais} />
      <p className="total-linha">
        Subtotal <strong>{reais(o.calc.resultado.totals.Despesas)}</strong>
      </p>
    </div>
  );
}
