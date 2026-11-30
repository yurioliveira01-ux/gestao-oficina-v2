// Importar do v84 (administradores): lê o backup completo no próprio navegador, mostra a conferência
// (contagens, orçamentos recalculados, aprovados, estoque e caixa) e só então grava, em partes.
// Repetir a importação não duplica: os códigos novos vêm dos códigos do v84.

import { useMemo, useState } from 'react';
import { TABELAS } from '../../shared/tabelas';
import { api } from '../api';
import { dados, useConexao, useTabela } from '../dados';
import { mensagemDeErro } from '../componentes/Formulario';
import { reais } from '../formato';
import { hojeEmSaoPaulo, tabelaSantander } from '../../regras';
import { saldos } from '../../regras/estoque';
import { codigosDoBackup, converterBackup, ORDEM_IMPORTACAO, type ResultadoImportacao, type TabelaImportada } from '../../regras/importacao';
import { useOrcamentos } from './orcamentos/dados';
import { vendaAprovada } from './financeiro/dados';

type Resposta = { inseridas: number; ja_existiam: number; atualizadas: number; mantidas: number };
type Totais = Partial<Record<TabelaImportada, Resposta>>;

const ROTULO_CONFIG: Record<string, string> = {
  nome_proposta: 'Nome na proposta',
  imposto_padrao: 'Imposto padrão (%)',
  comissao_padrao: 'Comissão padrão (%)',
  multiplicador_padrao: 'Multiplicador padrão',
  margem_padrao: 'Margem padrão (%)',
  custos_fixos_mensais: 'Custos fixos mensais (R$)',
  horas_produtivas: 'Horas produtivas por mês',
};

const Ok = ({ ok, children }: { ok: boolean; children: React.ReactNode }) => <span className={ok ? 'conferencia-ok' : 'conferencia-falha'}>{ok ? '✓ ' : '✗ '}{children}</span>;

/** Partes de até 300 linhas e ~400 KB (o servidor recebe uma parte por vez). */
function partes<T>(linhas: T[]): T[][] {
  const saida: T[][] = [];
  let atual: T[] = [];
  let tamanho = 0;
  for (const l of linhas) {
    const t = JSON.stringify(l).length;
    if (atual.length && (atual.length >= 300 || tamanho + t > 400_000)) {
      saida.push(atual);
      atual = [];
      tamanho = 0;
    }
    atual.push(l);
    tamanho += t;
  }
  if (atual.length) saida.push(atual);
  return saida;
}

function Conferencia({ r }: { r: ResultadoImportacao }) {
  const c = r.conferencia;
  const iguais = c.orcamentos.filter((o) => o.igual).length;
  const diferentes = c.orcamentos.filter((o) => !o.igual);
  return (
    <div className="cartao">
      <h2>Conferência antes de gravar</h2>
      <ul className="lista-avisos">
        <li>
          <Ok ok={!diferentes.length}>
            {iguais} de {c.orcamentos.length} orçamentos calculam exatamente igual ao v84 (venda, mínimo e valor aprovado).
          </Ok>
        </li>
        <li>
          <Ok ok={c.aprovados.valorNovo === c.aprovados.valorV84}>
            {c.aprovados.quantidade} orçamentos aprovados: {reais(c.aprovados.valorV84)} no v84 · {reais(c.aprovados.valorNovo)} no sistema novo.
          </Ok>
        </li>
        <li>
          <Ok ok={Math.abs(c.estoque.somaNova - c.estoque.somaV84) < 1e-6}>
            Estoque: {c.estoque.materiais} materiais, {c.estoque.entradas} entradas e {c.estoque.saidas} saídas; {c.estoque.comSaldo} materiais com saldo. Soma dos saldos igual à do v84.
          </Ok>
        </li>
        <li>
          <Ok ok={c.caixa.receitasNovas === c.caixa.receitasV84 && c.caixa.despesasNovas === c.caixa.despesasV84}>
            Fluxo de caixa: receitas liquidadas {reais(c.caixa.receitasV84)} · despesas liquidadas {reais(c.caixa.despesasV84)} (iguais no sistema novo).
          </Ok>
        </li>
      </ul>
      {diferentes.length > 0 && (
        <table className="tabela compacta">
          <thead>
            <tr>
              <th>Orçamento</th>
              <th>Venda no v84</th>
              <th>Venda no sistema novo</th>
            </tr>
          </thead>
          <tbody>
            {diferentes.map((o) => (
              <tr key={o.id}>
                <td>{o.titulo}</td>
                <td>{o.erroV84 ?? reais(o.vendaV84)}</td>
                <td>{o.erroNovo ?? reais(o.vendaNova)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {r.avisos.length > 0 && (
        <>
          <h3>Avisos</h3>
          <ul className="lista-avisos">
            {r.avisos.map((a) => (
              <li key={a}>{a}</li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

/** Depois de gravar: lê de volta do servidor e compara com o que foi enviado. */
function ConferenciaDepois({ r }: { r: ResultadoImportacao }) {
  const { lista: orcamentos, carregado } = useOrcamentos();
  const movimentacoes = useTabela('movimentacoes');
  const tabelas = ORDEM_IMPORTACAO.filter((t) => t !== 'v84_originais');
  const listas = tabelas.map((t) => [t, useTabelaContagem(t, r)] as const);
  if (!carregado || !movimentacoes.carregada || listas.some(([, n]) => n === null)) return <p className="fino">Conferindo o que foi gravado…</p>;
  const porId = new Map(orcamentos.map((o) => [o.orcamento.id, o]));
  const ativos = r.conferencia.orcamentos.filter((c) => !r.tabelas.orcamentos.find((o) => o.id === c.id)?.excluido_em);
  const divergentes = ativos.filter((c) => {
    const o = porId.get(c.id);
    if (!o) return true;
    const venda = o.calc.resultado.error ? undefined : o.calc.resultado.sale;
    return venda !== c.vendaV84 || vendaAprovada(o) !== c.aprovadoV84;
  });
  const materiaisV84 = new Set(r.tabelas.materiais.map((m) => m.id));
  const s = saldos(movimentacoes.lista.filter((m) => materiaisV84.has(String(m.material_id))));
  const soma = Math.round([...s.values()].reduce((t, v) => t + v, 0) * 1e6) / 1e6;
  return (
    <div className="cartao">
      <h2>Conferência depois de gravar</h2>
      <ul className="lista-avisos">
        {listas.map(([t, n]) => {
          const esperado = r.tabelas[t].filter((l) => !l.excluido_em).length;
          return (
            <li key={t}>
              <Ok ok={n === esperado}>
                {TABELAS[t].rotulo}: {n} de {esperado} no sistema (fora os que estavam na lixeira do v84).
              </Ok>
            </li>
          );
        })}
        <li>
          <Ok ok={!divergentes.length}>
            {ativos.length - divergentes.length} de {ativos.length} orçamentos recalculados no sistema com o mesmo valor do v84.
          </Ok>
        </li>
        <li>
          <Ok ok={Math.abs(soma - r.conferencia.estoque.somaV84) < 1e-6}>Soma dos saldos do estoque igual à do v84.</Ok>
        </li>
      </ul>
    </div>
  );
}

/**
 * Quantos registros deste arquivo a lista da tabela tem, ou null enquanto carrega.
 * Custo mensal: conta por equipe e mês (um mês já lançado no sistema novo foi mantido).
 */
function useTabelaContagem(t: TabelaImportada, r: ResultadoImportacao) {
  const tabela = useTabela(t);
  if (!tabela.carregada) return null;
  if (t === 'custos_mensais_equipe') {
    const presentes = new Set(tabela.lista.map((x) => `${x.equipe_id}|${x.mes}`));
    return r.tabelas[t].filter((x) => presentes.has(`${x.equipe_id}|${x.mes}`)).length;
  }
  const doArquivo = new Set(r.tabelas[t].map((x) => x.id));
  return tabela.lista.filter((x) => doArquivo.has(x.id)).length;
}

export function Importar() {
  const conexao = useConexao();
  const equipes = useTabela('equipes');
  const taxas = useTabela('taxas');
  const configuracoes = useTabela('configuracoes');
  const [nome, setNome] = useState('');
  const [resultado, setResultado] = useState<ResultadoImportacao | null>(null);
  const [erro, setErro] = useState<string | null>(null);
  const [aplicarPadroes, setAplicarPadroes] = useState(true);
  const [andamento, setAndamento] = useState<string | null>(null);
  const [totais, setTotais] = useState<Totais | null>(null);
  const [concluida, setConcluida] = useState(false);
  const [limpeza, setLimpeza] = useState<{ total: number; removidos: Record<string, number>; orcamentos_para_conferir: string[] } | null>(null);
  const empresa = configuracoes.lista.find((c) => c.id === 'empresa');
  const diferencasConfig = useMemo(
    () => (resultado && empresa ? Object.entries(resultado.configuracoes).filter(([k, v]) => empresa[k] !== v) : []),
    [resultado, empresa],
  );
  const pronto = equipes.carregada && taxas.carregada && configuracoes.carregada;

  async function ler(arquivo: File) {
    setErro(null);
    setResultado(null);
    setTotais(null);
    setConcluida(false);
    setNome(arquivo.name);
    try {
      const backup = JSON.parse(await arquivo.text());
      setResultado(
        converterBackup(backup, {
          equipes: equipes.lista.map((e) => ({ id: e.id, nome: String(e.nome) })),
          tabela: tabelaSantander(taxas.lista as never, 'referencia'),
          hoje: hojeEmSaoPaulo(),
        }),
      );
    } catch (e) {
      setErro(e instanceof SyntaxError ? 'O arquivo não é um JSON válido (confira se o download terminou).' : mensagemDeErro(e));
    }
  }

  async function gravar() {
    if (!resultado) return;
    setErro(null);
    setConcluida(false);
    const t: Totais = {};
    setTotais(t);
    try {
      for (const tabela of ORDEM_IMPORTACAO) {
        const linhas = resultado.tabelas[tabela];
        t[tabela] = { inseridas: 0, ja_existiam: 0, atualizadas: 0, mantidas: 0 };
        const grupos = partes(linhas);
        for (const [i, grupo] of grupos.entries()) {
          setAndamento(`${TABELAS[tabela].rotulo}: parte ${i + 1} de ${grupos.length}…`);
          const r = await api<Resposta>('POST', `/api/importacao/${tabela}`, { linhas: grupo }, { tempoLimite: 120_000 });
          const a: Resposta = t[tabela]!;
          t[tabela] = { inseridas: a.inseridas + r.inseridas, ja_existiam: a.ja_existiam + r.ja_existiam, atualizadas: a.atualizadas + r.atualizadas, mantidas: a.mantidas + r.mantidas };
          setTotais({ ...t });
        }
      }
      // O que foi apagado no v84 desde a última importação (itens, partes do pagamento, ambientes) vai para a lixeira.
      setAndamento('Conferindo o que foi apagado no v84…');
      setLimpeza(await api('POST', '/api/importacao/limpar', codigosDoBackup(resultado), { tempoLimite: 120_000 }));
      if (aplicarPadroes && empresa && diferencasConfig.length) {
        setAndamento('Padrões da empresa…');
        await dados.alterar('configuracoes', empresa, Object.fromEntries(diferencasConfig));
      }
      setAndamento('Recarregando as listas para conferir…');
      await Promise.all(ORDEM_IMPORTACAO.filter((x) => x !== 'v84_originais').map((x) => dados.carregar(x, true)));
      setConcluida(true);
    } catch (e) {
      setErro(`${mensagemDeErro(e)} A importação parou no meio: pode clicar em Importar de novo, o que já foi gravado não é duplicado.`);
    }
    setAndamento(null);
  }

  return (
    <section className="pagina">
      <h1>Importar do v84</h1>
      <p className="lead">Traz o backup completo do v84 para o sistema novo: clientes, orçamentos, briefings, produção, estoque, financeiro, pós-venda e padrões.</p>
      <div className="cartao">
        <h2>1. Escolha o backup</h2>
        <p className="fino">
          No v84, use “Baixar backup completo” e escolha aqui o arquivo (backup-oficina.json). O arquivo é lido neste navegador; nada é gravado antes da conferência.
        </p>
        <input type="file" accept="application/json,.json,.crdownload" aria-label="Arquivo do backup do v84" disabled={!pronto} onChange={(e) => e.target.files?.[0] && void ler(e.target.files[0])} />
        {!pronto && <p className="fino">Carregando equipes e taxas…</p>}
        {erro && <p className="erro">{erro}</p>}
      </div>
      {resultado && (
        <>
          <div className="cartao">
            <h2>2. O que vai entrar</h2>
            <p className="fino">{nome}</p>
            <div className="rolagem">
              <table className="tabela compacta">
                <thead>
                  <tr>
                    <th>Tabela</th>
                    <th>Registros</th>
                    <th>Na lixeira (excluídos no v84)</th>
                    {totais && <th>Novos</th>}
                    {totais && <th>Atualizados</th>}
                    {totais && <th>Iguais</th>}
                    {totais && <th>Editados aqui (mantidos)</th>}
                  </tr>
                </thead>
                <tbody>
                  {ORDEM_IMPORTACAO.map((t) => (
                    <tr key={t}>
                      <td>{TABELAS[t].rotulo}</td>
                      <td className="valor">{resultado.tabelas[t].length}</td>
                      <td className="valor">{resultado.tabelas[t].filter((l) => l.excluido_em).length || '—'}</td>
                      {totais && <td className="valor">{totais[t]?.inseridas ?? '—'}</td>}
                      {totais && <td className="valor">{totais[t]?.atualizadas ?? '—'}</td>}
                      {totais && <td className="valor">{totais[t]?.ja_existiam ?? '—'}</td>}
                      {totais && <td className="valor">{totais[t]?.mantidas ?? '—'}</td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <Conferencia r={resultado} />
          <div className="cartao">
            <h2>3. Gravar</h2>
            {diferencasConfig.length > 0 && (
              <>
                <label className="campo campo-marcar">
                  <input type="checkbox" checked={aplicarPadroes} onChange={(e) => setAplicarPadroes(e.target.checked)} />
                  <span>Usar também os padrões da empresa do v84 nas Configurações</span>
                </label>
                <table className="tabela compacta">
                  <thead>
                    <tr>
                      <th>Padrão</th>
                      <th>Hoje no sistema novo</th>
                      <th>No v84</th>
                    </tr>
                  </thead>
                  <tbody>
                    {diferencasConfig.map(([k, v]) => (
                      <tr key={k}>
                        <td>{ROTULO_CONFIG[k] ?? k}</td>
                        <td>{String(empresa?.[k] ?? '—')}</td>
                        <td>{String(v)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            <p className="fino">
              A gravação é feita em partes. Pode importar de novo quantas vezes precisar (por exemplo, com um backup mais novo no dia da virada): nada é duplicado; o que mudou no v84 é atualizado, menos o que alguém já editou no sistema novo, que é mantido.
            </p>
            <div className="acoes" style={{ justifyContent: 'flex-start' }}>
              <button className="primario" disabled={Boolean(andamento) || conexao !== 'conectado'} onClick={() => void gravar()}>
                {andamento ? 'Importando…' : totais ? 'Importar de novo' : 'Importar agora'}
              </button>
              {andamento && <span className="fino">{andamento}</span>}
            </div>
          </div>
          {concluida && limpeza && (limpeza.total > 0 || limpeza.orcamentos_para_conferir.length > 0) && (
            <div className="cartao">
              <h2>Apagado no v84 desde a última importação</h2>
              {limpeza.total > 0 && (
                <p>
                  {limpeza.removidos.orcamento_itens ?? 0} item(ns), {limpeza.removidos.orcamento_pagamentos ?? 0} parte(s) do pagamento e {limpeza.removidos.orcamento_ambientes ?? 0}{' '}
                  ambiente(s) que não existem mais no v84 foram para a Lixeira (dá para restaurar).
                </p>
              )}
              {limpeza.orcamentos_para_conferir.length > 0 && (
                <>
                  <p className="fino">Estes orçamentos têm partes editadas no sistema novo, que foram mantidas. Confira se não ficou nada repetido:</p>
                  <ul>
                    {limpeza.orcamentos_para_conferir.map((id) => (
                      <li key={id}>
                        <a href={`#/orcamentos?id=${id}&aba=ambientes`}>{String(resultado.tabelas.orcamentos.find((o) => o.id === id)?.nome_projeto ?? id)}</a>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}
          {concluida && <ConferenciaDepois r={resultado} />}
          {concluida && (
            <div className="cartao">
              <h2>Próximos passos</h2>
              <ul className="lista-avisos">
                <li>Os anexos (PDF, Promob, SketchUp) ficavam no armazenamento do v84: envie de novo nos briefings e detalhamentos de cada projeto.</li>
                <li>Deixe o v84 só para consulta por alguns dias; a equipe passa a lançar apenas aqui.</li>
                <li>O registro original de cada orçamento fica disponível no resumo do orçamento (“Ver o registro original do v84”).</li>
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}
