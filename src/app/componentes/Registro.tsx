// Peças genéricas para criar e editar registros de qualquer tabela.

import { useState, type ReactNode } from 'react';
import { TABELAS, type Campo, type NomeTabela, type Registro } from '../../shared/tabelas';
import { dados, useConexao } from '../dados';
import { usePode } from '../sessao';
import { BarraSalvar, CampoEditavel, mensagemDeErro, useEdicao } from './Formulario';

const camposDe = (tabela: NomeTabela) => TABELAS[tabela].campos as Record<string, Campo>;

/** Formulário de criação: só os campos listados, com valores iniciais opcionais. */
export function FormularioNovo({
  tabela,
  campos,
  iniciais = {},
  titulo,
  rotuloBotao = 'Cadastrar',
  multilinha = [],
  aoCriar,
  extra,
}: {
  tabela: NomeTabela;
  campos: string[];
  iniciais?: Record<string, unknown>;
  titulo?: string;
  rotuloBotao?: string;
  multilinha?: string[];
  aoCriar?: (r: Registro) => void;
  extra?: (valores: Record<string, unknown>, mudar: (c: string, v: unknown) => void) => ReactNode;
}) {
  const conexao = useConexao();
  const [valores, setValores] = useState<Record<string, unknown>>(iniciais);
  const [erro, setErro] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const mudar = (c: string, v: unknown) => setValores((x) => ({ ...x, [c]: v }));
  const def = camposDe(tabela);
  return (
    <form
      className="cartao"
      onSubmit={async (e) => {
        e.preventDefault();
        setEnviando(true);
        setErro(null);
        try {
          const dadosLimpos = Object.fromEntries(Object.entries(valores).filter(([c, v]) => c in def && v !== '' && v !== undefined));
          const r = await dados.criar(tabela, dadosLimpos);
          setValores(iniciais);
          aoCriar?.(r);
        } catch (err) {
          setErro(mensagemDeErro(err));
        }
        setEnviando(false);
      }}
    >
      {titulo && <h2>{titulo}</h2>}
      <div className="grade-campos">
        {campos.map((c) => (
          <CampoEditavel key={c} tabela={tabela} nome={c} valor={valores[c]} aoMudar={(v) => mudar(c, v)} multilinha={multilinha.includes(c)} />
        ))}
      </div>
      {extra?.(valores, mudar)}
      {erro && <p className="erro" role="alert">{erro}</p>}
      <div className="acoes">
        <button className="primario" disabled={enviando || conexao !== 'conectado'}>
          {enviando ? 'Salvando…' : rotuloBotao}
        </button>
      </div>
    </form>
  );
}

/** Editor de um registro existente: campos, Salvar com conflito, e mandar para a lixeira. */
export function EditorRegistro({
  tabela,
  registro,
  campos,
  titulo,
  multilinha = [],
  aoFechar,
  aoExcluir,
  rodape,
  semCartao,
  extra,
}: {
  extra?: (valor: (c: string) => unknown, mudar: (c: string, v: unknown) => void) => ReactNode;
  tabela: NomeTabela;
  registro: Registro;
  campos: string[];
  titulo?: ReactNode;
  multilinha?: string[];
  aoFechar?: () => void;
  aoExcluir?: () => void;
  rodape?: ReactNode;
  semCartao?: boolean;
}) {
  const edicao = useEdicao(tabela, registro);
  const pode = usePode(tabela);
  const [erro, setErro] = useState<string | null>(null);
  const conteudo = (
    <>
      {(titulo || aoFechar) && (
        <div className="editor-topo">
          {titulo && <h2>{titulo}</h2>}
          {aoFechar && (
            <button type="button" className="link" onClick={aoFechar}>
              Fechar
            </button>
          )}
        </div>
      )}
      <div className="grade-campos">
        {campos.map((c) => (
          <CampoEditavel key={c} tabela={tabela} nome={c} valor={edicao.valor(c)} aoMudar={(v) => edicao.mudar(c, v)} desativado={!pode.gravar} multilinha={multilinha.includes(c)} />
        ))}
      </div>
      {extra?.(edicao.valor, edicao.mudar)}
      {pode.gravar && <BarraSalvar edicao={edicao} />}
      {erro && <p className="erro">{erro}</p>}
      {rodape}
      {pode.gravar && (TABELAS[tabela] as { excluivel?: boolean }).excluivel !== false && (
        <div className="acoes" style={{ justifyContent: 'flex-start' }}>
          <button
            type="button"
            className="perigo"
            onClick={async () => {
              if (!confirm('Mandar para a lixeira? Dá para restaurar depois em Lixeira.')) return;
              try {
                await dados.excluir(tabela, registro);
                aoExcluir?.();
              } catch (e) {
                setErro(mensagemDeErro(e));
              }
            }}
          >
            Mandar para a lixeira
          </button>
        </div>
      )}
    </>
  );
  return semCartao ? conteudo : <div className="cartao editor">{conteudo}</div>;
}

/** Busca simples sem acento e sem diferença de maiúsculas. */
export const normalizarBusca = (v: unknown) =>
  String(v ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

export function combina(registro: Registro, termo: string, campos: string[]) {
  if (!termo.trim()) return true;
  const t = normalizarBusca(termo);
  return campos.some((c) => normalizarBusca(registro[c]).includes(t));
}
