import { useState, useSyncExternalStore } from 'react';
import type { Registro } from '../../shared/tabelas';
import { sextaFeiraSanta } from '../../regras';
import { dados, useConexao, useTabela } from '../dados';
import { BarraSalvar, CampoEditavel, CampoNumero, mensagemDeErro, TelaConflito, useEdicao, useTravaDeEnvio, useExcluir } from '../componentes/Formulario';
import { Icone } from '../componentes/Icone';
import { data, pct, reais } from '../formato';

const ABAS = [
  { id: 'empresa', nome: 'Empresa e preços' },
  { id: 'taxas', nome: 'Taxas' },
  { id: 'feriados', nome: 'Feriados' },
  { id: 'equipes', nome: 'Equipes' },
] as const;
type Aba = (typeof ABAS)[number]['id'];

const lerAba = (): Aba => {
  const a = new URLSearchParams(location.hash.split('?')[1] ?? '').get('aba');
  return (ABAS.find((x) => x.id === a)?.id ?? 'empresa') as Aba;
};
const assinar = (f: () => void) => {
  window.addEventListener('hashchange', f);
  return () => window.removeEventListener('hashchange', f);
};

export function Configuracoes() {
  const aba = useSyncExternalStore(assinar, lerAba);
  return (
    <section className="pagina">
      <h1>Configurações</h1>
      <div className="abas" role="tablist">
        {ABAS.map((a) => (
          <a key={a.id} role="tab" aria-selected={a.id === aba} href={`#/configuracoes?aba=${a.id}`}>
            {a.nome}
          </a>
        ))}
      </div>
      {aba === 'empresa' && <Empresa />}
      {aba === 'taxas' && <Taxas />}
      {aba === 'feriados' && <Feriados />}
      {aba === 'equipes' && <Equipes />}
    </section>
  );
}

// ------------------------------------------------------------ empresa

function Empresa() {
  const config = useTabela('configuracoes');
  const registro = config.lista.find((c) => c.id === 'empresa');
  const edicao = useEdicao('configuracoes', registro);
  if (!registro) return <p>{config.erro ?? 'Carregando…'}</p>;
  const campo = (nome: string, ajuda?: string) => (
    <CampoEditavel tabela="configuracoes" nome={nome} valor={edicao.valor(nome)} aoMudar={(v) => edicao.mudar(nome, v)} ajuda={ajuda} />
  );
  const fixos = edicao.valor('custos_fixos_mensais') as number | null;
  const horas = edicao.valor('horas_produtivas') as number | null;
  return (
    <div className="cartao">
      <h2>Padrões da empresa</h2>
      <p className="fino">Os percentuais valem para novos orçamentos e rascunhos que usam os padrões.</p>
      <div className="grade-campos">
        {campo('nome_proposta')}
        {campo('imposto_padrao', 'Em branco, cada orçamento pede a alíquota.')}
        {campo('comissao_padrao')}
        {campo('multiplicador_padrao')}
        {campo('margem_padrao')}
        {campo('dias_por_ambiente', 'Planejamento inicial da agenda.')}
      </div>
      <h3>Custos fixos (só informação)</h3>
      <div className="grade-campos">
        {campo('custos_fixos_mensais')}
        {campo('horas_produtivas')}
        <div className="campo">
          <span className="campo-rotulo">Custo fixo por hora</span>
          <output className="valor-calculado">{fixos && horas ? reais(fixos / horas) : '—'}</output>
          <span className="campo-ajuda">Não entra no preço, como no v84.</span>
        </div>
      </div>
      <BarraSalvar edicao={edicao} />
    </div>
  );
}

// ------------------------------------------------------------ taxas

function CelulaTaxa({ registro }: { registro: Registro }) {
  const edicao = useEdicao('taxas', registro);
  const conexao = useConexao();
  const valor = edicao.valor('taxa');
  const diferente = registro.taxa !== registro.referencia;
  const salvarSeMudou = () => {
    if (edicao.alterados.length) void edicao.salvar();
  };
  return (
    <div className={`celula-taxa ${diferente ? 'alterada' : ''} ${edicao.erro ? 'com-erro' : ''}`}>
      <span title={edicao.erro ?? (diferente ? `Referência do v84: ${pct(registro.referencia)}` : undefined)} onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}>
        <CampoNumero
          rotulo={`Taxa ${registro.forma} ${registro.parcelas}x ${registro.carencia || ''}`}
          valor={valor}
          desativado={conexao !== 'conectado'}
          aoMudar={(v) => edicao.mudar('taxa', v)}
          aoSair={salvarSeMudou}
        />
      </span>
      <span className="sufixo">%</span>
      {edicao.estado === 'salvo' && <span className="ok-mini" aria-label="Salvo">✓</span>}
      {edicao.conflito && (
        <TelaConflito tabela="taxas" conflito={edicao.conflito} meus={{ taxa: edicao.valor('taxa') }} aoResolver={(v) => void edicao.resolver(v)} />
      )}
    </div>
  );
}

function Taxas() {
  const taxas = useTabela('taxas');
  const de = (forma: string) => taxas.lista.filter((t) => t.forma === forma).sort((a, b) => (a.parcelas as number) - (b.parcelas as number) || (a.carencia as number) - (b.carencia as number));
  const debito = de('debito')[0];
  const credito = de('credito');
  const santander = de('santander');
  const alteradas = taxas.lista.filter((t) => t.taxa !== t.referencia).length;
  if (!taxas.carregada) return <p>{taxas.erro ?? 'Carregando…'}</p>;
  return (
    <>
      <p className="lead">
        Começam com os valores do v84. Cada taxa é salva ao sair do campo. {alteradas === 0 ? 'Todas iguais à referência do v84.' : alteradas === 1 ? '1 taxa está diferente da referência (em destaque).' : `${alteradas} taxas estão diferentes da referência (em destaque).`}
      </p>
      <div className="grade-duas">
        <div className="cartao">
          <h2>Cartão de débito</h2>
          {debito && <CelulaTaxa registro={debito} />}
          <h2 className="espaco">Cartão de crédito</h2>
          <table className="tabela compacta">
            <thead>
              <tr>
                <th>Parcelas</th>
                <th>Taxa</th>
                <th>Referência v84</th>
              </tr>
            </thead>
            <tbody>
              {credito.map((t) => (
                <tr key={t.id}>
                  <td>{t.parcelas as number}×</td>
                  <td>
                    <CelulaTaxa registro={t} />
                  </td>
                  <td className="fino">{pct(t.referencia)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="cartao">
          <h2>Boleto Santander</h2>
          <p className="fino">Retenção por parcelas e carência. Referência: tabela Santander de 06/2025.</p>
          <table className="tabela compacta">
            <thead>
              <tr>
                <th>Parcelas</th>
                <th>30 dias</th>
                <th>60 dias</th>
                <th>90 dias</th>
              </tr>
            </thead>
            <tbody>
              {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => (
                <tr key={n}>
                  <td>{n}×</td>
                  {[30, 60, 90].map((c) => {
                    const t = santander.find((x) => x.parcelas === n && x.carencia === c);
                    return <td key={c}>{t ? <CelulaTaxa registro={t} /> : '—'}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

// ------------------------------------------------------------ feriados

function EditarFeriado({ registro, aoFechar }: { registro: Registro; aoFechar: () => void }) {
  const edicao = useEdicao('feriados', registro);
  const [erro, setErro] = useState<string | null>(null);
  return (
    <div className="editor-linha">
      <div className="grade-campos">
        {['data', 'nome', 'repete_todo_ano'].map((c) => (
          <CampoEditavel key={c} tabela="feriados" nome={c} valor={edicao.valor(c)} aoMudar={(v) => edicao.mudar(c, v)} />
        ))}
      </div>
      <BarraSalvar edicao={edicao} />
      {erro && <p className="erro">{erro}</p>}
      <div className="acoes">
        <button className="link" onClick={aoFechar}>
          Fechar
        </button>
        <button
          className="perigo"
          onClick={async () => {
            try {
              await dados.excluir('feriados', registro);
              aoFechar();
            } catch (e) {
              setErro(mensagemDeErro(e));
            }
          }}
        >
          Mandar para a lixeira
        </button>
      </div>
    </div>
  );
}

function NovoFeriado() {
  const trava = useTravaDeEnvio();
  const conexao = useConexao();
  const [valores, setValores] = useState({ data: '', nome: '', repete_todo_ano: false });
  const [erro, setErro] = useState<string | null>(null);
  return (
    <form
      className="cartao"
      onSubmit={trava.proteger(async (e) => {
        e.preventDefault();
        setErro(null);
        try {
          await dados.criar('feriados', valores);
          setValores({ data: '', nome: '', repete_todo_ano: false });
        } catch (err) {
          setErro(mensagemDeErro(err));
        }
      })}
    >
      <h2>Incluir feriado municipal ou ponto facultativo</h2>
      <div className="grade-campos">
        <label className="campo">
          <span className="campo-rotulo">Data *</span>
          <input type="date" required value={valores.data} onChange={(e) => setValores({ ...valores, data: e.target.value })} />
        </label>
        <label className="campo">
          <span className="campo-rotulo">Nome *</span>
          <input required value={valores.nome} onChange={(e) => setValores({ ...valores, nome: e.target.value })} placeholder="Ex.: Aniversário da cidade" />
        </label>
        <label className="campo campo-marcar">
          <input type="checkbox" checked={valores.repete_todo_ano} onChange={(e) => setValores({ ...valores, repete_todo_ano: e.target.checked })} />
          <span>Repete todo ano no mesmo dia</span>
        </label>
      </div>
      {erro && <p className="erro">{erro}</p>}
      <div className="acoes">
        <button className="primario" disabled={trava.enviando || conexao !== 'conectado'}>
          Incluir
        </button>
      </div>
      <p className="fino">Feriados que mudam de data (Carnaval, Corpus Christi) entram um por ano, sem "repete todo ano".</p>
    </form>
  );
}

function Feriados() {
  const feriados = useTabela('feriados');
  const [aberto, setAberto] = useState<string | null>(null);
  const ano = new Date().getFullYear();
  const chave = (f: Registro) => (f.repete_todo_ano ? '0000-' + (f.data as string).slice(5) : (f.data as string));
  const lista = [...feriados.lista].sort((a, b) => chave(a).localeCompare(chave(b)));
  return (
    <>
      <p className="lead">Dias que não contam no prazo de entrega, além de sábados e domingos.</p>
      <div className="cartao sem-margem">
        <table className="tabela">
          <thead>
            <tr>
              <th>Data</th>
              <th>Feriado</th>
              <th className="so-largo">Quando vale</th>
              <th />
            </tr>
          </thead>
          <tbody>
            <tr className="calculado">
              <td>
                {data(sextaFeiraSanta(ano))} · {data(sextaFeiraSanta(ano + 1))}
              </td>
              <td>Sexta-feira Santa</td>
              <td className="so-largo">Calculada pela Páscoa</td>
              <td>
                <Icone nome="cadeado" tamanho={16} />
              </td>
            </tr>
            {lista.map((f) =>
              aberto === f.id ? (
                <tr key={f.id}>
                  <td colSpan={4}>
                    <EditarFeriado registro={f} aoFechar={() => setAberto(null)} />
                  </td>
                </tr>
              ) : (
                <tr key={f.id} onClick={() => !f.sistema && setAberto(f.id)} className={f.sistema ? '' : 'clicavel'}>
                  <td>{f.repete_todo_ano ? data(f.data).slice(0, 5) : data(f.data)}</td>
                  <td>{f.nome as string}</td>
                  <td className="so-largo">{f.repete_todo_ano ? 'Todo ano' : 'Só nesta data'}</td>
                  <td>{f.sistema ? <span title="Feriado nacional fixo: travado"><Icone nome="cadeado" tamanho={16} /></span> : <button className="link">Editar</button>}</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
      <NovoFeriado />
    </>
  );
}

// ------------------------------------------------------------ equipes

function Integrante({ registro }: { registro: Registro }) {
  const remover = useExcluir();
  const edicao = useEdicao('integrantes', registro);
  return (
    <li className="integrante">
      <input aria-label="Nome do integrante" value={(edicao.valor('nome') as string) ?? ''} onChange={(e) => edicao.mudar('nome', e.target.value)} onBlur={() => edicao.alterados.length && void edicao.salvar()} />
      <label className="campo-marcar">
        <input
          type="checkbox"
          checked={Boolean(edicao.valor('ativo'))}
          onChange={(e) => {
            edicao.mudar('ativo', e.target.checked);
          }}
          onBlur={() => edicao.alterados.length && void edicao.salvar()}
        />
        <span>ativo</span>
      </label>
      {edicao.alterados.length > 0 && (
        <button className="link" onClick={() => void edicao.salvar()}>
          Salvar
        </button>
      )}
      {edicao.estado === 'salvo' && <span className="ok-mini">✓</span>}
      <button className="link perigo-texto" onClick={() => remover.excluir('integrantes', registro, `Remover ${String(registro.nome)} da equipe?`)}>
        Remover
      </button>
      {edicao.erro && <span className="erro">{edicao.erro}</span>}
        {remover.erro && <span className="erro">{remover.erro}</span>}
      {edicao.conflito && (
        <TelaConflito tabela="integrantes" conflito={edicao.conflito} meus={Object.fromEntries(edicao.alterados.map((c) => [c, edicao.valor(c)]))} aoResolver={(v) => void edicao.resolver(v)} />
      )}
    </li>
  );
}

function CartaoEquipe({ equipe, integrantes }: { equipe: Registro; integrantes: Registro[] }) {
  const trava = useTravaDeEnvio();
  const edicao = useEdicao('equipes', equipe);
  const conexao = useConexao();
  const [novo, setNovo] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  return (
    <div className={`cartao ${equipe.ativa ? '' : 'apagado'}`}>
      <h2>{equipe.nome as string}</h2>
      <div className="grade-campos">
        {['nome', 'custo_diario', 'custo_mensal', 'ativa', 'terceirizada'].map((c) => (
          <CampoEditavel key={c} tabela="equipes" nome={c} valor={edicao.valor(c)} aoMudar={(v) => edicao.mudar(c, v)} />
        ))}
      </div>
      <BarraSalvar edicao={edicao} />
      <h3>Integrantes</h3>
      <ul className="integrantes">
        {integrantes.map((i) => (
          <Integrante key={i.id} registro={i} />
        ))}
        {!integrantes.length && <li className="fino">Nenhum integrante cadastrado.</li>}
      </ul>
      <form
        className="linha-adicionar"
        onSubmit={trava.proteger(async (e) => {
          e.preventDefault();
          if (!novo.trim()) return;
          setErro(null);
          try {
            await dados.criar('integrantes', { equipe_id: equipe.id, nome: novo.trim(), ativo: true });
            setNovo('');
          } catch (err) {
            setErro(mensagemDeErro(err));
          }
        })}
      >
        <input aria-label={`Novo integrante de ${equipe.nome}`} placeholder="Nome do integrante" value={novo} onChange={(e) => setNovo(e.target.value)} />
        <button className="secundario" disabled={trava.enviando || conexao !== 'conectado'}>
          <Icone nome="mais" tamanho={16} /> Incluir
        </button>
      </form>
      {erro && <p className="erro">{erro}</p>}
    </div>
  );
}

function Equipes() {
  const trava = useTravaDeEnvio();
  const equipes = useTabela('equipes');
  const integrantes = useTabela('integrantes');
  const conexao = useConexao();
  const [nova, setNova] = useState('');
  const [erro, setErro] = useState<string | null>(null);
  return (
    <>
      <p className="lead">O custo diário entra na mão de obra do projeto (dias trabalhados × custo diário).</p>
      <div className="grade-cartoes">
        {equipes.lista.map((e) => (
          <CartaoEquipe key={e.id} equipe={e} integrantes={integrantes.lista.filter((i) => i.equipe_id === e.id)} />
        ))}
      </div>
      <form
        className="cartao linha-adicionar"
        onSubmit={trava.proteger(async (ev) => {
          ev.preventDefault();
          setErro(null);
          try {
            await dados.criar('equipes', { nome: nova.trim(), ativa: true });
            setNova('');
          } catch (err) {
            setErro(mensagemDeErro(err));
          }
        })}
      >
        <input aria-label="Nome da nova equipe" placeholder="Nova equipe" value={nova} onChange={(e) => setNova(e.target.value)} required />
        <button className="secundario" disabled={trava.enviando || conexao !== 'conectado'}>
          <Icone nome="mais" tamanho={16} /> Criar equipe
        </button>
        {erro && <p className="erro">{erro}</p>}
      </form>
    </>
  );
}
