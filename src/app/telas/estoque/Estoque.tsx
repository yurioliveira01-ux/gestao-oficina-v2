// Estoque: saldo de cada material, estoque baixo, histórico de movimentações,
// catálogo de MDF de referência e importação do CSV do MarcenPro.

import { useDeferredValue, useMemo, useState } from 'react';
import { maisRecentes } from '../../ordem';
import type { Registro } from '../../../shared/tabelas';
import { dados, useConexao } from '../../dados';
import { usePode, useUsuario } from '../../sessao';
import { mensagemDeErro } from '../../componentes/Formulario';
import { EditorRegistro, FormularioNovo } from '../../componentes/Registro';
import { api } from '../../api';
import { data as dataBr, reais } from '../../formato';
import { materialLabels } from '../../../regras/nucleo/custos';
import { categoriaDoMaterial, CATEGORIAS_MATERIAL, NOME_CATEGORIA_MATERIAL, type CategoriaMaterial } from '../../../regras/categorias';

/** Categoria do material: a escolhida no cadastro ou, se estiver vazia, a deduzida pelo tipo e pelo nome. */
const categoriaDe = (m: Registro): CategoriaMaterial => ((CATEGORIAS_MATERIAL as readonly string[]).includes(String(m.categoria ?? '')) ? (m.categoria as CategoriaMaterial) : categoriaDoMaterial({ nome: String(m.nome ?? ''), tipo: m.tipo as string | null, catalogo: Boolean(m.catalogo) }));
import { combinarEstoque, grupoDoMaterial, lerCsvMarcenPro, type LinhaEstoque } from '../../../regras/estoque';
import { buscaMaterial, irPara, qtd, useCamposVisiveis, useConsulta, useEstoque, type Estoque as DadosEstoque } from './dados';
import { EditorMovimentacao, useDescricaoMovimentacao } from './EntradaSaida';
import { ExclusaoDeMateriais } from './Exclusao';

const POR_PAGINA = 60;

function Filtros({ busca, setBusca, children }: { busca: string; setBusca: (v: string) => void; children?: React.ReactNode }) {
  return (
    <div className="cartao filtros">
      <label className="campo">
        <span className="campo-rotulo">Buscar</span>
        <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Nome, tipo, fornecedor…" />
      </label>
      {children}
    </div>
  );
}

function Mais({ total, mostrando, mais }: { total: number; mostrando: number; mais: () => void }) {
  if (total <= mostrando) return total ? <p className="fino">{total} registro(s).</p> : null;
  return (
    <div className="acoes" style={{ justifyContent: 'flex-start' }}>
      <span className="fino">
        Mostrando {mostrando} de {total}.
      </span>
      <button className="secundario" onClick={mais}>
        Mostrar mais
      </button>
    </div>
  );
}

function Saldos({ estoque }: { estoque: DadosEstoque }) {
  const pode = usePode('materiais');
  const podeMover = usePode('movimentacoes');
  const usuario = useUsuario();
  const veValores = usuario.perfil !== 'almoxarifado';
  const [busca, setBusca] = useState('');
  const [grupo, setGrupo] = useState('');
  const [categoria, setCategoria] = useState('');
  const [soBaixo, setSoBaixo] = useState(false);
  const [limite, setLimite] = useState(POR_PAGINA);
  const [novo, setNovo] = useState(false);
  const [selecionados, setSelecionados] = useState<Set<string>>(() => new Set());
  const [excluindo, setExcluindo] = useState<Registro[] | null>(null);
  const camposNovo = useCamposVisiveis('materiais', ['nome', 'tipo', 'unidade', 'fornecedor', 'descricao', 'custo_unitario', 'estoque_minimo']);
  const lista = useMemo(
    () =>
      estoque.doEstoque
        .filter((m) => (!busca.trim() || buscaMaterial(m, busca)) && (!grupo || grupoDoMaterial(m) === grupo) && (!categoria || categoriaDe(m) === categoria) && (!soBaixo || estoque.baixo(m)))
        .sort(maisRecentes),
    [estoque, busca, grupo, categoria, soBaixo],
  );
  const visiveis = lista.slice(0, limite);
  const baixos = estoque.doEstoque.filter((m) => estoque.baixo(m)).length;
  const valorTotal = veValores
    ? estoque.doEstoque.reduce((t, m) => t + Math.max(0, estoque.saldoDe(m.id)) * (typeof m.custo_unitario === 'number' ? m.custo_unitario : 0), 0)
    : 0;
  return (
    <>
      <div className="grade-cartoes indicadores">
        <div className="cartao">
          <span className="fino">Materiais no estoque</span>
          <strong className="numero-grande">{estoque.doEstoque.length}</strong>
        </div>
        <button className={`cartao ${soBaixo ? 'selecionado' : ''}`} onClick={() => setSoBaixo(!soBaixo)}>
          <span className="fino">Estoque baixo</span>
          <strong className="numero-grande">{baixos}</strong>
          <span className="fino">{soBaixo ? 'mostrando só estes' : 'toque para filtrar'}</span>
        </button>
        {veValores && (
          <div className="cartao">
            <span className="fino">Valor em estoque (custo cadastrado)</span>
            <strong className="numero-grande">{reais(valorTotal)}</strong>
          </div>
        )}
      </div>
      <Filtros busca={busca} setBusca={(v) => (setBusca(v), setLimite(POR_PAGINA))}>
        <label className="campo">
          <span className="campo-rotulo">Grupo de custo</span>
          <select value={grupo} onChange={(e) => setGrupo(e.target.value)}>
            <option value="">Todos</option>
            {Object.entries(materialLabels).map(([k, r]) => (
              <option key={k} value={k}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label className="campo">
          <span className="campo-rotulo">Categoria</span>
          <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
            <option value="">Todas</option>
            {CATEGORIAS_MATERIAL.map((c) => (
              <option key={c} value={c}>
                {NOME_CATEGORIA_MATERIAL[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="campo campo-marcar">
          <input type="checkbox" checked={soBaixo} onChange={(e) => setSoBaixo(e.target.checked)} />
          <span>Só estoque baixo</span>
        </label>
        {pode.gravar && (
          <button className="primario" onClick={() => setNovo(!novo)}>
            {novo ? 'Fechar' : 'Novo material'}
          </button>
        )}
      </Filtros>
      {novo && (
        <FormularioNovo
          tabela="materiais"
          titulo="Novo material"
          campos={camposNovo}
          iniciais={{ unidade: 'un' }}
          aoCriar={(r) => (setNovo(false), irPara('estoque', { id: r.id }))}
        />
      )}
      {excluindo && (
        <ExclusaoDeMateriais
          materiais={excluindo}
          saldoDe={estoque.saldoDe}
          aoConcluir={() => {
            setExcluindo(null);
            setSelecionados(new Set());
          }}
          aoCancelar={() => setExcluindo(null)}
        />
      )}
      {pode.gravar && selecionados.size > 0 && !excluindo && (
        <div className="cartao barra-de-selecao" role="status">
          <strong>
            {selecionados.size} {selecionados.size === 1 ? 'material selecionado' : 'materiais selecionados'}
          </strong>
          <button className="perigo" onClick={() => setExcluindo(estoque.doEstoque.filter((m) => selecionados.has(m.id)))}>
            Excluir selecionados
          </button>
          <button className="secundario" onClick={() => setSelecionados(new Set())}>
            Limpar seleção
          </button>
        </div>
      )}
      {!estoque.doEstoque.length ? (
        <div className="cartao">
          <p>O estoque está vazio.</p>
          <p className="fino">Os materiais do v84 (com os saldos do MarcenPro) entram na importação do backup. Também dá para importar o CSV do MarcenPro na aba “Importar CSV”.</p>
        </div>
      ) : (
        <div className="cartao sem-margem">
          <div className="rolagem">
            <table className="tabela tabela-estoque">
              <thead>
                <tr>
                  {pode.gravar && (
                    <th className="col-selecao">
                      <input
                        type="checkbox"
                        aria-label="Selecionar todos os materiais desta página"
                        checked={visiveis.length > 0 && visiveis.every((m) => selecionados.has(m.id))}
                        onChange={(e) => setSelecionados(e.target.checked ? new Set([...selecionados, ...visiveis.map((m) => m.id)]) : new Set([...selecionados].filter((id) => !visiveis.some((m) => m.id === id))))}
                      />
                    </th>
                  )}
                  <th>Material</th>
                  <th>Saldo</th>
                  <th className="col-min">Mínimo</th>
                  {veValores && <th className="col-custo">Custo unit.</th>}
                  {(podeMover.gravar || pode.gravar) && <th className="acoes-linha" />}
                </tr>
              </thead>
              <tbody>
                {visiveis.map((m) => {
                  const saldo = estoque.saldoDe(m.id);
                  return (
                    <tr key={m.id} className={`clicavel${selecionados.has(m.id) ? ' selecionada' : ''}`} onClick={() => irPara('estoque', { id: m.id })}>
                      {pode.gravar && (
                        <td className="col-selecao" onClick={(e) => e.stopPropagation()}>
                          <input
                            type="checkbox"
                            aria-label={`Selecionar ${String(m.nome)}`}
                            checked={selecionados.has(m.id)}
                            onChange={(e) => setSelecionados((atual) => (e.target.checked ? new Set(atual).add(m.id) : new Set([...atual].filter((id) => id !== m.id))))}
                          />
                        </td>
                      )}
                      <td>
                        <strong>{m.nome as string}</strong>
                        <span className="fino bloco">{[NOME_CATEGORIA_MATERIAL[categoriaDe(m)], ...new Set([m.tipo, materialLabels[grupoDoMaterial(m)]].filter(Boolean).map(String))].concat(m.fornecedor ? [String(m.fornecedor)] : []).join(' · ')}</span>
                      </td>
                      <td className="valor">
                        {qtd(saldo, m.unidade)} {estoque.baixo(m) && <span className="selo alerta">baixo</span>}
                      </td>
                      <td className="valor col-min">{m.estoque_minimo == null ? '—' : qtd(Number(m.estoque_minimo))}</td>
                      {veValores && <td className="valor col-custo">{reais(m.custo_unitario)}</td>}
                      {(podeMover.gravar || pode.gravar) && (
                        <td className="acoes-linha" onClick={(e) => e.stopPropagation()}>
                          {podeMover.gravar && (
                            <>
                              <button className="secundario" onClick={() => irPara('entrada-saida', { modo: 'entrada', material: m.id })}>
                                Entrada
                              </button>
                              <button className="secundario" disabled={saldo <= 0} onClick={() => irPara('entrada-saida', { modo: 'saida', material: m.id })}>
                                Saída
                              </button>
                              <button className="secundario" onClick={() => irPara('entrada-saida', { modo: 'retorno', material: m.id })}>
                                Retorno
                              </button>
                            </>
                          )}
                          {pode.gravar && (
                            <button className="perigo" aria-label={`Excluir ${String(m.nome)}`} onClick={() => setExcluindo([m])}>
                              Excluir
                            </button>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!lista.length && <p className="fino">Nenhum material encontrado.</p>}
          <Mais total={lista.length} mostrando={Math.min(limite, lista.length)} mais={() => setLimite(limite + POR_PAGINA)} />
        </div>
      )}
    </>
  );
}

function LinhaMovimento({
  m,
  estoque,
  mostrarMaterial,
  aoEditar,
  editando,
  descrever,
}: {
  m: Registro;
  estoque: DadosEstoque;
  mostrarMaterial?: boolean;
  aoEditar?: () => void;
  editando?: boolean;
  descrever: (m: Registro) => string;
}) {
  const usuario = useUsuario();
  const veValores = usuario.perfil !== 'almoxarifado';
  const mat = estoque.material(m.material_id);
  const entrada = m.sentido !== 'saida';
  return (
    <tr className={editando ? 'selecionada' : ''}>
      <td>{dataBr(m.data)}</td>
      {mostrarMaterial && (
        <td>
          <a href={`#/estoque?id=${m.material_id}`}>{(mat?.nome as string) ?? 'Material'}</a>
        </td>
      )}
      <td className={`valor quantidade ${entrada ? 'entrada' : 'saida'}`}>
        {entrada ? '+' : '−'}
        {qtd(Number(m.quantidade), mat?.unidade)}
      </td>
      <td>
        {descrever(m) || (entrada ? 'Entrada' : 'Saída')}
        {entrada && Boolean(m.nota_foto) && (
          <>
            {' · '}
            <a href={`/api/movimentacoes/${m.id}/nota`} target="_blank" rel="noreferrer">
              foto da nota
            </a>
          </>
        )}
      </td>
      {veValores && (
        <td className="valor">
          {typeof m.custo_unitario === 'number' ? reais(m.custo_unitario) : entrada ? <span className="selo alerta">aguardando custo</span> : '—'}
        </td>
      )}
      {aoEditar && (
        <td className="acoes-linha">
          <button className="secundario" onClick={aoEditar}>
            {editando ? 'Fechar' : 'Editar'}
          </button>
        </td>
      )}
    </tr>
  );
}

function TabelaMovimentos({ lista, estoque, mostrarMaterial }: { lista: Registro[]; estoque: DadosEstoque; mostrarMaterial?: boolean }) {
  const usuario = useUsuario();
  const pode = usePode('movimentacoes');
  const [limite, setLimite] = useState(100);
  const [editando, setEditando] = useState<string | null>(null);
  // Uma assinatura das tabelas para a tabela inteira (antes: uma por linha, 100 linhas).
  const descrever = useDescricaoMovimentacao();
  // Sempre a versão mais nova do lançamento (o tempo real atualiza); some ao desfazer.
  const aberto = editando ? estoque.movimentacoes.lista.find((m) => m.id === editando) : undefined;
  if (!lista.length) return <p className="fino">Nenhuma movimentação registrada.</p>;
  return (
    <>
      {aberto && <EditorMovimentacao key={aberto.id} m={aberto} estoque={estoque} aoFechar={() => setEditando(null)} />}
      <div className="rolagem">
        <table className="tabela compacta">
          <thead>
            <tr>
              <th>Data</th>
              {mostrarMaterial && <th>Material</th>}
              <th>Qtd.</th>
              <th>Detalhes</th>
              {usuario.perfil !== 'almoxarifado' && <th>Custo unit.</th>}
              {pode.gravar && <th />}
            </tr>
          </thead>
          <tbody>
            {lista.slice(0, limite).map((m) => (
              <LinhaMovimento
                key={m.id}
                m={m}
                estoque={estoque}
                mostrarMaterial={mostrarMaterial}
                editando={editando === m.id}
                descrever={descrever}
                aoEditar={pode.gravar ? () => (setEditando(editando === m.id ? null : m.id), window.scrollTo({ top: 0, behavior: 'smooth' })) : undefined}
              />
            ))}
          </tbody>
        </table>
      </div>
      <Mais total={lista.length} mostrando={Math.min(limite, lista.length)} mais={() => setLimite(limite + 100)} />
    </>
  );
}


function FichaMaterial({ material, estoque }: { material: Registro; estoque: DadosEstoque }) {
  const podeMover = usePode('movimentacoes');
  const podeEditar = usePode('materiais');
  const [excluindo, setExcluindo] = useState(false);
  const campos = useCamposVisiveis('materiais', ['nome', 'tipo', 'unidade', 'fornecedor', 'descricao', 'custo_unitario', 'estoque_minimo', 'link']);
  const movimentos = estoque.movimentacoes.lista.filter((m) => m.material_id === material.id).sort(maisRecentes);
  const saldo = estoque.saldoDe(material.id);
  return (
    <section className="pagina">
      <p>
        <button className="link" onClick={() => irPara('estoque')}>
          ← Estoque
        </button>
      </p>
      <h1>{material.nome as string}</h1>
      <p className="lead">
        Saldo: <strong>{qtd(saldo, material.unidade)}</strong>
        {estoque.baixo(material) && <span className="selo alerta">estoque baixo</span>} · {materialLabels[grupoDoMaterial(material)]}
      </p>
      {(podeMover.gravar || podeEditar.gravar) && !excluindo && (
        <div className="acoes" style={{ justifyContent: 'flex-start', marginBottom: 18 }}>
          {podeMover.gravar && (
            <>
              <button className="primario" onClick={() => irPara('entrada-saida', { modo: 'entrada', material: material.id })}>
                Registrar entrada
              </button>
              <button className="secundario" disabled={saldo <= 0} onClick={() => irPara('entrada-saida', { modo: 'saida', material: material.id })}>
                Registrar saída
              </button>
              <button className="secundario" onClick={() => irPara('entrada-saida', { modo: 'retorno', material: material.id })}>
                Registrar retorno
              </button>
              <button className="secundario" onClick={() => irPara('entrada-saida', { modo: 'ajuste', material: material.id })}>
                Ajustar inventário
              </button>
            </>
          )}
          {podeEditar.gravar && (
            <button className="perigo" onClick={() => setExcluindo(true)}>
              Excluir material
            </button>
          )}
        </div>
      )}
      {excluindo && <ExclusaoDeMateriais materiais={[material]} saldoDe={estoque.saldoDe} aoConcluir={() => irPara('estoque')} aoCancelar={() => setExcluindo(false)} />}
      <div className="grade-duas">
        <EditorRegistro tabela="materiais" registro={material} campos={campos} titulo="Cadastro" multilinha={['descricao']} aoExcluir={() => irPara('estoque')} />
        <div className="cartao">
          <h2>Movimentações</h2>
          <TabelaMovimentos lista={movimentos} estoque={estoque} />
        </div>
      </div>
    </section>
  );
}

function Historico({ estoque }: { estoque: DadosEstoque }) {
  const [busca, setBusca] = useState('');
  const [sentido, setSentido] = useState('');
  // A digitação fica leve: a lista filtra com o valor "atrasado" (useDeferredValue), e a busca compara
  // cada material uma vez (antes: o texto do material era normalizado de novo para cada movimentação).
  const buscaAdiada = useDeferredValue(busca);
  const movimentacoes = estoque.movimentacoes.lista;
  const lista = useMemo(() => {
    const termo = buscaAdiada.trim();
    const casam = new Map<unknown, boolean>();
    const casa = (id: unknown) => {
      if (!casam.has(id)) {
        const mat = estoque.material(id);
        casam.set(id, mat ? buscaMaterial(mat, termo) : false);
      }
      return casam.get(id)!;
    };
    return movimentacoes.filter((m) => (!sentido || m.sentido === sentido) && (!termo || casa(m.material_id))).sort(maisRecentes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [movimentacoes, buscaAdiada, sentido]);
  return (
    <>
      <Filtros busca={busca} setBusca={setBusca}>
        <label className="campo">
          <span className="campo-rotulo">Entradas e saídas</span>
          <select value={sentido} onChange={(e) => setSentido(e.target.value)}>
            <option value="">Todas</option>
            <option value="entrada">Só entradas</option>
            <option value="saida">Só saídas</option>
          </select>
        </label>
      </Filtros>
      <div className="cartao">
        <TabelaMovimentos lista={lista} estoque={estoque} mostrarMaterial />
      </div>
    </>
  );
}

function Catalogo({ estoque }: { estoque: DadosEstoque }) {
  const pode = usePode('materiais');
  const [busca, setBusca] = useState('');
  const [espessura, setEspessura] = useState('');
  const [limite, setLimite] = useState(POR_PAGINA);
  const [aberto, setAberto] = useState<string | null>(null);
  const espessuras = useMemo(() => [...new Set(estoque.catalogo.map((m) => m.espessura_mm).filter((x): x is number => typeof x === 'number'))].sort((a, b) => a - b), [estoque.catalogo]);
  const lista = estoque.catalogo
    .filter((m) => (!busca.trim() || buscaMaterial(m, busca)) && (!espessura || String(m.espessura_mm) === espessura))
    .sort(maisRecentes);
  const editando = aberto ? estoque.material(aberto) : undefined;
  return (
    <>
      <p className="fino">Chapas de MDF com preço de referência do Gasômetro Madeiras (planilha de 19/11/2026). Não têm saldo: servem para orçar. No orçamento, use “Adicionar do catálogo”.</p>
      <Filtros busca={busca} setBusca={(v) => (setBusca(v), setLimite(POR_PAGINA))}>
        <label className="campo">
          <span className="campo-rotulo">Espessura</span>
          <select value={espessura} onChange={(e) => setEspessura(e.target.value)}>
            <option value="">Todas</option>
            {espessuras.map((e) => (
              <option key={e} value={String(e)}>
                {e} mm
              </option>
            ))}
          </select>
        </label>
      </Filtros>
      {editando && pode.gravar && (
        <EditorRegistro tabela="materiais" registro={editando} campos={['nome', 'descricao', 'custo_unitario', 'espessura_mm', 'link']} titulo="Chapa do catálogo" aoFechar={() => setAberto(null)} aoExcluir={() => setAberto(null)} />
      )}
      <div className="cartao sem-margem">
        {!estoque.catalogo.length ? (
          <p className="fino">O catálogo está vazio.</p>
        ) : (
          <div className="rolagem">
            <table className="tabela compacta">
              <thead>
                <tr>
                  <th>Chapa</th>
                  <th>Espessura</th>
                  <th>Preço de referência</th>
                  {pode.gravar && <th />}
                </tr>
              </thead>
              <tbody>
                {lista.slice(0, limite).map((m) => (
                  <tr key={m.id}>
                    <td>
                      {m.link ? (
                        <a href={m.link as string} target="_blank" rel="noreferrer">
                          {m.nome as string}
                        </a>
                      ) : (
                        (m.nome as string)
                      )}
                      <span className="fino bloco">{m.descricao as string}</span>
                    </td>
                    <td className="valor">{m.espessura_mm == null ? '—' : `${m.espessura_mm} mm`}</td>
                    <td className="valor">
                      {reais(m.custo_unitario)} / {m.unidade as string}
                    </td>
                    {pode.gravar && (
                      <td>
                        <button className="link" onClick={() => setAberto(m.id)}>
                          Editar
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Mais total={lista.length} mostrando={Math.min(limite, lista.length)} mais={() => setLimite(limite + POR_PAGINA)} />
      </div>
    </>
  );
}

function ImportarCsv({ estoque }: { estoque: DadosEstoque }) {
  const conexao = useConexao();
  const [linhas, setLinhas] = useState<LinhaEstoque[] | null>(null);
  const [nome, setNome] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [andamento, setAndamento] = useState<string | null>(null);
  const [resultado, setResultado] = useState<string | null>(null);
  const previa = linhas ? combinarEstoque(linhas, estoque.doEstoque) : null;
  return (
    <div className="cartao">
      <h2>Importar estoque do MarcenPro</h2>
      <p className="fino">
        Selecione o CSV exportado em Materiais no MarcenPro. Cadastros existentes com o mesmo nome, tipo e unidade são preservados. Cada material novo entra com o saldo do CSV como “Saldo inicial · MarcenPro”, com o custo do CSV.
      </p>
      <input
        type="file"
        accept=".csv,text/csv"
        aria-label="Arquivo CSV do MarcenPro"
        onChange={async (e) => {
          setErro(null);
          setResultado(null);
          setLinhas(null);
          const arquivo = e.target.files?.[0];
          if (!arquivo) return;
          setNome(arquivo.name);
          try {
            setLinhas(lerCsvMarcenPro(await arquivo.text()));
          } catch (err) {
            setErro(mensagemDeErro(err));
          }
        }}
      />
      {erro && <p className="erro">{erro}</p>}
      {linhas && previa && (
        <>
          <p>
            <strong>{nome}</strong>: {linhas.length} linha(s). {previa.novas.length} material(is) novo(s), {previa.ignoradas} já cadastrado(s) (ficam como estão).
            {' '}
            {previa.novas.filter((l) => l.quantidade > 0).length} com saldo inicial.
          </p>
          <div className="acoes" style={{ justifyContent: 'flex-start' }}>
            <button
              className="primario"
              disabled={Boolean(andamento) || conexao !== 'conectado' || !previa.novas.length}
              onClick={async () => {
                setErro(null);
                const totais = { materiais: 0, movimentacoes: 0, ignoradas: 0 };
                try {
                  for (let i = 0; i < linhas.length; i += 300) {
                    setAndamento(`Importando ${Math.min(i + 300, linhas.length)} de ${linhas.length}…`);
                    const r = await api<typeof totais>('POST', '/api/estoque/importar-marcenpro', { linhas: linhas.slice(i, i + 300), inicio: i }, { tempoLimite: 120_000 });
                    totais.materiais += r.materiais;
                    totais.movimentacoes += r.movimentacoes;
                    totais.ignoradas += r.ignoradas;
                  }
                  setResultado(`Importação concluída: ${totais.materiais} material(is) e ${totais.movimentacoes} saldo(s) inicial(is). ${totais.ignoradas} linha(s) já estavam cadastradas.`);
                  setLinhas(null);
                } catch (err) {
                  setErro(`${mensagemDeErro(err)} ${totais.materiais ? `(${totais.materiais} materiais já tinham sido importados; importar de novo não duplica.)` : ''}`);
                }
                setAndamento(null);
                await Promise.all([dados.carregar('materiais', true), dados.carregar('movimentacoes', true)]);
              }}
            >
              Importar {previa.novas.length} material(is)
            </button>
            {andamento && <span className="fino">{andamento}</span>}
          </div>
        </>
      )}
      {resultado && (
        <p className="aviso-sucesso" role="status">
          {resultado}
        </p>
      )}
    </div>
  );
}

export function Estoque() {
  const estoque = useEstoque();
  const consulta = useConsulta();
  const usuario = useUsuario();
  const id = consulta.get('id');
  const admin = usuario.perfil === 'administrador';
  const abas = [
    ['saldo', 'Saldo'],
    ['historico', 'Histórico'],
    ...(usuario.perfil !== 'almoxarifado' ? [['catalogo', 'Catálogo de MDF']] : []),
    ...(admin ? [['importar', 'Importar CSV']] : []),
  ];
  const aba = abas.some(([a]) => a === consulta.get('aba')) ? consulta.get('aba')! : 'saldo';
  if (!estoque.carregado) {
    return (
      <section className="pagina">
        <h1>Estoque</h1>
        <p className="fino">{estoque.materiais.erro ?? estoque.movimentacoes.erro ?? 'Carregando o estoque…'}</p>
      </section>
    );
  }
  const material = id ? estoque.material(id) : undefined;
  if (id && material) return <FichaMaterial material={material} estoque={estoque} />;
  return (
    <section className="pagina">
      <h1>Estoque</h1>
      {id && !material && <p className="erro">Este material não existe mais (veja a Lixeira).</p>}
      <div className="abas" role="tablist">
        {abas.map(([a, nome]) => (
          <a key={a} role="tab" aria-selected={a === aba} href={`#/estoque?aba=${a}`}>
            {nome}
          </a>
        ))}
      </div>
      {aba === 'saldo' && <Saldos estoque={estoque} />}
      {aba === 'historico' && <Historico estoque={estoque} />}
      {aba === 'catalogo' && <Catalogo estoque={estoque} />}
      {aba === 'importar' && admin && <ImportarCsv estoque={estoque} />}
    </section>
  );
}
