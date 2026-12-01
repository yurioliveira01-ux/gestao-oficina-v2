// Lista de compras: o que falta comprar para os projetos em "Projeto executivo" e "Compra de materiais",
// por fornecedor. É calculada na hora pelo servidor (nunca guardada). O almoxarifado confere e corrige a
// seção "Revisar"; só administradores veem custos. A IA (opcional) sugere ligações e redige a mensagem.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RespostaCompras } from '../../../shared/api';
import type { ItemRevisar } from '../../../regras/compras';
import { api } from '../../api';
import { useTabela } from '../../dados';
import { useUsuario } from '../../sessao';
import { mensagemDeErro } from '../../componentes/Formulario';
import { reais } from '../../formato';
import { qtd } from '../estoque/dados';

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
        <h2 style={{ margin: 0 }}>{grupo.fornecedor ?? 'Sem fornecedor'}</h2>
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

function Revisar({ itens, iaDisponivel, aoLigar }: { itens: ItemRevisar[]; iaDisponivel: boolean; aoLigar: () => Promise<void> }) {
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
      const r = await api<{ sugestoes: { itemId: string; materialId: string }[]; status: 'ok' | 'sem_ia' | 'falhou'; motivo?: string }>('POST', '/api/compras/sugestoes', {});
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

  return (
    <div className="cartao sem-margem">
      <div className="acoes" style={{ justifyContent: 'space-between', padding: '12px 16px' }}>
        <div>
          <h2 style={{ margin: 0 }}>Revisar</h2>
          <p className="fino" style={{ margin: 0 }}>
            Estes itens ficaram fora das contas. Ligue cada um a um material do estoque para entrarem na lista.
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
              <th>Projeto</th>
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
                <td>{i.projeto}</td>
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

export function Compras() {
  const usuario = useUsuario();
  const veCustos = usuario.perfil === 'administrador';
  const { lista, erro, carregar } = useCompras();
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [textoParaCopiar, setTextoParaCopiar] = useState<string | null>(null);
  const [erroMensagem, setErroMensagem] = useState<string | null>(null);

  async function copiar(fornecedor: string | null) {
    setMensagem(null);
    setTextoParaCopiar(null);
    setErroMensagem(null);
    try {
      const r = await api<{ texto: string; porIA: boolean }>('POST', '/api/compras/mensagem', { fornecedor });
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
      {lista.grupos.length === 0 && lista.revisar.length === 0 && (
        <div className="cartao">
          <p>Nada para comprar agora.</p>
          <p className="fino">Os projetos em “Projeto executivo” e “Compra de materiais” têm o material que precisam em estoque.</p>
        </div>
      )}
      {lista.grupos.map((g) => (
        <GrupoDoFornecedor key={g.fornecedor ?? '—'} grupo={g} veCustos={veCustos} aoCopiar={copiar} />
      ))}
      {lista.revisar.length > 0 && <Revisar itens={lista.revisar} iaDisponivel={lista.iaDisponivel} aoLigar={carregar} />}
    </section>
  );
}

