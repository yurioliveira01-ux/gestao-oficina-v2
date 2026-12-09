// Entrada e saída rápida: a tela do celular do almoxarifado.
// Dois botões grandes; entrada com foto da nota (custo vazio = "aguardando custo");
// saída com quem retirou, uso geral ou projeto, e motivo. O servidor recusa saída sem saldo.

import { useMemo, useRef, useState } from 'react';
import { formatarQuantidade } from '../../../regras/estoque';
import { maisRecentes } from '../../ordem';
import type { Registro } from '../../../shared/tabelas';
import type { RespostaGravacao } from '../../../shared/api';
import { dados, useConexao, useTabela } from '../../dados';
import { useClienteDoProjeto } from '../../projetos';
import { useHoje } from '../../hoje';
import { usePode, useUsuario } from '../../sessao';
import { BarraSalvar, CampoNumero, mensagemDeErro, useEdicao } from '../../componentes/Formulario';
import { data as dataBr, lerNumero, reais } from '../../formato';
import { hojeEmSaoPaulo } from '../../../regras';
import { buscaMaterial, irPara, prepararFoto, qtd, useCamposVisiveis, useConsulta, useEstoque, type Estoque } from './dados';

const TIPOS_SUGERIDOS = ['MDF', 'Fita de borda', 'Ferragens', 'Acessórios', 'Puxadores', 'Iluminação', 'Elétrica', 'Cola', 'Insumos', 'Outros'];

const diaSP = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
/** Dia (AAAA-MM-DD) de um momento gravado, no horário de Brasília. */
const diaEmSaoPaulo = (momento: string) => {
  const t = Date.parse(momento);
  return Number.isFinite(t) ? diaSP.format(new Date(t)) : '';
};

/** Envia a foto da nota de uma entrada já gravada. */
export async function enviarFotoDaNota(registro: Registro, arquivo: File) {
  const corpo = await prepararFoto(arquivo);
  const tipo = corpo.type || (arquivo.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg');
  let r: Response;
  try {
    r = await fetch(`/api/movimentacoes/${encodeURIComponent(registro.id)}/nota`, {
      method: 'POST',
      headers: { 'Content-Type': tipo, 'X-Versao': String(registro.versao) },
      body: corpo,
      credentials: 'same-origin',
    });
  } catch {
    throw new Error('Sem conexão: a entrada foi gravada, mas a foto não foi enviada. Tente enviar a foto de novo.');
  }
  const resposta = await r.json().catch(() => null);
  if (!r.ok) throw new Error(resposta?.mensagem ?? `Erro ${r.status} ao enviar a foto.`);
  dados.aplicarResposta('movimentacoes', resposta as RespostaGravacao);
  return (resposta as RespostaGravacao).registro;
}

/** Escolha do material por busca (pensada para o celular). */
export function SeletorMaterial({
  estoque,
  valor,
  aoMudar,
  permitirNovo,
  mostrarCusto,
}: {
  estoque: Estoque;
  valor: string | null;
  aoMudar: (id: string | null) => void;
  permitirNovo?: boolean;
  mostrarCusto?: boolean;
}) {
  const [busca, setBusca] = useState('');
  const [novo, setNovo] = useState<{ tipo: string; unidade: string } | null>(null);
  const [cadastrando, setCadastrando] = useState(false);
  const codigoMaterial = useCodigoDoEnvio();
  const [erro, setErro] = useState<string | null>(null);
  const conexao = useConexao();
  const escolhido = valor ? estoque.material(valor) : undefined;
  const tipos = useMemo(() => [...new Set([...TIPOS_SUGERIDOS, ...estoque.doEstoque.map((m) => String(m.tipo ?? '')).filter(Boolean)])], [estoque.doEstoque]);
  const recentes = useMemo(() => {
    const vistos = new Set<string>();
    const lista: Registro[] = [];
    for (const m of [...estoque.movimentacoes.lista].sort(maisRecentes)) {
      const id = String(m.material_id);
      if (vistos.has(id)) continue;
      vistos.add(id);
      const mat = estoque.material(id);
      if (mat && !mat.catalogo) lista.push(mat);
      if (lista.length >= 6) break;
    }
    return lista;
  }, [estoque]);
  if (escolhido) {
    return (
      <div className="material-escolhido">
        <div>
          <strong>{escolhido.nome as string}</strong>
          <span className="fino">
            {[escolhido.tipo, escolhido.fornecedor].filter(Boolean).join(' · ')} · saldo {qtd(estoque.saldoDe(escolhido.id), escolhido.unidade)}
            {mostrarCusto && typeof escolhido.custo_unitario === 'number' ? ` · ${reais(escolhido.custo_unitario)} / ${escolhido.unidade}` : ''}
          </span>
        </div>
        <button type="button" className="secundario" onClick={() => aoMudar(null)}>
          Trocar
        </button>
      </div>
    );
  }
  const achados = busca.trim() ? estoque.doEstoque.filter((m) => buscaMaterial(m, busca)).slice(0, 8) : recentes;
  return (
    <div className="seletor-material">
      <label className="campo">
        <span className="campo-rotulo">
          Material <span className="obrigatorio">*</span>
        </span>
        <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Digite parte do nome…" autoComplete="off" enterKeyHint="search" />
      </label>
      {!busca.trim() && recentes.length > 0 && <p className="fino">Usados recentemente:</p>}
      <div className="opcoes-material">
        {achados.map((m) => (
          <button key={m.id} type="button" className="opcao-material" onClick={() => (aoMudar(m.id), setBusca(''))}>
            <strong>{m.nome as string}</strong>
            <span className="fino">
              {[m.tipo, m.fornecedor].filter(Boolean).join(' · ')} · saldo {qtd(estoque.saldoDe(m.id), m.unidade)}
            </span>
          </button>
        ))}
        {busca.trim() && !achados.length && <p className="fino">Nenhum material com esse nome.</p>}
      </div>
      {permitirNovo && busca.trim().length >= 2 && !novo && (
        <button type="button" className="link" onClick={() => setNovo({ tipo: '', unidade: 'un' })}>
          + Cadastrar “{busca.trim()}” como material novo
        </button>
      )}
      {novo && (
        <div className="cartao-interno">
          <p>
            Material novo: <strong>{busca.trim()}</strong>
          </p>
          <div className="grade-campos">
            <label className="campo">
              <span className="campo-rotulo">Tipo de material</span>
              <input list="tipos-material" value={novo.tipo} onChange={(e) => setNovo({ ...novo, tipo: e.target.value })} />
              <datalist id="tipos-material">
                {tipos.map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </label>
            <label className="campo">
              <span className="campo-rotulo">
                Unidade <span className="obrigatorio">*</span>
              </span>
              <input list="unidades-material" value={novo.unidade} onChange={(e) => setNovo({ ...novo, unidade: e.target.value })} />
              <datalist id="unidades-material">
                {['un', 'chapa', 'm', 'm²', 'kg', 'l', 'rolo', 'caixa', 'par', 'jogo'].map((t) => (
                  <option key={t} value={t} />
                ))}
              </datalist>
            </label>
          </div>
          {erro && <p className="erro">{erro}</p>}
          <div className="acoes">
            <button type="button" className="secundario" onClick={() => setNovo(null)}>
              Cancelar
            </button>
            <button
              type="button"
              className="primario"
              disabled={cadastrando || conexao !== 'conectado' || !novo.unidade.trim()}
              onClick={async () => {
                if (cadastrando) return;
                setErro(null);
                setCadastrando(true);
                try {
                  const conteudo = { nome: busca.trim(), tipo: novo.tipo.trim() || null, unidade: novo.unidade.trim() };
                  const { registro: r } = await dados.criarUmaVez('materiais', conteudo, codigoMaterial.para(conteudo));
                  codigoMaterial.concluir();
                  aoMudar(r.id);
                  setNovo(null);
                  setBusca('');
                } catch (e) {
                  setErro(mensagemDeErro(e));
                }
                setCadastrando(false);
              }}
            >
              {cadastrando ? 'Cadastrando…' : 'Cadastrar material'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Número digitado no celular: aceita "1,5", "1.5" e "1.000,50". */
/**
 * Código do lançamento gerado no aparelho: o mesmo enquanto se tenta gravar o mesmo conteúdo. Se a resposta
 * se perde no 4G e a pessoa toca de novo, o servidor reconhece o código e não grava duas vezes.
 */
function useCodigoDoEnvio() {
  const atual = useRef<{ assinatura: string; id: string } | null>(null);
  return {
    para(conteudo: unknown) {
      const assinatura = JSON.stringify(conteudo);
      if (!atual.current || atual.current.assinatura !== assinatura) atual.current = { assinatura, id: crypto.randomUUID() };
      return atual.current.id;
    },
    concluir() {
      atual.current = null;
    },
  };
}

const JA_GRAVADO = ' (A primeira tentativa já tinha sido gravada: não duplicou.)';

/** Número digitado (vírgula ou ponto, "1.500" = 1500); vazio ou inválido = NaN. */
export function numeroDe(texto: string) {
  return lerNumero(texto) ?? NaN;
}

function FormEntrada({ estoque, inicial, aoGravar }: { estoque: Estoque; inicial: string | null; aoGravar: (msg: string, alerta?: string) => void }) {
  const usuario = useUsuario();
  // Administração e almoxarifado informam o custo (vazio = aguardando custo).
  const informaCusto = usuario.perfil === 'administrador' || usuario.perfil === 'almoxarifado';
  const conexao = useConexao();
  const [material, setMaterial] = useState<string | null>(inicial);
  const [quantidade, setQuantidade] = useState('');
  const [fornecedor, setFornecedor] = useState('');
  const [nota, setNota] = useState('');
  const [custo, setCusto] = useState('');
  // Data da entrada: "hoje" até a pessoa escolher outra (o formulário fica aberto de um dia para o outro).
  const hoje = useHoje();
  const [escolhida, setEscolhida] = useState<string | null>(null);
  const quando = escolhida ?? hoje;
  const setQuando = (d: string) => setEscolhida(d === hojeEmSaoPaulo() ? null : d);
  const [motivo, setMotivo] = useState('');
  const [foto, setFoto] = useState<File | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const codigo = useCodigoDoEnvio();
  const arquivo = useRef<HTMLInputElement>(null);
  const fornecedores = useMemo(
    () => [...new Set([...estoque.movimentacoes.lista.map((m) => m.fornecedor), ...estoque.doEstoque.map((m) => m.fornecedor)].filter((f): f is string => typeof f === 'string' && Boolean(f.trim())))].sort(),
    [estoque.movimentacoes.lista, estoque.doEstoque],
  );
  const q = numeroDe(quantidade);
  const m = material ? estoque.material(material) : undefined;
  return (
    <form
      className="cartao form-rapido"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!material) return setErro('Escolha o material.');
        if (!(q > 0)) return setErro('Informe uma quantidade maior que zero.');
        const c = custo.trim() ? numeroDe(custo) : null;
        if (c !== null && !(c >= 0)) return setErro('Custo inválido.');
        setErro(null);
        setEnviando(true);
        try {
          const conteudo = {
            material_id: material,
            sentido: 'entrada',
            quantidade: q,
            data: quando,
            fornecedor: fornecedor.trim() || null,
            nota_numero: nota.trim() || null,
            motivo: motivo.trim() || null,
            ...(informaCusto && c !== null ? { custo_unitario: c } : {}),
          };
          const { registro: r, repetido } = await dados.criarUmaVez('movimentacoes', conteudo, codigo.para(conteudo));
          codigo.concluir();
          const aviso = repetido ? JA_GRAVADO : '';
          let alerta: string | undefined;
          if (foto) {
            try {
              await enviarFotoDaNota(r, foto);
            } catch (err) {
              // A entrada foi gravada; só a foto falhou: aviso em amarelo, com o caminho para enviar de novo.
              alerta = `A foto da nota não foi enviada (${mensagemDeErro(err)}). Para enviar de novo: Lançamentos de hoje → Editar → Enviar foto da nota.`;
            }
          }
          aoGravar(
            `Entrada registrada: ${qtd(q, m?.unidade)} de ${m?.nome ?? 'material'}. Saldo: ${qtd(estoque.saldoDe(material) + q, m?.unidade)}.${c === null ? ' Custo: aguardando.' : ''}${aviso}`,
            alerta,
          );
          // Fica no formulário com o fornecedor, a nota e a foto: os outros itens da mesma nota vão mais rápido.
          setMaterial(null);
          setQuantidade('');
          setCusto('');
          setMotivo('');
        } catch (err) {
          setErro(mensagemDeErro(err));
        }
        setEnviando(false);
      }}
    >
      <h2>Registrar entrada</h2>
      <SeletorMaterial estoque={estoque} valor={material} aoMudar={setMaterial} permitirNovo mostrarCusto={informaCusto} />
      <div className="grade-campos">
        <label className="campo">
          <span className="campo-rotulo">
            Quantidade{m ? ` (${m.unidade})` : ''} <span className="obrigatorio">*</span>
          </span>
          <input inputMode="decimal" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} placeholder="0" />
        </label>
        <label className="campo">
          <span className="campo-rotulo">Fornecedor</span>
          <input list="fornecedores" value={fornecedor} onChange={(e) => setFornecedor(e.target.value)} autoComplete="off" />
          <datalist id="fornecedores">
            {fornecedores.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </label>
        <label className="campo">
          <span className="campo-rotulo">Número da nota</span>
          <input inputMode="numeric" value={nota} onChange={(e) => setNota(e.target.value)} autoComplete="off" />
        </label>
        <label className="campo">
          <span className="campo-rotulo">Data</span>
          <input type="date" value={quando} max={hojeEmSaoPaulo()} onChange={(e) => setQuando(e.target.value || hojeEmSaoPaulo())} />
        </label>
        {informaCusto && (
          <label className="campo">
            <span className="campo-rotulo">Custo unitário (R$)</span>
            <input inputMode="decimal" value={custo} onChange={(e) => setCusto(e.target.value)} placeholder="vazio = aguardando custo" />
          </label>
        )}
        <label className="campo">
          <span className="campo-rotulo">Observação</span>
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} autoComplete="off" />
        </label>
      </div>
      <div className="campo foto-nota">
        <span className="campo-rotulo">Foto da nota</span>
        <label className="botao secundario botao-foto">
          {foto ? 'Trocar a foto' : 'Tirar foto ou escolher arquivo'}
          <input ref={arquivo} className="escondido" type="file" accept="image/*,application/pdf" aria-label="Foto da nota" onChange={(e) => setFoto(e.target.files?.[0] ?? null)} />
        </label>
        <span className="campo-ajuda">{foto ? `Foto escolhida: ${foto.name}. Ela vale para os próximos itens da mesma nota.` : 'A foto é reduzida antes de enviar (economiza internet).'}</span>
      </div>
      {(foto || nota || fornecedor) && (
        <p>
          <button
            type="button"
            className="link"
            onClick={() => {
              setFoto(null);
              setNota('');
              setFornecedor('');
              setQuando(hojeEmSaoPaulo());
              if (arquivo.current) arquivo.current.value = '';
            }}
          >
            Começar outra nota (limpa fornecedor, número e foto)
          </button>
        </p>
      )}
      {erro && (
        <p className="erro" role="alert">
          {erro}
        </p>
      )}
      <div className="acoes">
        <button className="primario grande" disabled={enviando || conexao !== 'conectado'}>
          {enviando ? 'Gravando…' : 'Confirmar entrada'}
        </button>
      </div>
    </form>
  );
}

function FormRetorno({ estoque, inicial, projetoInicial, aoGravar }: { estoque: Estoque; inicial: string | null; projetoInicial: string | null; aoGravar: (msg: string) => void }) {
  const conexao = useConexao();
  const integrantes = useTabela('integrantes');
  const equipes = useTabela('equipes');
  const producao = useTabela('producao');
  const nomeProjeto = useClienteDoProjeto();
  const [material, setMaterial] = useState<string | null>(inicial);
  const [quantidade, setQuantidade] = useState('');
  const [origem, setOrigem] = useState<'projeto' | 'geral'>(projetoInicial ? 'projeto' : 'projeto');
  const [projeto, setProjeto] = useState(projetoInicial ?? '');
  const [equipe, setEquipe] = useState('');
  const [quem, setQuem] = useState('');
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const codigo = useCodigoDoEnvio();
  const m = material ? estoque.material(material) : undefined;
  const saldo = material ? estoque.saldoDe(material) : 0;
  const q = numeroDe(quantidade);
  const nomeEquipe = (id: unknown) => equipes.lista.find((e) => e.id === id)?.nome as string | undefined;
  const equipesAtivas = equipes.lista.filter((e) => e.ativa !== false).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  const pessoas = integrantes.lista.filter((i) => i.ativo !== false && (!equipe || i.equipe_id === equipe)).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  // O que saiu para cada projeto e o que já voltou, deste material.
  const saiuPorProjeto = useMemo(() => {
    const saiu = new Map<string, number>();
    const voltou = new Map<string, number>();
    for (const x of estoque.movimentacoes.lista) {
      if (x.material_id !== material || !x.producao_id) continue;
      const id = String(x.producao_id);
      if (x.sentido === 'saida' && x.destino === 'projeto') saiu.set(id, (saiu.get(id) ?? 0) + Number(x.quantidade));
      else if (x.sentido === 'entrada' && x.retorno) voltou.set(id, (voltou.get(id) ?? 0) + Number(x.quantidade));
    }
    return { saiu, voltou };
  }, [estoque.movimentacoes.lista, material]);
  const projetos = producao.lista.filter((p) => (saiuPorProjeto.saiu.get(p.id) ?? 0) > 0 || p.id === projeto).sort(nomeProjeto.ordem);
  const saiu = projeto ? (saiuPorProjeto.saiu.get(projeto) ?? 0) : 0;
  const voltou = projeto ? (saiuPorProjeto.voltou.get(projeto) ?? 0) : 0;
  const pode_voltar = Math.max(0, Math.round((saiu - voltou) * 1e9) / 1e9);
  return (
    <form
      className="cartao form-rapido"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!material) return setErro('Escolha o material.');
        if (!(q > 0)) return setErro('Informe uma quantidade maior que zero.');
        if (origem === 'projeto' && !projeto) return setErro('Escolha o projeto de onde o material voltou (ou marque "Uso geral").');
        if (origem === 'projeto' && q > pode_voltar + 1e-9) return setErro(`Só dá para devolver o que saiu para este projeto: saiu ${qtd(saiu, m?.unidade)}, já voltou ${qtd(voltou, m?.unidade)}.`);
        setErro(null);
        setEnviando(true);
        try {
          const conteudo = {
            material_id: material,
            sentido: 'entrada',
            retorno: true,
            quantidade: q,
            data: hojeEmSaoPaulo(),
            equipe_id: equipe || null,
            integrante_id: quem || null,
            producao_id: origem === 'projeto' ? projeto : null,
            motivo: motivo.trim() || null,
          };
          const { repetido } = await dados.criarUmaVez('movimentacoes', conteudo, codigo.para(conteudo));
          codigo.concluir();
          const p = producao.lista.find((x) => x.id === projeto);
          aoGravar(`Retorno registrado: ${qtd(q, m?.unidade)} de ${m?.nome ?? 'material'} voltou ao estoque · ${origem === 'projeto' && p ? `do projeto ${nomeProjeto.rotulo(p)}` : 'do uso geral'}. Saldo: ${qtd(repetido ? saldo : saldo + q, m?.unidade)}.${repetido ? JA_GRAVADO : ''}`);
          setMaterial(null);
          setQuantidade('');
          setMotivo('');
        } catch (err) {
          setErro(mensagemDeErro(err));
        }
        setEnviando(false);
      }}
    >
      <h2>Retorno ao estoque</h2>
      <p className="fino" style={{ margin: 0 }}>Material que saiu e voltou sem ser usado. Soma ao saldo e devolve a quantidade ao projeto. Não conta como compra.</p>
      <SeletorMaterial estoque={estoque} valor={material} aoMudar={(id) => (setMaterial(id), setProjeto(''))} />
      <fieldset className="escolha-destino">
        <legend>De onde voltou</legend>
        <label className={origem === 'projeto' ? 'marcado' : ''}>
          <input type="radio" name="origem" checked={origem === 'projeto'} onChange={() => setOrigem('projeto')} />
          De um projeto
        </label>
        <label className={origem === 'geral' ? 'marcado' : ''}>
          <input type="radio" name="origem" checked={origem === 'geral'} onChange={() => (setOrigem('geral'), setProjeto(''))} />
          Uso geral
        </label>
      </fieldset>
      {origem === 'projeto' && (
        <label className="campo">
          <span className="campo-rotulo">
            Projeto <span className="obrigatorio">*</span>
          </span>
          <select value={projeto} onChange={(e) => setProjeto(e.target.value)} disabled={!material}>
            <option value="">{!material ? 'Escolha o material primeiro' : projetos.length ? 'Escolha o projeto…' : 'Nenhum projeto recebeu este material'}</option>
            {projetos.map((p) => (
              <option key={p.id} value={p.id}>
                {nomeProjeto.rotulo(p)} · saiu {formatarQuantidade(saiuPorProjeto.saiu.get(p.id) ?? 0)}, já voltou {formatarQuantidade(saiuPorProjeto.voltou.get(p.id) ?? 0)}
              </option>
            ))}
          </select>
          {material && !projetos.length && <span className="campo-ajuda">Nenhum projeto recebeu este material. Se ele veio do uso geral, marque “Uso geral”.</span>}
        </label>
      )}
      <div className="grade-campos">
        <label className="campo">
          <span className="campo-rotulo">
            Quantidade que voltou{m ? ` (${m.unidade})` : ''} <span className="obrigatorio">*</span>
          </span>
          <input inputMode="decimal" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} placeholder="0" />
          {m && origem === 'projeto' && projeto && <span className="campo-ajuda">Pode voltar até {qtd(pode_voltar, m.unidade)} (saiu {qtd(saiu, m.unidade)}, já voltou {qtd(voltou, m.unidade)}).</span>}
          {m && <span className="campo-ajuda">Saldo agora: {qtd(saldo, m.unidade)}</span>}
        </label>
        <label className="campo">
          <span className="campo-rotulo">Equipe que devolveu</span>
          <select
            value={equipe}
            onChange={(e) => {
              setEquipe(e.target.value);
              if (quem && integrantes.lista.find((i) => i.id === quem)?.equipe_id !== e.target.value) setQuem('');
            }}
          >
            <option value="">—</option>
            {equipesAtivas.map((x) => (
              <option key={x.id} value={x.id}>
                {x.nome as string}
              </option>
            ))}
          </select>
        </label>
        <label className="campo">
          <span className="campo-rotulo">Quem devolveu</span>
          <select
            value={quem}
            onChange={(e) => {
              setQuem(e.target.value);
              const i = integrantes.lista.find((x) => x.id === e.target.value);
              if (i?.equipe_id) setEquipe(String(i.equipe_id));
            }}
          >
            <option value="">—</option>
            {pessoas.map((i) => (
              <option key={i.id} value={i.id}>
                {i.nome as string}
                {!equipe && nomeEquipe(i.equipe_id) ? ` (${nomeEquipe(i.equipe_id)})` : ''}
              </option>
            ))}
          </select>
        </label>
        <label className="campo">
          <span className="campo-rotulo">Observação</span>
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: sobrou da montagem" autoComplete="off" />
        </label>
      </div>
      {erro && (
        <p className="erro" role="alert">
          {erro}
        </p>
      )}
      <div className="acoes">
        <button className="primario grande" disabled={enviando || conexao !== 'conectado'}>
          {enviando ? 'Gravando…' : 'Confirmar retorno'}
        </button>
      </div>
    </form>
  );
}

/** Ajuste de inventário: informa o que foi contado e o sistema grava a diferença (sobra entra, falta sai). */
function FormAjuste({ estoque, inicial, aoGravar }: { estoque: Estoque; inicial: string | null; aoGravar: (msg: string) => void }) {
  const [material, setMaterial] = useState<string | null>(inicial);
  const [contada, setContada] = useState('');
  const [motivo, setMotivo] = useState('Contagem do inventário');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const codigo = useCodigoDoEnvio();
  const m = material ? estoque.material(material) : undefined;
  const saldo = material ? estoque.saldoDe(material) : 0;
  const preenchida = contada.trim() !== '';
  const q = numeroDe(contada);
  const diferenca = preenchida && q >= 0 ? Math.round((q - saldo) * 1e9) / 1e9 : null;
  return (
    <form
      className="cartao form-rapido"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!material) return setErro('Escolha o material.');
        if (!preenchida || !(q >= 0)) return setErro('Informe a quantidade contada (pode ser zero).');
        if (diferenca === null || Math.abs(diferenca) < 1e-9) return setErro('A quantidade contada é igual ao saldo do sistema: não há o que ajustar.');
        if (!motivo.trim()) return setErro('Explique o motivo do ajuste.');
        setErro(null);
        setEnviando(true);
        try {
          const conteudo = { material_id: material, sentido: diferenca > 0 ? 'entrada' : 'saida', ajuste: true, quantidade: Math.abs(diferenca), data: hojeEmSaoPaulo(), motivo: motivo.trim() };
          const { repetido } = await dados.criarUmaVez('movimentacoes', conteudo, codigo.para(conteudo));
          codigo.concluir();
          aoGravar(`Inventário ajustado: ${m?.nome ?? 'material'} foi de ${qtd(saldo, m?.unidade)} para ${qtd(q, m?.unidade)} (${diferenca > 0 ? 'sobra de' : 'falta de'} ${qtd(Math.abs(diferenca), m?.unidade)}).${repetido ? JA_GRAVADO : ''}`);
          setMaterial(null);
          setContada('');
        } catch (err) {
          setErro(mensagemDeErro(err));
        }
        setEnviando(false);
      }}
    >
      <h2>Ajustar inventário</h2>
      <p className="fino" style={{ margin: 0 }}>Conte o material na prateleira e informe o que há de verdade. O sistema grava só a diferença. Não conta como compra nem como uso em projeto.</p>
      <SeletorMaterial estoque={estoque} valor={material} aoMudar={(id) => setMaterial(id)} />
      {m && <p className="fino" style={{ margin: 0 }}>Saldo no sistema agora: <strong>{qtd(saldo, m.unidade)}</strong></p>}
      <label className="campo">
        <span className="campo-rotulo">
          Quantidade contada{m ? ` (${m.unidade})` : ''} <span className="obrigatorio">*</span>
        </span>
        <input inputMode="decimal" value={contada} onChange={(e) => setContada(e.target.value)} placeholder="0" />
        {m && diferenca !== null && (
          <span className="campo-ajuda">
            {Math.abs(diferenca) < 1e-9 ? 'Igual ao saldo: nada a ajustar.' : diferenca > 0 ? `Sobra de ${qtd(diferenca, m.unidade)}: vai entrar no estoque.` : `Falta de ${qtd(-diferenca, m.unidade)}: vai sair do estoque.`}
          </span>
        )}
      </label>
      <label className="campo">
        <span className="campo-rotulo">
          Motivo <span className="obrigatorio">*</span>
        </span>
        <input value={motivo} onChange={(e) => setMotivo(e.target.value)} />
      </label>
      {erro && <p className="erro">{erro}</p>}
      <button type="submit" className="botao" disabled={enviando}>
        {enviando ? 'Gravando…' : 'Confirmar ajuste'}
      </button>
    </form>
  );
}

function FormSaida({ estoque, inicial, projetoInicial, aoGravar }: { estoque: Estoque; inicial: string | null; projetoInicial: string | null; aoGravar: (msg: string) => void }) {
  const conexao = useConexao();
  const integrantes = useTabela('integrantes');
  const equipes = useTabela('equipes');
  const producao = useTabela('producao');
  const nomeProjeto = useClienteDoProjeto();
  const [material, setMaterial] = useState<string | null>(inicial);
  const [quantidade, setQuantidade] = useState('');
  const [quem, setQuem] = useState('');
  const [equipe, setEquipe] = useState('');
  const [destino, setDestino] = useState<'geral' | 'projeto'>(projetoInicial ? 'projeto' : 'geral');
  const [projeto, setProjeto] = useState(projetoInicial ?? '');
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const codigo = useCodigoDoEnvio();
  const m = material ? estoque.material(material) : undefined;
  const saldo = material ? estoque.saldoDe(material) : 0;
  const q = numeroDe(quantidade);
  const nomeEquipe = (id: unknown) => equipes.lista.find((e) => e.id === id)?.nome as string | undefined;
  const equipesAtivas = equipes.lista.filter((e) => e.ativa !== false).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  const ativos = integrantes.lista
    .filter((i) => i.ativo !== false && (!equipe || i.equipe_id === equipe))
    .sort((a, b) => String(nomeEquipe(a.equipe_id) ?? '').localeCompare(String(nomeEquipe(b.equipe_id) ?? '')) || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  const projetos = producao.lista.slice().sort((x, y) => Number(x.etapa === 'Concluído') - Number(y.etapa === 'Concluído') || nomeProjeto.ordem(x, y));
  return (
    <form
      className="cartao form-rapido"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!material) return setErro('Escolha o material.');
        if (!(q > 0)) return setErro('Informe uma quantidade maior que zero.');
        if (q > saldo + 1e-9) return setErro(`Saldo insuficiente: há ${qtd(saldo, m?.unidade)} no estoque.`);
        if (!equipe) return setErro('Escolha a equipe que retirou o material.');
        if (destino === 'projeto' && !projeto) return setErro('Escolha o projeto que vai receber o material.');
        setErro(null);
        setEnviando(true);
        try {
          const conteudo = {
            material_id: material,
            sentido: 'saida',
            quantidade: q,
            data: hojeEmSaoPaulo(),
            equipe_id: equipe,
            integrante_id: quem || null,
            destino,
            producao_id: destino === 'projeto' ? projeto : null,
            motivo: motivo.trim() || null,
          };
          const { repetido } = await dados.criarUmaVez('movimentacoes', conteudo, codigo.para(conteudo));
          codigo.concluir();
          const p = producao.lista.find((x) => x.id === projeto);
          aoGravar(
            `Saída registrada: ${qtd(q, m?.unidade)} de ${m?.nome ?? 'material'} · equipe ${nomeEquipe(equipe) ?? ''} · ${destino === 'projeto' && p ? `projeto ${nomeProjeto.rotulo(p)}` : 'uso geral'}. Saldo: ${qtd(repetido ? saldo : saldo - q, m?.unidade)}.${repetido ? JA_GRAVADO : ''}`,
          );
          setMaterial(null);
          setQuantidade('');
        } catch (err) {
          setErro(mensagemDeErro(err));
        }
        setEnviando(false);
      }}
    >
      <h2>Registrar saída</h2>
      <SeletorMaterial estoque={estoque} valor={material} aoMudar={setMaterial} />
      <div className="grade-campos">
        <label className="campo">
          <span className="campo-rotulo">
            Quantidade{m ? ` (${m.unidade})` : ''} <span className="obrigatorio">*</span>
          </span>
          <input inputMode="decimal" value={quantidade} onChange={(e) => setQuantidade(e.target.value)} placeholder="0" />
          {m && <span className="campo-ajuda">Saldo: {qtd(saldo, m.unidade)}</span>}
        </label>
      </div>
      <fieldset className="escolha-destino escolha-equipe">
        <legend>
          Equipe que retirou <span className="obrigatorio">*</span>
        </legend>
        {equipesAtivas.map((x) => (
          <label key={x.id} className={equipe === x.id ? 'marcado' : ''}>
            <input
              type="radio"
              name="equipe"
              checked={equipe === x.id}
              onChange={() => {
                setEquipe(x.id);
                setErro(null);
                if (quem && integrantes.lista.find((i) => i.id === quem)?.equipe_id !== x.id) setQuem('');
              }}
            />
            {x.nome as string}
          </label>
        ))}
      </fieldset>
      <div className="grade-campos">
        <label className="campo">
          <span className="campo-rotulo">Quem retirou</span>
          <select
            value={quem}
            onChange={(e) => {
              setQuem(e.target.value);
              const i = integrantes.lista.find((x) => x.id === e.target.value);
              if (i?.equipe_id) setEquipe(String(i.equipe_id));
            }}
          >
            <option value="">—</option>
            {ativos.map((i) => (
              <option key={i.id} value={i.id}>
                {i.nome as string}
                {!equipe && nomeEquipe(i.equipe_id) ? ` · ${nomeEquipe(i.equipe_id)}` : ''}
              </option>
            ))}
          </select>
          <span className="campo-ajuda">Opcional. {integrantes.lista.length ? '' : 'Cadastre os integrantes em Configurações → Equipes.'}</span>
        </label>
      </div>
      <fieldset className="escolha-destino">
        <legend>Uso</legend>
        <label className={destino === 'geral' ? 'marcado' : ''}>
          <input type="radio" name="destino" checked={destino === 'geral'} onChange={() => setDestino('geral')} />
          Uso geral
        </label>
        <label className={destino === 'projeto' ? 'marcado' : ''}>
          <input type="radio" name="destino" checked={destino === 'projeto'} onChange={() => setDestino('projeto')} />
          Para projeto
        </label>
      </fieldset>
      <div className="grade-campos">
        {destino === 'projeto' && (
          <label className="campo">
            <span className="campo-rotulo">
              Projeto <span className="obrigatorio">*</span>
            </span>
            <select
              value={projeto}
              onChange={(e) => {
                setProjeto(e.target.value);
                const p = producao.lista.find((x) => x.id === e.target.value);
                if (!equipe && p?.equipe_id) setEquipe(String(p.equipe_id));
              }}
            >
              <option value="">Selecione</option>
              {projetos.map((p) => (
                <option key={p.id} value={p.id}>
                  {nomeProjeto.rotulo(p)} · {p.etapa as string}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="campo">
          <span className="campo-rotulo">Motivo</span>
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} autoComplete="off" placeholder="Ex.: montagem, reposição, perda…" />
        </label>
      </div>
      {erro && (
        <p className="erro" role="alert">
          {erro}
        </p>
      )}
      <div className="acoes">
        <button className="primario grande" disabled={enviando || conexao !== 'conectado'}>
          {enviando ? 'Gravando…' : 'Confirmar saída'}
        </button>
      </div>
    </form>
  );
}

/**
 * Editar um lançamento já feito (entrada ou saída): os mesmos campos do lançamento rápido.
 * Grava com a conferência de versão (se outra pessoa mexeu ao mesmo tempo, mostra o que mudou)
 * e o servidor recusa a alteração que deixaria o saldo negativo.
 */
export function EditorMovimentacao({ m, estoque, aoFechar }: { m: Registro; estoque: Estoque; aoFechar: () => void }) {
  const edicao = useEdicao('movimentacoes', m);
  const pode = usePode('movimentacoes');
  const conexao = useConexao();
  const integrantes = useTabela('integrantes');
  const equipes = useTabela('equipes');
  const producao = useTabela('producao');
  const nomeProjeto = useClienteDoProjeto();
  const [erroFoto, setErroFoto] = useState<string | null>(null);
  const [erroDesfazer, setErroDesfazer] = useState<string | null>(null);
  const [enviandoFoto, setEnviandoFoto] = useState(false);
  const veCusto = useCamposVisiveis('movimentacoes', ['custo_unitario']).length > 0;
  const v = (c: string) => edicao.valor(c);
  const saida = m.sentido === 'saida';
  const retorno = Boolean(m.retorno);
  const mat = estoque.material(v('material_id'));
  const equipe = (v('equipe_id') as string | null) ?? '';
  const equipesAtivas = equipes.lista.filter((e) => e.ativa !== false || e.id === equipe).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  const pessoas = integrantes.lista.filter((i) => (i.ativo !== false || i.id === v('integrante_id')) && (!equipe || i.equipe_id === equipe));
  const projetos = producao.lista.slice().sort((x, y) => Number(x.etapa === 'Concluído') - Number(y.etapa === 'Concluído') || nomeProjeto.ordem(x, y));
  const texto = (c: string, rotulo: string, extra: Record<string, unknown> = {}) => (
    <label className="campo">
      <span className="campo-rotulo">{rotulo}</span>
      <input value={(v(c) as string) ?? ''} onChange={(e) => edicao.mudar(c, e.target.value || null)} autoComplete="off" {...extra} />
    </label>
  );
  const desativado = !pode.gravar;
  return (
    <div className="cartao editor editor-movimentacao">
      <div className="editor-topo">
        <h2>Editar {saida ? 'saída' : retorno ? 'retorno' : 'entrada'}</h2>
        <button type="button" className="link" onClick={aoFechar}>
          Fechar
        </button>
      </div>
      <fieldset disabled={desativado} className="sem-borda">
        <SeletorMaterial estoque={estoque} valor={(v('material_id') as string) ?? null} aoMudar={(id) => edicao.mudar('material_id', id)} mostrarCusto={veCusto} />
        <div className="grade-campos">
          <label className="campo">
            <span className="campo-rotulo">
              Quantidade{mat ? ` (${mat.unidade})` : ''} <span className="obrigatorio">*</span>
            </span>
            <CampoNumero valor={v('quantidade')} aoMudar={(n) => edicao.mudar('quantidade', n)} />
          </label>
          <label className="campo">
            <span className="campo-rotulo">
              Data <span className="obrigatorio">*</span>
            </span>
            <input type="date" value={(v('data') as string) ?? ''} max={hojeEmSaoPaulo()} onChange={(e) => edicao.mudar('data', e.target.value || null)} />
          </label>
          {!saida && !retorno && texto('fornecedor', 'Fornecedor')}
          {!saida && !retorno && texto('nota_numero', 'Número da nota', { inputMode: 'numeric' })}
          {!saida && !retorno && veCusto && (
            <label className="campo">
              <span className="campo-rotulo">Custo unitário (R$)</span>
              <CampoNumero valor={v('custo_unitario')} placeholder="vazio = aguardando custo" aoMudar={(n) => edicao.mudar('custo_unitario', n)} />
            </label>
          )}
          {texto('motivo', saida ? 'Motivo' : 'Observação')}
        </div>
        {saida && (
          <>
            <fieldset className="escolha-destino escolha-equipe">
              <legend>
                Equipe que retirou <span className="obrigatorio">*</span>
              </legend>
              {equipesAtivas.map((x) => (
                <label key={x.id} className={equipe === x.id ? 'marcado' : ''}>
                  <input
                    type="radio"
                    name={`equipe-${m.id}`}
                    checked={equipe === x.id}
                    onChange={() => {
                      edicao.mudar('equipe_id', x.id);
                      if (v('integrante_id') && integrantes.lista.find((i) => i.id === v('integrante_id'))?.equipe_id !== x.id) edicao.mudar('integrante_id', null);
                    }}
                  />
                  {x.nome as string}
                </label>
              ))}
            </fieldset>
            <div className="grade-campos">
              <label className="campo">
                <span className="campo-rotulo">Quem retirou</span>
                <select
                  value={(v('integrante_id') as string) ?? ''}
                  onChange={(e) => {
                    edicao.mudar('integrante_id', e.target.value || null);
                    const i = integrantes.lista.find((x) => x.id === e.target.value);
                    if (i?.equipe_id && i.equipe_id !== equipe) edicao.mudar('equipe_id', i.equipe_id);
                  }}
                >
                  <option value="">—</option>
                  {pessoas.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.nome as string}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <fieldset className="escolha-destino">
              <legend>Uso</legend>
              <label className={v('destino') !== 'projeto' ? 'marcado' : ''}>
                <input type="radio" name={`destino-${m.id}`} checked={v('destino') !== 'projeto'} onChange={() => (edicao.mudar('destino', 'geral'), edicao.mudar('producao_id', null))} />
                Uso geral
              </label>
              <label className={v('destino') === 'projeto' ? 'marcado' : ''}>
                <input type="radio" name={`destino-${m.id}`} checked={v('destino') === 'projeto'} onChange={() => edicao.mudar('destino', 'projeto')} />
                Para projeto
              </label>
            </fieldset>
            {v('destino') === 'projeto' && (
              <div className="grade-campos">
                <label className="campo">
                  <span className="campo-rotulo">
                    Projeto <span className="obrigatorio">*</span>
                  </span>
                  <select value={(v('producao_id') as string) ?? ''} onChange={(e) => edicao.mudar('producao_id', e.target.value || null)}>
                    <option value="">Selecione</option>
                    {projetos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {nomeProjeto.rotulo(p)} · {p.etapa as string}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
          </>
        )}
        {!saida && !retorno && (
          <div className="campo foto-nota">
            <span className="campo-rotulo">Foto da nota</span>
            <span>
              {m.nota_foto ? (
                <a href={`/api/movimentacoes/${m.id}/nota`} target="_blank" rel="noreferrer">
                  Ver a foto atual
                </a>
              ) : (
                <span className="fino">Sem foto.</span>
              )}{' '}
              {pode.gravar && (
                <label className="botao secundario botao-foto">
                  {enviandoFoto ? 'Enviando…' : m.nota_foto ? 'Trocar a foto' : 'Enviar foto'}
                  <input
                    className="escondido"
                    type="file"
                    accept="image/*,application/pdf"
                    aria-label="Foto da nota"
                    disabled={enviandoFoto || conexao !== 'conectado' || edicao.alterados.length > 0}
                    onChange={async (e) => {
                      const f = e.target.files?.[0];
                      e.target.value = '';
                      if (!f) return;
                      setErroFoto(null);
                      setEnviandoFoto(true);
                      try {
                        await enviarFotoDaNota(m, f);
                      } catch (err) {
                        setErroFoto(mensagemDeErro(err));
                      }
                      setEnviandoFoto(false);
                    }}
                  />
                </label>
              )}
            </span>
            {edicao.alterados.length > 0 && <span className="campo-ajuda">Salve as alterações antes de trocar a foto.</span>}
            {erroFoto && <span className="erro">{erroFoto}</span>}
          </div>
        )}
      </fieldset>
      {pode.gravar && <BarraSalvar edicao={edicao} />}
      {pode.gravar && (
        <div className="acoes" style={{ justifyContent: 'flex-start' }}>
          <button
            type="button"
            className="perigo"
            disabled={conexao !== 'conectado'}
            onClick={async () => {
              if (!confirm('Desfazer este lançamento? Ele vai para a lixeira (dá para restaurar).')) return;
              try {
                await dados.excluir('movimentacoes', m);
                aoFechar();
              } catch (err) {
                setErroDesfazer(mensagemDeErro(err));
              }
            }}
          >
            Desfazer lançamento
          </button>
          {erroDesfazer && <span className="erro">{erroDesfazer}</span>}
        </div>
      )}
    </div>
  );
}

/** Descrição curta de uma movimentação (data, material, projeto, motivo). */
export function useDescricaoMovimentacao() {
  const producao = useTabela('producao');
  const nomeProjeto = useClienteDoProjeto();
  const integrantes = useTabela('integrantes');
  const equipes = useTabela('equipes');
  const porId = useMemo(
    () => ({
      producao: new Map(producao.lista.map((x) => [x.id, x])),
      integrantes: new Map(integrantes.lista.map((x) => [x.id, x])),
      equipes: new Map(equipes.lista.map((x) => [x.id, x])),
    }),
    [producao.lista, integrantes.lista, equipes.lista],
  );
  return (m: Registro) => {
    const partes: string[] = [];
    if (m.ajuste) {
      partes.push(`Ajuste de inventário (${m.sentido === 'saida' ? 'falta' : 'sobra'})`);
    } else if (m.sentido === 'saida') {
      const p = porId.producao.get(String(m.producao_id));
      partes.push(m.destino === 'projeto' ? `Projeto: ${p ? nomeProjeto.rotulo(p) : 'projeto removido'}` : 'Uso geral');
      const i = porId.integrantes.get(String(m.integrante_id));
      const e = porId.equipes.get(String(m.equipe_id));
      if (i || e) partes.push([i?.nome, e ? `Equipe ${e.nome}` : ''].filter(Boolean).join(' · '));
    } else if (m.retorno) {
      const p = porId.producao.get(String(m.producao_id));
      partes.push(m.producao_id ? `Retorno do projeto: ${p ? nomeProjeto.rotulo(p) : 'projeto removido'}` : 'Retorno do uso geral');
      const i = porId.integrantes.get(String(m.integrante_id));
      const e = porId.equipes.get(String(m.equipe_id));
      if (i || e) partes.push([i?.nome, e ? `Equipe ${e.nome}` : ''].filter(Boolean).join(' · '));
    } else {
      if (m.fornecedor) partes.push(String(m.fornecedor));
      if (m.nota_numero) partes.push(`NF ${m.nota_numero}`);
    }
    if (m.motivo) partes.push(String(m.motivo));
    return partes.join(' · ');
  };
}

export function EntradaSaida() {
  const estoque = useEstoque();
  const consulta = useConsulta();
  const pode = usePode('movimentacoes');
  const conexao = useConexao();
  const descrever = useDescricaoMovimentacao();
  const [mensagem, setMensagem] = useState<string | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [editando, setEditando] = useState<string | null>(null);
  const modo = consulta.get('modo');
  const hoje = hojeEmSaoPaulo();
  const deHoje = estoque.movimentacoes.lista
    // Feitos hoje (horário de Brasília) ou com a data de hoje; os importados do v84 não entram.
    .filter((m) => !m.id.startsWith('v84-') && (m.data === hoje || diaEmSaoPaulo(m.criado_em) === hoje))
    .sort(maisRecentes)
    .slice(0, 30);
  const [alerta, setAlerta] = useState<string | null>(null);
  const gravou = (msg: string, novoAlerta?: string) => {
    setMensagem(msg);
    setAlerta(novoAlerta ?? null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  return (
    <section className="pagina entrada-saida">
      <h1>Entrada e saída rápida</h1>
      {mensagem && (
        <p className="aviso-sucesso" role="status">
          {mensagem}
        </p>
      )}
      {alerta && (
        <p className="aviso-colega" role="alert">
          {alerta}
        </p>
      )}
      {!pode.gravar ? (
        <p className="fino">O seu perfil só consulta o estoque.</p>
      ) : !estoque.carregado ? (
        <p className="fino">Carregando o estoque…</p>
      ) : modo === 'entrada' ? (
        <>
          <p>
            <button className="link" onClick={() => (setMensagem(null), irPara('entrada-saida'))}>
              ← Voltar
            </button>
          </p>
          <FormEntrada estoque={estoque} inicial={consulta.get('material')} aoGravar={gravou} />
        </>
      ) : modo === 'saida' ? (
        <>
          <p>
            <button className="link" onClick={() => (setMensagem(null), irPara('entrada-saida'))}>
              ← Voltar
            </button>
          </p>
          <FormSaida estoque={estoque} inicial={consulta.get('material')} projetoInicial={consulta.get('projeto')} aoGravar={gravou} />
        </>
      ) : modo === 'retorno' ? (
        <>
          <p>
            <button className="link" onClick={() => (setMensagem(null), irPara('entrada-saida'))}>
              ← Voltar
            </button>
          </p>
          <FormRetorno estoque={estoque} inicial={consulta.get('material')} projetoInicial={consulta.get('projeto')} aoGravar={gravou} />
        </>
      ) : modo === 'ajuste' ? (
        <>
          <p>
            <button className="link" onClick={() => (setMensagem(null), irPara('entrada-saida'))}>
              ← Voltar
            </button>
          </p>
          <FormAjuste estoque={estoque} inicial={consulta.get('material')} aoGravar={gravou} />
        </>
      ) : (
        <div className="botoes-grandes">
          <button className="botao-grande entrada" onClick={() => (setMensagem(null), irPara('entrada-saida', { modo: 'entrada' }))}>
            <span className="sinal">+</span>
            Registrar entrada
            <span className="fino">Chegou material (com foto da nota)</span>
          </button>
          <button className="botao-grande saida" onClick={() => (setMensagem(null), irPara('entrada-saida', { modo: 'saida' }))}>
            <span className="sinal">−</span>
            Registrar saída
            <span className="fino">Retirada para projeto ou uso geral</span>
          </button>
          <button className="botao-grande retorno" onClick={() => (setMensagem(null), irPara('entrada-saida', { modo: 'retorno' }))}>
            <span className="sinal">↩</span>
            Retorno ao estoque
            <span className="fino">Material que voltou sem ser usado</span>
          </button>
          <button className="botao-grande ajuste" onClick={() => (setMensagem(null), irPara('entrada-saida', { modo: 'ajuste' }))}>
            <span className="sinal">⚖</span>
            Ajustar inventário
            <span className="fino">Corrigir o saldo depois de contar</span>
          </button>
        </div>
      )}
      {!modo && (
        <div className="cartao">
          <h2>Lançamentos de hoje</h2>
          {erro && <p className="erro">{erro}</p>}
          {deHoje.length ? (
            <ul className="lista-movimentos">
              {deHoje.map((m) => {
                const mat = estoque.material(m.material_id);
                return (
                  <li key={m.id}>
                    <span className={`quantidade ${m.sentido === 'saida' ? 'saida' : 'entrada'}`}>
                      {m.sentido === 'saida' ? '−' : '+'}
                      {qtd(Number(m.quantidade), mat?.unidade)}
                    </span>
                    <span>
                      <strong>{(mat?.nome as string) ?? 'Material'}</strong>
                      <span className="fino"> {[dataBr(m.data), descrever(m), m.sentido === 'entrada' && m.nota_foto ? 'com foto da nota' : ''].filter(Boolean).join(' · ')}</span>
                    </span>
                    {pode.gravar && (
                      <span className="acoes-lancamento">
                        {!m.ajuste && (
                          <button className="secundario" onClick={() => setEditando(editando === m.id ? null : m.id)}>
                            {editando === m.id ? 'Fechar' : 'Editar'}
                          </button>
                        )}
                        <button
                          className="link"
                          disabled={conexao !== 'conectado'}
                          onClick={async () => {
                            if (!confirm('Desfazer este lançamento? Ele vai para a lixeira.')) return;
                            setErro(null);
                            try {
                              await dados.excluir('movimentacoes', m);
                            } catch (e) {
                              setErro(mensagemDeErro(e));
                            }
                          }}
                        >
                          Desfazer
                        </button>
                      </span>
                    )}
                    {editando === m.id && (
                      <div className="editor-em-linha">
                        <EditorMovimentacao m={m} estoque={estoque} aoFechar={() => setEditando(null)} />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="fino">Nenhum lançamento hoje.</p>
          )}
          <p className="fino">
            <a href="#/estoque?aba=historico">Ver e editar os lançamentos anteriores</a> · <a href="#/estoque">Ver o estoque completo</a>
          </p>
        </div>
      )}
    </section>
  );
}
