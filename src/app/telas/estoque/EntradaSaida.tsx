// Entrada e saída rápida: a tela do celular do almoxarifado.
// Dois botões grandes; entrada com foto da nota (custo vazio = "aguardando custo");
// saída com quem retirou, uso geral ou projeto, e motivo. O servidor recusa saída sem saldo.

import { useMemo, useRef, useState } from 'react';
import { maisRecentes } from '../../ordem';
import type { Registro } from '../../../shared/tabelas';
import type { RespostaGravacao } from '../../../shared/api';
import { dados, useConexao, useTabela } from '../../dados';
import { usePode, useUsuario } from '../../sessao';
import { mensagemDeErro } from '../../componentes/Formulario';
import { data as dataBr, reais } from '../../formato';
import { hojeEmSaoPaulo } from '../../../regras';
import { buscaMaterial, irPara, prepararFoto, qtd, useConsulta, useEstoque, type Estoque } from './dados';

const TIPOS_SUGERIDOS = ['MDF', 'Fita de borda', 'Ferragens', 'Acessórios', 'Puxadores', 'Iluminação', 'Elétrica', 'Cola', 'Insumos', 'Outros'];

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
              disabled={conexao !== 'conectado' || !novo.unidade.trim()}
              onClick={async () => {
                setErro(null);
                try {
                  const r = await dados.criar('materiais', { nome: busca.trim(), tipo: novo.tipo.trim() || null, unidade: novo.unidade.trim() });
                  aoMudar(r.id);
                  setNovo(null);
                  setBusca('');
                } catch (e) {
                  setErro(mensagemDeErro(e));
                }
              }}
            >
              Cadastrar material
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** Número digitado no celular: aceita "1,5", "1.5" e "1.000,50". */
export function numeroDe(texto: string) {
  const t = texto.trim();
  if (!t) return NaN;
  const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
  return Number.isFinite(n) ? n : NaN;
}

function FormEntrada({ estoque, inicial, aoGravar }: { estoque: Estoque; inicial: string | null; aoGravar: (msg: string) => void }) {
  const usuario = useUsuario();
  const admin = usuario.perfil === 'administrador';
  const conexao = useConexao();
  const [material, setMaterial] = useState<string | null>(inicial);
  const [quantidade, setQuantidade] = useState('');
  const [fornecedor, setFornecedor] = useState('');
  const [nota, setNota] = useState('');
  const [custo, setCusto] = useState('');
  const [quando, setQuando] = useState(hojeEmSaoPaulo());
  const [motivo, setMotivo] = useState('');
  const [foto, setFoto] = useState<File | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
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
          const r = await dados.criar('movimentacoes', {
            material_id: material,
            sentido: 'entrada',
            quantidade: q,
            data: quando,
            fornecedor: fornecedor.trim() || null,
            nota_numero: nota.trim() || null,
            motivo: motivo.trim() || null,
            ...(admin && c !== null ? { custo_unitario: c } : {}),
          });
          let aviso = '';
          if (foto) {
            try {
              await enviarFotoDaNota(r, foto);
            } catch (err) {
              aviso = ' ' + mensagemDeErro(err);
            }
          }
          aoGravar(
            `Entrada registrada: ${qtd(q, m?.unidade)} de ${m?.nome ?? 'material'}. Saldo: ${qtd(estoque.saldoDe(material) + q, m?.unidade)}.${c === null ? ' Custo: aguardando.' : ''}${aviso}`,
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
      <SeletorMaterial estoque={estoque} valor={material} aoMudar={setMaterial} permitirNovo mostrarCusto={admin} />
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
        {admin && (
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
      {!admin && <p className="fino">O custo é preenchido pela administração na lista “Aguardando custo”.</p>}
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

function FormSaida({ estoque, inicial, projetoInicial, aoGravar }: { estoque: Estoque; inicial: string | null; projetoInicial: string | null; aoGravar: (msg: string) => void }) {
  const conexao = useConexao();
  const integrantes = useTabela('integrantes');
  const equipes = useTabela('equipes');
  const producao = useTabela('producao');
  const [material, setMaterial] = useState<string | null>(inicial);
  const [quantidade, setQuantidade] = useState('');
  const [quem, setQuem] = useState('');
  const [equipe, setEquipe] = useState('');
  const [destino, setDestino] = useState<'geral' | 'projeto'>(projetoInicial ? 'projeto' : 'geral');
  const [projeto, setProjeto] = useState(projetoInicial ?? '');
  const [motivo, setMotivo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const m = material ? estoque.material(material) : undefined;
  const saldo = material ? estoque.saldoDe(material) : 0;
  const q = numeroDe(quantidade);
  const nomeEquipe = (id: unknown) => equipes.lista.find((e) => e.id === id)?.nome as string | undefined;
  const equipesAtivas = equipes.lista.filter((e) => e.ativa !== false).sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  const ativos = integrantes.lista
    .filter((i) => i.ativo !== false && (!equipe || i.equipe_id === equipe))
    .sort((a, b) => String(nomeEquipe(a.equipe_id) ?? '').localeCompare(String(nomeEquipe(b.equipe_id) ?? '')) || String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
  const projetos = producao.lista.filter((p) => p.etapa !== 'Concluído' || p.id === projeto).sort((a, b) => String(a.nome_projeto).localeCompare(String(b.nome_projeto), 'pt-BR'));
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
          await dados.criar('movimentacoes', {
            material_id: material,
            sentido: 'saida',
            quantidade: q,
            data: hojeEmSaoPaulo(),
            equipe_id: equipe,
            integrante_id: quem || null,
            destino,
            producao_id: destino === 'projeto' ? projeto : null,
            motivo: motivo.trim() || null,
          });
          const p = producao.lista.find((x) => x.id === projeto);
          aoGravar(
            `Saída registrada: ${qtd(q, m?.unidade)} de ${m?.nome ?? 'material'} · equipe ${nomeEquipe(equipe) ?? ''} · ${destino === 'projeto' && p ? `projeto ${p.nome_projeto}` : 'uso geral'}. Saldo: ${qtd(saldo - q, m?.unidade)}.`,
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
                  {p.nome_projeto as string} · {p.etapa as string}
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

/** Descrição curta de uma movimentação (data, material, projeto, motivo). */
export function useDescricaoMovimentacao() {
  const producao = useTabela('producao');
  const integrantes = useTabela('integrantes');
  const equipes = useTabela('equipes');
  return (m: Registro) => {
    const partes: string[] = [];
    if (m.sentido === 'saida') {
      const p = producao.lista.find((x) => x.id === m.producao_id);
      partes.push(m.destino === 'projeto' ? `Projeto: ${(p?.nome_projeto as string) ?? 'projeto removido'}` : 'Uso geral');
      const i = integrantes.lista.find((x) => x.id === m.integrante_id);
      const e = equipes.lista.find((x) => x.id === m.equipe_id);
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
  const modo = consulta.get('modo');
  const hoje = hojeEmSaoPaulo();
  const deHoje = estoque.movimentacoes.lista
    .filter((m) => m.data === hoje || m.criado_em.slice(0, 10) === hoje)
    .sort(maisRecentes)
    .slice(0, 30);
  const gravou = (msg: string) => {
    setMensagem(msg);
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
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="fino">Nenhum lançamento hoje.</p>
          )}
          <p className="fino">
            <a href="#/estoque">Ver o estoque completo</a>
          </p>
        </div>
      )}
    </section>
  );
}
