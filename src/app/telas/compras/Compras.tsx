// Lista de compras: o que falta comprar para os projetos em "Projeto executivo" e "Compra de materiais",
// por fornecedor. É calculada na hora pelo servidor (nunca guardada). O almoxarifado confere e corrige a
// seção "Revisar"; só administradores veem custos. A IA (opcional) sugere ligações e redige a mensagem.

import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RespostaCompras } from '../../../shared/api';
import type { ItemRevisar, LinhaProjeto, LinhaReposicao, ProjetoCompra } from '../../../regras/compras';
import { api } from '../../api';
import { useTabela } from '../../dados';
import { useUsuario } from '../../sessao';
import { CampoNumero, mensagemDeErro } from '../../componentes/Formulario';
import { reais } from '../../formato';
import { qtd } from '../estoque/dados';
import { NOME_CATEGORIA_MATERIAL } from '../../../regras/categorias';

/** Nome do grupo de compra: o fornecedor; MDF e fita de borda não têm fornecedor definido. */
const nomeDoGrupo = (fornecedor: string | null, categoria?: string | null) =>
  fornecedor ?? (categoria === 'mdf' || categoria === 'fita_de_borda' ? `${NOME_CATEGORIA_MATERIAL[categoria]} · sem fornecedor` : 'Sem fornecedor');
const temFornecedorParaMensagem = (fornecedor: string | null, categoria?: string | null) => fornecedor !== null || !(categoria === 'mdf' || categoria === 'fita_de_borda');

const MOTIVOS: Record<ItemRevisar['motivo'], string> = {
  sem_cadastro: 'Sem material do estoque ligado',
  unidade_diferente: 'Unidade diferente da do material',
  quantidade_invalida: 'Quantidade vazia ou inválida',
};

function useCompras() {
  const usuario = useUsuario();
  const admin = usuario.perfil === 'administrador';
  const [lista, setLista] = useState<RespostaCompras | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const ultimo = useRef(0);
  const carregar = useCallback(async () => {
    const meu = ++ultimo.current;
    try {
      const r = await api<RespostaCompras>('GET', '/api/compras');
      if (meu === ultimo.current) (setLista(r), setErro(null));
    } catch (e) {
      if (meu === ultimo.current) setErro(mensagemDeErro(e));
    }
  }, []);
  // A lista depende da produção, das saídas e entradas de estoque e (para quem vê) dos orçamentos:
  // quando qualquer uma muda no tempo real, recalcula (com uma pequena espera para juntar várias mudanças).
  const producao = useTabela('producao');
  const movimentacoes = useTabela('movimentacoes');
  const orcamentos = useTabela('orcamentos', admin);
  const sinal = [producao.lista, movimentacoes.lista, orcamentos.lista];
  useEffect(() => {
    const t = setTimeout(() => void carregar(), 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, sinal);
  return { lista, erro, carregar };
}

function GrupoDoFornecedor({ grupo, veCustos, aoCopiar }: { grupo: RespostaCompras['grupos'][number]; veCustos: boolean; aoCopiar: (fornecedor: string | null) => Promise<void> }) {
  const total = grupo.linhas.reduce((t, l) => t + (l.custoEstimado ?? 0), 0);
  const [ocupado, setOcupado] = useState(false);
  return (
    <div className="cartao sem-margem">
      <div className="acoes" style={{ justifyContent: 'space-between', padding: '12px 16px' }}>
        <h2 style={{ margin: 0 }}>{nomeDoGrupo(grupo.fornecedor, grupo.categoria)}</h2>
        {temFornecedorParaMensagem(grupo.fornecedor, grupo.categoria) && (
        <button
          className="secundario"
          disabled={ocupado}
          onClick={async () => {
            setOcupado(true);
            await aoCopiar(grupo.fornecedor).finally(() => setOcupado(false));
          }}
        >
          Copiar mensagem
        </button>
        )}
      </div>
      <div className="rolagem">
        <table className="tabela">
          <thead>
            <tr>
              <th>Material</th>
              <th>Quantidade a comprar</th>
              <th>Projetos</th>
              {veCustos && <th className="col-custo">Custo estimado</th>}
            </tr>
          </thead>
          <tbody>
            {grupo.linhas.map((l) => (
              <tr key={l.materialId}>
                <td>
                  <strong>{l.nome}</strong>
                </td>
                <td className="valor">
                  {qtd(Math.round((l.comprar + l.reposicao) * 1e9) / 1e9, l.unidade)}
                  <span className="fino bloco">
                    precisa {qtd(l.necessario)} · em estoque {qtd(l.saldo)}
                    {l.reposicao > 0 && ` · reposição ${qtd(l.reposicao)}`}
                  </span>
                </td>
                <td>{l.projetos.length ? l.projetos.map((p) => p.nome).join(', ') : <span className="fino">só reposição do estoque</span>}</td>
                {veCustos && <td className="valor col-custo">{reais(l.custoEstimado)}</td>}
              </tr>
            ))}
          </tbody>
          {veCustos && (
            <tfoot>
              <tr>
                <td colSpan={3}>
                  <strong>Total estimado</strong>
                </td>
                <td className="valor col-custo">
                  <strong>{reais(total)}</strong>
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}

function Revisar({ itens, iaDisponivel, aoLigar, embutido = false, producaoId }: { itens: ItemRevisar[]; iaDisponivel: boolean; aoLigar: () => Promise<void>; embutido?: boolean; producaoId?: string }) {
  const materiais = useTabela('materiais');
  const opcoes = useMemo(
    () => materiais.lista.filter((m) => m.catalogo !== true).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR')),
    [materiais.lista],
  );
  // O que está escolhido em cada linha: o que a pessoa marcou, ou a sugestão guardada (que ela ainda confirma).
  const [escolhas, setEscolhas] = useState<Record<string, string>>({});
  const [sugeridasAgora, setSugeridasAgora] = useState<Record<string, string>>({});
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const sugestaoDe = (i: ItemRevisar) => i.sugestaoMaterialId ?? sugeridasAgora[i.itemId] ?? '';
  const escolhido = (i: ItemRevisar) => escolhas[i.itemId] ?? sugestaoDe(i);
  const semSugestao = itens.filter((i) => i.motivo === 'sem_cadastro' && !sugestaoDe(i));

  async function ligar(i: ItemRevisar) {
    setOcupado(i.itemId);
    setErro(null);
    try {
      await api('POST', '/api/compras/ligar', { itemId: i.itemId, materialId: escolhido(i) });
      await aoLigar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(null);
    }
  }
  async function sugerir() {
    setOcupado('ia');
    setErro(null);
    setAviso(null);
    try {
      const r = await api<{ sugestoes: { itemId: string; materialId: string }[]; status: 'ok' | 'sem_ia' | 'falhou'; motivo?: string }>('POST', '/api/compras/sugestoes', producaoId ? { producaoId } : {});
      setSugeridasAgora(Object.fromEntries(r.sugestoes.map((s) => [s.itemId, s.materialId])));
      if (r.status === 'falhou') setErro(`A IA não respondeu agora (${r.motivo ?? 'erro'}). Escolha o material à mão ou tente de novo em instantes.`);
      else if (r.status === 'sem_ia') setErro('A IA está desligada neste sistema. Escolha o material à mão.');
      else setAviso(r.sugestoes.length ? `${r.sugestoes.length} sugestão(ões) da IA. Confira cada uma antes de confirmar.` : 'A IA respondeu, mas não achou nenhum material parecido o bastante. Escolha à mão.');
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(null);
    }
  }

  const Titulo = embutido ? 'h3' : 'h2';
  return (
    <div className={embutido ? 'revisar-do-projeto' : 'cartao sem-margem'} id={producaoId ? `revisar-${producaoId}` : undefined}>
      <div className="acoes" style={{ justifyContent: 'space-between', padding: '12px 16px' }}>
        <div>
          <Titulo style={{ margin: 0 }}>Itens sem material</Titulo>
          <p className="fino" style={{ margin: 0 }}>
            {embutido ? 'Estes itens deste projeto ficaram fora das contas.' : 'Estes itens ficaram fora das contas.'} Ligue cada um a um material do estoque para entrarem na lista. Só depois dá para revisar a lista do projeto.
          </p>
        </div>
        {iaDisponivel && semSugestao.length > 0 && (
          <button className="secundario" disabled={ocupado !== null} onClick={sugerir}>
            Sugerir com IA
          </button>
        )}
      </div>
      {aviso && <p className="aviso-sucesso" role="status">{aviso}</p>}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="rolagem">
        <table className="tabela">
          <thead>
            <tr>
              <th>Item</th>
              {!embutido && <th>Projeto</th>}
              <th>Motivo</th>
              <th>Ligar a</th>
              <th className="acoes-linha" />
            </tr>
          </thead>
          <tbody>
            {itens.map((i) => (
              <tr key={i.itemId}>
                <td>
                  <strong>{i.nome || 'Item sem descrição'}</strong>
                  <span className="fino bloco">{i.quantidade == null ? 'sem quantidade' : qtd(i.quantidade, i.unidade)}</span>
                </td>
                {!embutido && <td>{i.projeto}</td>}
                <td>{MOTIVOS[i.motivo]}</td>
                <td>
                  <select aria-label="Material" value={escolhido(i)} onChange={(e) => setEscolhas({ ...escolhas, [i.itemId]: e.target.value })}>
                    <option value="">Escolha o material…</option>
                    {opcoes.map((m) => (
                      <option key={m.id} value={m.id}>
                        {String(m.nome)} ({String(m.unidade)})
                      </option>
                    ))}
                  </select>
                  {escolhido(i) !== '' && escolhido(i) === sugestaoDe(i) && <span className="selo">Sugestão da IA</span>}
                </td>
                <td className="acoes-linha">
                  <button className="primario" disabled={!escolhido(i) || ocupado !== null} onClick={() => ligar(i)}>
                    Confirmar ligação
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}


const quando = (iso: string) =>
  new Date(iso).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

/** Como está a revisão da lista do projeto: quem revisou e quando, ou se a lista mudou depois. */
function SeloDaRevisao({ projeto }: { projeto: ProjetoCompra }) {
  const c = projeto.conferencia;
  if (!c) return <span className="selo">Ainda não revisada</span>;
  return c.vigente ? (
    <span className="selo" title="A lista continua como estava quando foi revisada.">
      Revisada por {c.por} · {quando(c.em)}
    </span>
  ) : (
    <span className="selo alerta" title="Mudou o estoque ou a quantidade desde a revisão.">
      A lista mudou desde a revisão de {c.por} ({quando(c.em)})
    </span>
  );
}

/** O botão Revisar do projeto: quem confere a lista dele (total necessário, em estoque, a comprar) e quando. */
function BotaoRevisar({ projeto, pendentes, aoConferir }: { projeto: ProjetoCompra; pendentes: number; aoConferir: () => Promise<void> }) {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const vigente = projeto.conferencia?.vigente === true;
  async function conferir() {
    setOcupado(true);
    setErro(null);
    try {
      await api('POST', '/api/compras/conferir', { producaoId: projeto.producaoId });
      await aoConferir();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }
  return (
    <>
      <button className={vigente ? 'secundario' : 'primario'} disabled={ocupado || pendentes > 0} title={pendentes > 0 ? 'Ligue os itens sem material deste projeto antes de revisar.' : undefined} onClick={conferir}>
        {vigente ? 'Revisar de novo' : 'Revisar'}
      </button>
      {pendentes > 0 && <span className="fino">Ligue os itens sem material primeiro</span>}
      {erro && <span className="erro" role="alert">{erro}</span>}
    </>
  );
}


const semAcentos = (t: unknown) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Escolhe um material do estoque (não do catálogo): digite parte do nome e escolha na lista. */
function SeletorDeMaterial({ valor, aoMudar, ignorar = [], rotulo }: { valor: string; aoMudar: (id: string) => void; ignorar?: string[]; rotulo: string }) {
  const materiais = useTabela('materiais');
  const [busca, setBusca] = useState('');
  const opcoes = useMemo(() => {
    const palavras = semAcentos(busca).split(/\s+/).filter(Boolean);
    return materiais.lista
      .filter((m) => m.catalogo !== true && !ignorar.includes(m.id) && palavras.every((p) => semAcentos(m.nome).includes(p)))
      .sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'))
      .slice(0, 40);
  }, [materiais.lista, busca, ignorar]);
  return (
    <div className="seletor-de-material">
      <input type="search" aria-label={`Buscar ${rotulo}`} placeholder="Digite parte do nome do material…" value={busca} onChange={(e) => setBusca(e.target.value)} />
      <select aria-label={rotulo} value={valor} onChange={(e) => aoMudar(e.target.value)}>
        <option value="">{busca.trim() ? (opcoes.length ? 'Escolha o material…' : 'Nenhum material encontrado') : 'Escolha o material…'}</option>
        {opcoes.map((m) => (
          <option key={m.id} value={m.id}>
            {String(m.nome)} ({String(m.unidade)})
          </option>
        ))}
      </select>
    </div>
  );
}

/** Ajusta à mão uma linha da lista do projeto: quantidade, tirar da compra, trocar o material ou voltar ao automático. */
function EditorDaLinha({ projeto, linha, aoMudar, aoFechar }: { projeto: ProjetoCompra; linha: LinhaProjeto; aoMudar: () => Promise<void>; aoFechar: () => void }) {
  const [quantidade, setQuantidade] = useState<number | null>(linha.comprar);
  const [novoMaterial, setNovoMaterial] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  async function enviar(caminho: string, corpo: Record<string, unknown>) {
    setOcupado(true);
    setErro(null);
    try {
      await api('POST', caminho, corpo);
      await aoMudar();
      aoFechar();
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }
  const ajustar = (corpo: Record<string, unknown>) => enviar('/api/compras/ajustar', { producaoId: projeto.producaoId, materialId: linha.materialId, ...corpo });
  const ajusteDaQuantidade = linha.ajuste && linha.ajuste.acao !== 'trocar' && linha.ajuste.acao !== 'adicionar' ? linha.ajuste : null;
  return (
    <div className="editor-da-linha">
      <p className="fino" style={{ margin: 0 }}>
        Ajuste só desta lista de compras. O orçamento e os preços não mudam.
      </p>
      <div className="campo-linha">
        <label className="campo">
          <span className="campo-rotulo">Quantidade a comprar ({linha.unidade})</span>
          <CampoNumero valor={quantidade} aoMudar={setQuantidade} rotulo="Quantidade a comprar" />
        </label>
        <button className="primario" disabled={ocupado || quantidade === null || quantidade < 0} onClick={() => ajustar({ acao: 'quantidade', quantidade })}>
          Salvar quantidade
        </button>
        {linha.ajuste?.acao === 'adicionar' ? (
          <button className="secundario" disabled={ocupado} onClick={() => enviar('/api/compras/ajustar/desfazer', { ajusteId: linha.ajuste!.id })}>
            Remover da lista
          </button>
        ) : (
          linha.ajuste?.acao !== 'remover' && (
            <button className="secundario" disabled={ocupado} onClick={() => ajustar({ acao: 'remover' })}>
              Tirar da compra
            </button>
          )
        )}
        {ajusteDaQuantidade && (
          <button className="secundario" disabled={ocupado} onClick={() => enviar('/api/compras/ajustar/desfazer', { ajusteId: ajusteDaQuantidade.id })}>
            Voltar ao automático ({qtd(linha.comprarAutomatico)})
          </button>
        )}
      </div>
      <div className="campo-linha">
        <div className="campo" style={{ flex: 1, minWidth: 260 }}>
          <span className="campo-rotulo">Trocar por outro material (a necessidade do projeto passa para ele)</span>
          <SeletorDeMaterial rotulo="Material no lugar" valor={novoMaterial} aoMudar={setNovoMaterial} ignorar={[linha.materialId]} />
        </div>
        <button className="secundario" disabled={ocupado || !novoMaterial} onClick={() => ajustar({ acao: 'trocar', materialNovoId: novoMaterial })}>
          Trocar material
        </button>
        {linha.trocadoDe && (
          <button className="secundario" disabled={ocupado} onClick={() => enviar('/api/compras/ajustar/desfazer', { ajusteId: linha.trocadoDe!.ajusteId })}>
            Desfazer a troca ({linha.trocadoDe.nome})
          </button>
        )}
      </div>
      {erro && <p className="erro" role="alert" style={{ margin: 0 }}>{erro}</p>}
      <div className="acoes" style={{ justifyContent: 'flex-start' }}>
        <button className="secundario" onClick={aoFechar}>Fechar</button>
      </div>
    </div>
  );
}

/** Adiciona à lista do projeto um material que não veio do orçamento, com a quantidade a comprar. */
function AdicionarMaterial({ projeto, aoMudar }: { projeto: ProjetoCompra; aoMudar: () => Promise<void> }) {
  const [aberto, setAberto] = useState(false);
  const [material, setMaterial] = useState('');
  const [quantidade, setQuantidade] = useState<number | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const jaNaLista = useMemo(() => projeto.linhas.map((l) => l.materialId), [projeto.linhas]);
  async function adicionar() {
    setOcupado(true);
    setErro(null);
    try {
      await api('POST', '/api/compras/ajustar', { producaoId: projeto.producaoId, materialId: material, acao: 'adicionar', quantidade });
      await aoMudar();
      setAberto(false);
      setMaterial('');
      setQuantidade(null);
    } catch (e) {
      setErro(mensagemDeErro(e));
    } finally {
      setOcupado(false);
    }
  }
  if (!aberto)
    return (
      <div className="acoes" style={{ padding: '12px 16px', justifyContent: 'flex-start' }}>
        <button className="secundario" onClick={() => setAberto(true)}>
          Adicionar material
        </button>
      </div>
    );
  return (
    <div className="editor-da-linha">
      <p className="fino" style={{ margin: 0 }}>
        Adicione um material que não veio do orçamento. Só entra nesta lista de compras; o orçamento e os preços não mudam.
      </p>
      <div className="campo-linha">
        <div className="campo" style={{ flex: 1, minWidth: 260 }}>
          <span className="campo-rotulo">Material</span>
          <SeletorDeMaterial rotulo="Material a adicionar" valor={material} aoMudar={setMaterial} ignorar={jaNaLista} />
        </div>
        <label className="campo">
          <span className="campo-rotulo">Quantidade a comprar</span>
          <CampoNumero valor={quantidade} aoMudar={setQuantidade} rotulo="Quantidade a adicionar" />
        </label>
        <button className="primario" disabled={ocupado || !material || quantidade === null || quantidade < 0} onClick={adicionar}>
          Adicionar
        </button>
        <button className="secundario" onClick={() => setAberto(false)}>
          Cancelar
        </button>
      </div>
      {erro && <p className="erro" role="alert" style={{ margin: 0 }}>{erro}</p>}
    </div>
  );
}

/** Uma linha de fornecedor dentro da lista do projeto. */
function CartaoDoProjeto({
  projeto, revisar, veCustos, iaDisponivel, aoCopiar, aoLigar, abertoInicial,
}: {
  abertoInicial: boolean;
  projeto: ProjetoCompra;
  revisar: ItemRevisar[];
  veCustos: boolean;
  iaDisponivel: boolean;
  aoCopiar: (fornecedor: string | null, producaoId: string) => Promise<void>;
  aoLigar: () => Promise<void>;
}) {
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aberto, setAberto] = useState(abertoInicial);
  const [editando, setEditando] = useState<string | null>(null);
  const aComprar = projeto.linhas.filter((l) => l.comprar > 0).length;
  const fornecedoresAComprar = [...new Set(projeto.linhas.filter((l) => l.comprar > 0 && temFornecedorParaMensagem(l.fornecedor, l.grupo)).map((l) => l.fornecedor))];
  let grupoAnterior: string | undefined;
  return (
    <div className={`cartao sem-margem cartao-projeto${aberto ? ' aberto' : ''}`}>
      <div className="cartao-projeto-topo" onClick={() => setAberto(!aberto)}>
        <div>
          <h2 style={{ margin: 0 }}>{projeto.nome}</h2>
          <span className="fino">{projeto.etapa}</span>
        </div>
        <div className="selos-do-projeto">
          <span className="selo">{projeto.linhas.length} {projeto.linhas.length === 1 ? 'material' : 'materiais'}</span>
          {aComprar > 0 ? <span className="selo alerta">{aComprar} para comprar</span> : projeto.linhas.length > 0 && <span className="selo">tudo coberto pelo estoque</span>}
          {revisar.length > 0 && <span className="selo alerta">{revisar.length} sem material</span>}
          <SeloDaRevisao projeto={projeto} />
          {veCustos && projeto.custoEstimado !== null && projeto.custoEstimado > 0 && (
            <span>
              <span className="fino">A comprar: </span>
              <strong>{reais(projeto.custoEstimado)}</strong>
            </span>
          )}
        </div>
        <button
          className="secundario"
          aria-expanded={aberto}
          onClick={(e) => {
            e.stopPropagation();
            setAberto(!aberto);
          }}
        >
          {aberto ? 'Fechar' : 'Abrir'}
        </button>
      </div>
      {aberto && (
        <div className="cartao-projeto-corpo">
          <div className="acoes comandos-do-projeto">
            <BotaoRevisar projeto={projeto} pendentes={revisar.length} aoConferir={aoLigar} />
            {fornecedoresAComprar.map((f) => (
              <button
                key={f ?? 'sem'}
                className="secundario"
                disabled={ocupado !== null}
                onClick={async () => {
                  setOcupado(f ?? 'sem');
                  await aoCopiar(f, projeto.producaoId).finally(() => setOcupado(null));
                }}
              >
                Copiar mensagem — {f ?? 'Sem fornecedor'}
              </button>
            ))}
          </div>
      {projeto.linhas.length === 0 ? (
        <p className="fino" style={{ padding: '0 16px 12px' }}>Nenhum item de material ligado ao estoque neste projeto ainda.</p>
      ) : (
        <div className="rolagem">
          <table className="tabela">
            <thead>
              <tr>
                <th>Material</th>
                <th>Total necessário</th>
                <th>Em estoque</th>
                <th>A comprar</th>
                {veCustos && <th className="col-custo">Custo estimado</th>}
                <th className="acoes-linha" />
              </tr>
            </thead>
            <tbody>
              {projeto.linhas.map((l) => {
                const chaveDoGrupo = l.fornecedor ?? `~${l.fornecedor === null && (l.grupo === 'mdf' || l.grupo === 'fita_de_borda') ? l.grupo : 'outros'}`;
                const cabecalho = chaveDoGrupo !== grupoAnterior;
                grupoAnterior = chaveDoGrupo;
                return (
                  <Fragment key={l.materialId}>
                    {cabecalho && (
                      <tr className="calculado">
                        <td colSpan={veCustos ? 6 : 5}>
                          <strong>{nomeDoGrupo(l.fornecedor, l.grupo)}</strong>
                        </td>
                      </tr>
                    )}
                    <tr className={l.ajuste?.acao === 'remover' ? 'linha-fora-da-compra' : undefined}>
                      <td>
                        <strong>{l.nome}</strong>
                        {l.trocadoDe && <span className="fino bloco">no lugar de {l.trocadoDe.nome}</span>}
                        {l.ajuste?.acao === 'adicionar' && <span className="fino bloco">adicionado à mão</span>}
                      </td>
                      <td className="valor">
                        {qtd(l.precisa, l.unidade)}
                        {l.retirado > 0 && <span className="fino bloco">já retirado {qtd(l.retirado)}</span>}
                      </td>
                      <td className="valor">
                        {qtd(l.saldo, l.unidade)}
                        <span className="fino bloco">{qtd(l.doEstoque)} para este projeto</span>
                      </td>
                      <td className="valor">
                        {l.ajuste?.acao === 'remover' ? (
                          <span className="selo alerta">fora da compra</span>
                        ) : l.comprar > 0 ? (
                          <strong>{qtd(l.comprar, l.unidade)}</strong>
                        ) : (
                          <span className="selo">{l.ajuste ? 'nada a comprar' : 'coberto pelo estoque'}</span>
                        )}
                        {l.ajuste && l.ajuste.acao !== 'trocar' && l.comprar !== l.comprarAutomatico && (
                          <span className="fino bloco">
                            <span className="selo alerta">ajustado à mão</span> automático: {qtd(l.comprarAutomatico, l.unidade)}
                          </span>
                        )}
                      </td>
                      {veCustos && <td className="valor col-custo">{l.comprar > 0 ? reais(l.custoEstimado) : '—'}</td>}
                      <td className="acoes-linha">
                        <button className="secundario" aria-expanded={editando === l.materialId} onClick={() => setEditando(editando === l.materialId ? null : l.materialId)}>
                          {editando === l.materialId ? 'Fechar' : 'Ajustar'}
                        </button>
                      </td>
                    </tr>
                    {editando === l.materialId && (
                      <tr>
                        <td colSpan={veCustos ? 6 : 5} style={{ padding: 0 }}>
                          <EditorDaLinha projeto={projeto} linha={l} aoMudar={aoLigar} aoFechar={() => setEditando(null)} />
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <AdicionarMaterial projeto={projeto} aoMudar={aoLigar} />
      {revisar.length > 0 && <Revisar embutido producaoId={projeto.producaoId} itens={revisar} iaDisponivel={iaDisponivel} aoLigar={aoLigar} />}
        </div>
      )}
    </div>
  );
}

/** Aba de reposição: o que está abaixo do estoque mínimo, por fornecedor. MDF e fita de borda não entram (são comprados por projeto). */
function AbaReposicao({ linhas, veCustos, aoCopiar }: { linhas: LinhaReposicao[]; veCustos: boolean; aoCopiar: (fornecedor: string | null) => Promise<void> }) {
  const [ocupado, setOcupado] = useState<string | null>(null);
  const porFornecedor = new Map<string | null, LinhaReposicao[]>();
  for (const l of linhas) porFornecedor.set(l.fornecedor, [...(porFornecedor.get(l.fornecedor) ?? []), l]);
  return (
    <>
      <p className="fino">Materiais abaixo do estoque mínimo, por fornecedor. Não é de nenhum projeto. MDF e fita de borda não entram: são comprados por projeto.</p>
      {linhas.length === 0 && (
        <div className="cartao">
          <p>Nada para repor agora.</p>
          <p className="fino">Nenhum material está abaixo do estoque mínimo.</p>
        </div>
      )}
      {[...porFornecedor].map(([fornecedor, itens]) => {
        const total = itens.reduce((t, l) => t + (l.custoEstimado ?? 0), 0);
        return (
          <div className="cartao sem-margem" key={fornecedor ?? '—'}>
            <div className="acoes" style={{ justifyContent: 'space-between', padding: '12px 16px' }}>
              <div>
                <h2 style={{ margin: 0 }}>{nomeDoGrupo(fornecedor)}</h2>
                <span className="fino">{itens.length} {itens.length === 1 ? 'item' : 'itens'} abaixo do mínimo</span>
              </div>
              <button
                className="secundario"
                disabled={ocupado !== null}
                onClick={async () => {
                  setOcupado(fornecedor ?? 'sem');
                  await aoCopiar(fornecedor).finally(() => setOcupado(null));
                }}
              >
                Copiar mensagem
              </button>
            </div>
            <div className="rolagem">
              <table className="tabela">
                <thead>
                  <tr>
                    <th>Material</th>
                    <th>Em estoque</th>
                    <th>Mínimo</th>
                    <th>Repor</th>
                    {veCustos && <th className="col-custo">Custo estimado</th>}
                  </tr>
                </thead>
                <tbody>
                  {itens.map((l) => (
                    <tr key={l.materialId}>
                      <td>
                        <strong>{l.nome}</strong>
                      </td>
                      <td className="valor">{qtd(l.saldo, l.unidade)}</td>
                      <td className="valor">{qtd(l.estoqueMinimo)}</td>
                      <td className="valor">
                        <strong>{qtd(l.reposicao, l.unidade)}</strong>
                      </td>
                      {veCustos && <td className="valor col-custo">{reais(l.custoEstimado)}</td>}
                    </tr>
                  ))}
                </tbody>
                {veCustos && (
                  <tfoot>
                    <tr>
                      <td colSpan={4}>
                        <strong>Total estimado</strong>
                      </td>
                      <td className="valor col-custo">
                        <strong>{reais(total)}</strong>
                      </td>
                    </tr>
                  </tfoot>
                )}
              </table>
            </div>
          </div>
        );
      })}
    </>
  );
}

export function Compras() {
  const usuario = useUsuario();
  const veCustos = usuario.perfil === 'administrador';
  const { lista, erro, carregar } = useCompras();
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [textoParaCopiar, setTextoParaCopiar] = useState<string | null>(null);
  const [erroMensagem, setErroMensagem] = useState<string | null>(null);
  const [aba, setAba] = useState<'projetos' | 'reposicao' | 'fornecedor'>('projetos');

  async function copiar(fornecedor: string | null, producaoId?: string, reposicao = false) {
    setMensagem(null);
    setTextoParaCopiar(null);
    setErroMensagem(null);
    try {
      const r = await api<{ texto: string; porIA: boolean }>('POST', '/api/compras/mensagem', producaoId ? { fornecedor, producaoId } : reposicao ? { fornecedor, reposicao: true } : { fornecedor });
      try {
        await navigator.clipboard.writeText(r.texto);
        setMensagem(`Mensagem copiada${r.porIA ? ' (escrita com IA: leia antes de enviar)' : ''}. É só colar no WhatsApp.`);
      } catch {
        setTextoParaCopiar(r.texto); // o aparelho não deixou copiar sozinho: mostra o texto para copiar à mão
      }
    } catch (e) {
      setErroMensagem(mensagemDeErro(e));
    }
  }

  if (!lista) {
    return (
      <section className="pagina">
        <h1>Lista de compras</h1>
        <p className={erro ? 'erro' : 'fino'}>{erro ?? 'Calculando a lista…'}</p>
      </section>
    );
  }
  return (
    <section className="pagina">
      <h1>Lista de compras</h1>
      <div className="acoes" style={{ justifyContent: 'space-between' }}>
        <span className="fino">
          Calculada às {new Date(lista.geradoEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}, com o estoque de agora. Não fica guardada.
        </span>
        <button className="secundario" onClick={() => void carregar()}>
          Atualizar
        </button>
      </div>
      {erro && <p className="erro" role="alert">{erro}</p>}
      {mensagem && <p className="aviso-sucesso" role="status">{mensagem}</p>}
      {erroMensagem && <p className="erro" role="alert">{erroMensagem}</p>}
      {textoParaCopiar && (
        <label className="campo">
          <span className="campo-rotulo">Mensagem (copie e cole no WhatsApp)</span>
          <textarea readOnly rows={8} value={textoParaCopiar} onFocus={(e) => e.currentTarget.select()} />
        </label>
      )}
      <div className="abas" role="tablist">
        <button role="tab" aria-selected={aba === 'projetos'} className={aba === 'projetos' ? 'aba-ativa' : ''} onClick={() => setAba('projetos')}>
          Por projeto
        </button>
        <button role="tab" aria-selected={aba === 'reposicao'} className={aba === 'reposicao' ? 'aba-ativa' : ''} onClick={() => setAba('reposicao')}>
          Reposição{lista.reposicao.length > 0 ? ` (${lista.reposicao.length})` : ''}
        </button>
        <button role="tab" aria-selected={aba === 'fornecedor'} className={aba === 'fornecedor' ? 'aba-ativa' : ''} onClick={() => setAba('fornecedor')}>
          Resumo por fornecedor
        </button>
      </div>
      {aba === 'projetos' ? (
        <>
          <p className="fino">Cada projeto é um cartão. Abra para ver a lista, revisar, copiar a mensagem ao fornecedor e ligar itens sem material.</p>
          {lista.projetos.length === 0 && (
            <div className="cartao">
              <p>Nenhum projeto para comprar agora.</p>
              <p className="fino">Nenhum projeto está em “Projeto executivo” ou “Compra de materiais” com orçamento aprovado.</p>
            </div>
          )}
          <div className="grade-projetos">
            {lista.projetos.map((p) => (
              <CartaoDoProjeto
                key={p.producaoId}
                abertoInicial={lista.projetos.length === 1}
                projeto={p}
                revisar={lista.revisar.filter((r) => r.producaoId === p.producaoId)}
                veCustos={veCustos}
                iaDisponivel={lista.iaDisponivel}
                aoCopiar={copiar}
                aoLigar={carregar}
              />
            ))}
          </div>
        </>
      ) : aba === 'reposicao' ? (
        <AbaReposicao linhas={lista.reposicao} veCustos={veCustos} aoCopiar={(f) => copiar(f, undefined, true)} />
      ) : (
        <>
          <p className="fino">Tudo o que falta comprar, de todos os projetos e da reposição, junto por fornecedor. Serve para fazer um pedido só a cada fornecedor.</p>
          {lista.grupos.length === 0 && (
            <div className="cartao">
              <p>Nada para comprar agora.</p>
            </div>
          )}
          {lista.grupos.map((g) => (
            <GrupoDoFornecedor key={g.fornecedor ?? '—'} grupo={g} veCustos={veCustos} aoCopiar={copiar} />
          ))}
        </>
      )}
    </section>
  );
}

