// Edição de registros: campos, botão Salvar com "Salvo", e a tela de conflito.

import { useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { SessaoContexto } from '../sessao';
import { TABELAS, type Campo, type NomeTabela, type Registro } from '../../shared/tabelas';
import type { RespostaConflito } from '../../shared/api';
import { dados, useConexao, useTabela } from '../dados';
import { ErroDaApi } from '../api';
import { lerNumero, numeroParaCampo, quando, valorLegivel } from '../formato';
import { Icone } from './Icone';

export const iguais = (a: unknown, b: unknown) => {
  const va = a === '' || a === undefined ? null : a;
  const vb = b === '' || b === undefined ? null : b;
  return va === vb || (typeof va === 'object' && JSON.stringify(va) === JSON.stringify(vb));
};

export function mensagemDeErro(e: unknown) {
  return e instanceof Error ? e.message : 'Não foi possível salvar.';
}

/** Rascunho de edição de um registro, com conflito e estado de gravação. */
export function useEdicao(tabela: NomeTabela, registro: Registro | undefined) {
  const [rascunho, setRascunhoEstado] = useState<Record<string, unknown>>({});
  const [base, setBaseEstado] = useState<Registro | undefined>(registro);
  const [estado, setEstado] = useState<'parado' | 'salvando' | 'salvo'>('parado');
  const [erro, setErro] = useState<string | null>(null);
  const [conflito, setConflito] = useState<RespostaConflito | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const eu = useContext(SessaoContexto);
  // Referências com o valor mais novo: os salvamentos rodam em fila e não podem usar valores antigos.
  const baseRef = useRef(base);
  const rascunhoRef = useRef(rascunho);
  const fila = useRef<Promise<void>>(Promise.resolve());
  const setBase = (b: Registro | undefined) => {
    baseRef.current = b;
    setBaseEstado(b);
  };
  const setRascunho = (f: (r: Record<string, unknown>) => Record<string, unknown>) => {
    rascunhoRef.current = f(rascunhoRef.current);
    setRascunhoEstado(rascunhoRef.current);
  };

  const alteradosDe = (b: Registro | undefined, r: Record<string, unknown>) => (b ? Object.keys(r).filter((c) => !iguais(r[c], b[c])) : []);
  const alterados = alteradosDe(base, rascunho);
  // Sem nada digitado, a tela acompanha o registro atualizado pelo tempo real.
  useEffect(() => {
    if (!alteradosDe(baseRef.current, rascunhoRef.current).length && registro && registro !== baseRef.current && (!baseRef.current || registro.versao >= baseRef.current.versao))
      setBase(registro);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [registro, alterados.length]);
  useEffect(() => {
    if (estado !== 'salvo') return;
    const t = setTimeout(() => setEstado('parado'), 2500);
    return () => clearTimeout(t);
  }, [estado]);

  const valor = (campo: string) => (campo in rascunho ? rascunho[campo] : base?.[campo]);
  const mudar = (campo: string, v: unknown) => {
    setRascunho((r) => ({ ...r, [campo]: v }));
    setErro(null);
    if (estado === 'salvo') setEstado('parado');
  };

  /** Grava na fila: espera o salvamento anterior e usa a versão mais nova. */
  function gravar(valoresOuRascunho: Record<string, unknown> | null, sobre?: Registro) {
    fila.current = fila.current.then(async () => {
      const b = sobre ?? baseRef.current;
      if (!b) return;
      const fonte = valoresOuRascunho ?? Object.fromEntries(alteradosDe(b, rascunhoRef.current).map((c) => [c, rascunhoRef.current[c] === '' ? null : rascunhoRef.current[c]]));
      const valores = Object.fromEntries(Object.entries(fonte).filter(([c, v]) => !iguais(v, b[c])));
      if (!Object.keys(valores).length) return;
      setEstado('salvando');
      setErro(null);
      try {
        const novo = await dados.alterar(tabela, b, valores);
        setBase(novo);
        // Tira do rascunho só o que foi salvo e não mudou de novo enquanto salvava.
        setRascunho((r) => Object.fromEntries(Object.entries(r).filter(([c, v]) => !(c in valores) || !iguais(v, valores[c]))));
        setEstado('salvo');
      } catch (e) {
        setEstado('parado');
        const c = e instanceof ErroDaApi ? e.conflito : null;
        if (!c) return setErro(mensagemDeErro(e));
        // Sem campo em disputa (a outra mudança foi em outros campos): combina sozinho, sem perguntar.
        const emDisputa = Object.keys(valores).filter((campo) => c.alterados.some((a) => a.campo === campo));
        if (c.atual && !c.atual.excluido_em && !emDisputa.length && !sobre) {
          dados.aplicarRegistro(tabela, c.atual.id, c.atual, c.atual.versao);
          setBase(c.atual);
          const outros = [...new Set(c.alterados.map((a) => a.por))].filter((n) => n !== eu?.nome);
          if (outros.length) setAviso(`${outros.join(', ')} também alterou este registro; as duas mudanças foram mantidas.`);
          await gravarAgora(valores, c.atual);
          return;
        }
        setConflito(c);
      }
    });
    return fila.current;
  }

  /** Nova tentativa direta (já dentro da fila), sobre a versão indicada. */
  async function gravarAgora(valores: Record<string, unknown>, sobre: Registro) {
    try {
      const novo = await dados.alterar(tabela, sobre, valores);
      setBase(novo);
      setRascunho((r) => Object.fromEntries(Object.entries(r).filter(([c, v]) => !(c in valores) || !iguais(v, valores[c]))));
      setEstado('salvo');
    } catch (e) {
      if (e instanceof ErroDaApi && e.conflito) setConflito(e.conflito);
      else setErro(mensagemDeErro(e));
    }
  }

  return {
    tabela,
    base,
    valor,
    mudar,
    alterados,
    estado,
    erro,
    conflito,
    /** Aviso de combinação automática com a mudança de outra pessoa. */
    aviso,
    /** Outra pessoa salvou enquanto este rascunho estava aberto. */
    outraPessoaAlterou: Boolean(base && registro && registro.versao > base.versao && alterados.length),
    salvar: () => gravar(null),
    /** Grava estes valores agora (listas de escolha, que não esperam sair do campo). */
    salvarValores: (valores: Record<string, unknown>) => {
      setRascunho((r) => ({ ...r, ...valores }));
      return gravar(valores);
    },
    descartar: () => {
      setRascunho(() => ({}));
      setBase(registro);
      setErro(null);
    },
    /** Resultado da tela de conflito: grava os valores escolhidos sobre a versão atual. */
    async resolver(valores: Record<string, unknown> | null) {
      const atual = conflito?.atual ?? undefined;
      setConflito(null);
      setRascunho(() => ({}));
      if (!atual || atual.excluido_em) {
        setBase(atual);
        return;
      }
      setBase(atual);
      dados.aplicarRegistro(tabela, atual.id, atual, atual.versao);
      const restantes = valores ? Object.fromEntries(Object.entries(valores).filter(([c, v]) => !iguais(v, atual[c]))) : {};
      if (Object.keys(restantes).length) await gravar(restantes, atual);
    },
  };
}

export type Edicao = ReturnType<typeof useEdicao>;

/**
 * Campo de número que guarda o texto digitado: aceita vírgula ou ponto ("3,09", "1.500"),
 * não reescreve o que a pessoa está digitando e só repassa números válidos (vazio = null).
 * (Um input type="number" controlado reescrevia "3,0" para "3" no meio da digitação: 3,09 virava 39.)
 */
export function CampoNumero({
  valor,
  aoMudar,
  inteiro = false,
  desativado,
  id,
  rotulo,
  placeholder,
  aoSair,
  className,
}: {
  valor: unknown;
  aoMudar: (v: number | null) => void;
  inteiro?: boolean;
  desativado?: boolean;
  id?: string;
  /** aria-label quando não há <label> visível. */
  rotulo?: string;
  placeholder?: string;
  aoSair?: () => void;
  className?: string;
}) {
  const [texto, setTexto] = useState(() => numeroParaCampo(valor));
  const [focado, setFocado] = useState(false);
  // Valor mudou de fora (tempo real, conflito resolvido, outro registro): mostra o novo, se não estiver digitando.
  useEffect(() => {
    if (!focado) setTexto(numeroParaCampo(valor));
  }, [valor, focado]);
  const lido = lerNumero(texto);
  const invalido = lido !== null && (!Number.isFinite(lido) || (inteiro && !Number.isInteger(lido)));
  return (
    <input
      id={id}
      type="text"
      inputMode={inteiro ? 'numeric' : 'decimal'}
      autoComplete="off"
      aria-label={rotulo}
      aria-invalid={invalido || undefined}
      title={invalido ? (inteiro ? 'Use um número inteiro.' : 'Número inválido.') : undefined}
      className={[className, invalido ? 'campo-invalido' : ''].filter(Boolean).join(' ') || undefined}
      placeholder={placeholder}
      value={texto}
      disabled={desativado}
      onFocus={() => setFocado(true)}
      onChange={(e) => {
        setTexto(e.target.value);
        const n = lerNumero(e.target.value);
        if (n === null) aoMudar(null);
        else if (Number.isFinite(n) && (!inteiro || Number.isInteger(n))) aoMudar(n);
      }}
      onBlur={() => {
        setFocado(false);
        if (!invalido) setTexto(numeroParaCampo(lido));
        aoSair?.();
      }}
    />
  );
}

/**
 * Trava de envio: enquanto um formulário grava, novos toques são ignorados (no 4G, um toque duplo
 * criava dois registros). `proteger` embrulha o onSubmit; `enviando` desativa o botão.
 */
export function useTravaDeEnvio() {
  const [enviando, setEnviando] = useState(false);
  const ocupado = useRef(false);
  const proteger =
    <E extends { preventDefault(): void }>(f: (e: E) => unknown) =>
    (e: E) => {
      if (ocupado.current) return e.preventDefault();
      ocupado.current = true;
      setEnviando(true);
      void Promise.resolve(f(e)).finally(() => {
        ocupado.current = false;
        setEnviando(false);
      });
    };
  return { enviando, proteger };
}

/** Excluir com o erro visível (antes, uma falha no 4G ao tocar no "×" não dizia nada). */
export function useExcluir() {
  const [erro, setErro] = useState<string | null>(null);
  const excluir = (tabela: NomeTabela, registro: Registro, pergunta?: string) => {
    if (pergunta && !confirm(pergunta)) return;
    setErro(null);
    dados.excluir(tabela, registro).catch((e) => setErro(mensagemDeErro(e)));
  };
  return { erro, excluir };
}

/** Campo de formulário montado a partir da definição da tabela. */
export function CampoEditavel({
  tabela,
  nome,
  valor,
  aoMudar,
  desativado,
  rotulo,
  ajuda,
  multilinha,
}: {
  tabela: NomeTabela;
  nome: string;
  valor: unknown;
  aoMudar: (v: unknown) => void;
  desativado?: boolean;
  rotulo?: string;
  ajuda?: ReactNode;
  multilinha?: boolean;
}) {
  const campo: Campo | undefined = (TABELAS[tabela].campos as Record<string, Campo>)[nome];
  if (!campo) return null;
  // O id fica estável (roteiros e atalhos), mas o rótulo aponta para o campo de dentro (sem htmlFor):
  // com dois formulários da mesma tabela na tela, tocar no rótulo foca o campo certo.
  const id = `${tabela}-${nome}`;
  const texto = rotulo ?? campo.rotulo;
  let controle: ReactNode;
  if (campo.tipo === 'booleano') {
    return (
      <label className="campo campo-marcar">
        <input id={id} type="checkbox" checked={Boolean(valor)} disabled={desativado} onChange={(e) => aoMudar(e.target.checked)} />
        <span>{texto}</span>
      </label>
    );
  }
  if (campo.ref) {
    return (
      <label className="campo">
        <span className="campo-rotulo">
          {texto}
          {campo.obrigatorio && <span className="obrigatorio"> *</span>}
        </span>
        <SelecaoRef id={id} tabela={campo.ref as NomeTabela} valor={valor as string | null} aoMudar={aoMudar} desativado={desativado} obrigatorio={campo.obrigatorio} />
        {ajuda && <span className="campo-ajuda">{ajuda}</span>}
      </label>
    );
  }
  if (campo.opcoes) {
    controle = (
      <select id={id} value={valor === null || valor === undefined ? '' : String(valor)} disabled={desativado} onChange={(e) => aoMudar(campo.tipo === 'inteiro' ? Number(e.target.value) : e.target.value)}>
        {!campo.obrigatorio && <option value="">—</option>}
        {campo.opcoes.map((o) => (
          <option key={String(o)} value={String(o)}>
            {String(o)}
          </option>
        ))}
      </select>
    );
  } else if (campo.tipo === 'inteiro' || campo.tipo === 'decimal') {
    controle = <CampoNumero id={id} valor={valor} inteiro={campo.tipo === 'inteiro'} desativado={desativado} aoMudar={aoMudar} />;
  } else if (campo.tipo === 'data') {
    controle = <input id={id} type="date" value={(valor as string) ?? ''} disabled={desativado} onChange={(e) => aoMudar(e.target.value || null)} />;
  } else if (multilinha) {
    controle = <textarea id={id} rows={3} value={(valor as string) ?? ''} disabled={desativado} onChange={(e) => aoMudar(e.target.value)} />;
  } else {
    controle = (
      <input
        id={id}
        type={nome === 'email' ? 'email' : 'text'}
        autoComplete="off"
        value={(valor as string) ?? ''}
        disabled={desativado}
        onChange={(e) => aoMudar(e.target.value)}
      />
    );
  }
  return (
    <label className="campo">
      <span className="campo-rotulo">
        {texto}
        {campo.obrigatorio && <span className="obrigatorio"> *</span>}
      </span>
      {controle}
      {ajuda && <span className="campo-ajuda">{ajuda}</span>}
    </label>
  );
}

/** Escolha de um registro de outra tabela (cliente, equipe, orçamento...). */
export function SelecaoRef({
  id,
  tabela,
  valor,
  aoMudar,
  desativado,
  obrigatorio,
  filtro,
}: {
  id?: string;
  tabela: NomeTabela;
  valor: string | null | undefined;
  aoMudar: (v: string | null) => void;
  desativado?: boolean;
  obrigatorio?: boolean;
  filtro?: (r: Registro) => boolean;
}) {
  const t = useTabela(tabela);
  const def = TABELAS[tabela];
  const opcoes = t.lista
    .filter((r) => !filtro || filtro(r) || r.id === valor)
    .map((r) => ({ id: r.id, titulo: def.titulo(r) }))
    .sort((a, b) => a.titulo.localeCompare(b.titulo, 'pt-BR'));
  const atualForaDaLista = valor && !opcoes.some((o) => o.id === valor);
  return (
    <select id={id} value={valor ?? ''} disabled={desativado} onChange={(e) => aoMudar(e.target.value || null)}>
      {!obrigatorio && <option value="">—</option>}
      {obrigatorio && !valor && <option value="">Selecione</option>}
      {atualForaDaLista && <option value={valor}>{t.carregada ? '(registro na lixeira)' : 'Carregando…'}</option>}
      {opcoes.map((o) => (
        <option key={o.id} value={o.id}>
          {o.titulo}
        </option>
      ))}
    </select>
  );
}

/** Barra com Salvar/Descartar, o aviso "Salvo" e erros. O Salvar fica desativado sem conexão. */
export function BarraSalvar({ edicao, rotulo = 'Salvar' }: { edicao: Edicao; rotulo?: string }) {
  const conexao = useConexao();
  const semConexao = conexao !== 'conectado';
  return (
    <div className="barra-salvar">
      {edicao.outraPessoaAlterou && (
        <p className="aviso-colega">
          <Icone nome="aviso" tamanho={16} /> Outra pessoa salvou este registro enquanto você editava. Ao salvar, você escolhe o que fica.
        </p>
      )}
      {edicao.erro && <p className="erro" role="alert">{edicao.erro}</p>}
      {edicao.aviso && <p className="fino" role="status">{edicao.aviso}</p>}
      <div className="acoes">
        {edicao.estado === 'salvo' && <span className="salvo" role="status">Salvo</span>}
        {edicao.alterados.length > 0 && (
          <button type="button" className="secundario" onClick={edicao.descartar}>
            Descartar
          </button>
        )}
        <button
          type="button"
          className="primario"
          disabled={!edicao.alterados.length || edicao.estado === 'salvando' || semConexao}
          title={semConexao ? 'Sem conexão: aguarde o sinal voltar para salvar.' : undefined}
          onClick={() => void edicao.salvar()}
        >
          {edicao.estado === 'salvando' ? 'Salvando…' : rotulo}
        </button>
      </div>
      {edicao.conflito && (
        <TelaConflito
          tabela={edicao.tabela}
          conflito={edicao.conflito}
          meus={Object.fromEntries(edicao.alterados.map((c) => [c, edicao.valor(c)]))}
          aoResolver={(v) => void edicao.resolver(v)}
        />
      )}
    </div>
  );
}

/** Mesmo registro, ao mesmo tempo: mostra campo a campo o que mudou e deixa escolher. */
export function TelaConflito({
  tabela,
  conflito,
  meus,
  aoResolver,
}: {
  tabela: NomeTabela;
  conflito: RespostaConflito;
  meus: Record<string, unknown>;
  aoResolver: (valores: Record<string, unknown> | null) => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const unico = useId().replace(/[^a-zA-Z0-9]/g, '');
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  const campos = TABELAS[tabela].campos as Record<string, Campo>;
  const doColega = new Map(conflito.alterados.map((a) => [a.campo, a]));
  const emDisputa = Object.keys(meus).filter((c) => doColega.has(c));
  const soMeus = Object.keys(meus).filter((c) => !doColega.has(c));
  const soDoColega = conflito.alterados.filter((a) => !(a.campo in meus));
  const [escolha, setEscolha] = useState<Record<string, 'minha' | 'colega'>>(Object.fromEntries(emDisputa.map((c) => [c, 'minha'])));
  const naLixeira = Boolean(conflito.atual?.excluido_em);
  const rotulo = (c: string) => campos[c]?.rotulo ?? c;

  const combinar = () =>
    aoResolver({
      ...Object.fromEntries(soMeus.map((c) => [c, meus[c]])),
      ...Object.fromEntries(emDisputa.filter((c) => escolha[c] === 'minha').map((c) => [c, meus[c]])),
    });

  return (
    <dialog ref={ref} className="conflito" onCancel={(e) => e.preventDefault()} aria-labelledby={`titulo-conflito-${unico}`}>
      <h2 id={`titulo-conflito-${unico}`}>{naLixeira ? 'Este registro foi para a lixeira' : 'Outra pessoa alterou este registro'}</h2>
      <p>{conflito.mensagem}</p>
      {!naLixeira && (
        <>
          {emDisputa.length > 0 && (
            <table className="tabela-conflito">
              <thead>
                <tr>
                  <th>Campo</th>
                  <th>Sua versão</th>
                  <th>Versão do colega</th>
                </tr>
              </thead>
              <tbody>
                {emDisputa.map((c) => {
                  const a = doColega.get(c)!;
                  return (
                    <tr key={c}>
                      <th scope="row">{rotulo(c)}</th>
                      <td>
                        <label>
                          <input type="radio" name={`c-${unico}-${c}`} checked={escolha[c] === 'minha'} onChange={() => setEscolha({ ...escolha, [c]: 'minha' })} />{' '}
                          {valorLegivel(meus[c])}
                        </label>
                      </td>
                      <td>
                        <label>
                          <input type="radio" name={`c-${unico}-${c}`} checked={escolha[c] === 'colega'} onChange={() => setEscolha({ ...escolha, [c]: 'colega' })} />{' '}
                          {valorLegivel(a.valor)}
                        </label>
                        <span className="quem">
                          {a.por}, {quando(a.em)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          {soMeus.length > 0 && (
            <p className="fino">
              Só você mudou: {soMeus.map(rotulo).join(', ')}. Ao combinar, essas mudanças são mantidas.
            </p>
          )}
          {soDoColega.length > 0 && (
            <p className="fino">
              Só o colega mudou:{' '}
              {soDoColega.map((a) => `${rotulo(a.campo)} → ${valorLegivel(a.valor)} (${a.por}, ${quando(a.em)})`).join('; ')}. Essas mudanças ficam.
            </p>
          )}
        </>
      )}
      <div className="acoes">
        {naLixeira ? (
          <button type="button" className="primario" onClick={() => aoResolver(null)}>
            Entendi
          </button>
        ) : (
          <>
            <button type="button" className="secundario" onClick={() => aoResolver(null)}>
              Manter a do colega
            </button>
            <button type="button" className="secundario" onClick={() => aoResolver(meus)}>
              Manter a minha
            </button>
            <button type="button" className="primario" onClick={combinar}>
              Combinar as duas
            </button>
          </>
        )}
      </div>
    </dialog>
  );
}

/**
 * Campo que salva sozinho ao sair dele (ou ao escolher uma opção), como no v84.
 * Usa a mesma conferência de versão: se outra pessoa mudou, abre a tela de conflito.
 */
export function CampoAuto({
  tabela,
  registro,
  campo,
  rotulo,
  ajuda,
  multilinha,
  desativado,
  classe,
  semRotulo,
}: {
  tabela: NomeTabela;
  registro: Registro;
  campo: string;
  rotulo?: string;
  ajuda?: ReactNode;
  multilinha?: boolean;
  desativado?: boolean;
  classe?: string;
  semRotulo?: boolean;
}) {
  const edicao = useEdicao(tabela, registro);
  const conexao = useConexao();
  const def = (TABELAS[tabela].campos as Record<string, Campo>)[campo];
  const salvar = () => {
    if (edicao.alterados.length) void edicao.salvar();
  };
  const ehEscolha = def?.tipo === 'booleano' || Boolean(def?.opcoes) || Boolean(def?.ref);
  return (
    <div
      className={`campo-auto ${classe ?? ''} ${semRotulo ? 'sem-rotulo' : ''}`}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) salvar();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !(e.target instanceof HTMLTextAreaElement)) (e.target as HTMLElement).blur();
      }}
    >
      <CampoEditavel
        tabela={tabela}
        nome={campo}
        valor={edicao.valor(campo)}
        rotulo={semRotulo ? '' : rotulo}
        ajuda={ajuda}
        multilinha={multilinha}
        desativado={desativado || conexao !== 'conectado'}
        aoMudar={(v) => {
          edicao.mudar(campo, v);
          if (ehEscolha) edicao.salvarValores({ [campo]: v === '' ? null : v });
        }}
      />
      {edicao.estado === 'salvo' && <span className="ok-mini" aria-label="Salvo">✓</span>}
      {edicao.erro && <span className="erro">{edicao.erro}</span>}
      {edicao.aviso && <span className="fino">{edicao.aviso}</span>}
      {edicao.conflito && (
        <TelaConflito tabela={tabela} conflito={edicao.conflito} meus={{ [campo]: edicao.valor(campo) }} aoResolver={(v) => void edicao.resolver(v)} />
      )}
    </div>
  );
}
