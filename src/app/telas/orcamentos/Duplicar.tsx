// Duplicar orçamento e duplicar ambiente: para montar outra opção para o mesmo cliente
// (outro MDF, outra ferragem, outro acabamento…) sem lançar tudo de novo.
// A cópia é feita no servidor, numa única gravação: ou sai inteira, ou nada é gravado.
import { useState } from 'react';
import type { Registro } from '../../../shared/tabelas';
import type { AvisoMudanca } from '../../../shared/api';
import { api } from '../../api';
import { dados, useConexao, useTabela } from '../../dados';
import { maisRecentes } from '../../ordem';
import { SelecaoRef, mensagemDeErro } from '../../componentes/Formulario';
import { normalizeName } from '../../../regras/nucleo/precificacao';
import { reais } from '../../formato';
import { tituloOrcamento, type Orcamento } from './dados';
import { abrirOrcamento } from './Carteira';

const quantos = (n: number, um: string, varios: string) => (n === 0 ? `nenhum ${um}` : n === 1 ? `1 ${um}` : `os ${n} ${varios}`);

interface RespostaDuplicar {
  mudancas: AvisoMudanca[];
}

export function DuplicarOrcamento({ o, aoFechar }: { o: Orcamento; aoFechar: () => void }) {
  const conexao = useConexao();
  const r = o.orcamento;
  const [nome, setNome] = useState(`${String(r.nome_projeto ?? 'Orçamento')} (cópia)`);
  const [cliente, setCliente] = useState<string | null>((r.cliente_id as string) ?? null);
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const itens = o.itens.length;
  return (
    <form
      className="cartao"
      aria-label="Duplicar orçamento"
      onSubmit={async (e) => {
        e.preventDefault();
        setErro(null);
        setGravando(true);
        try {
          const resposta = await api<RespostaDuplicar & { orcamento_id: string }>('POST', `/api/orcamentos/${r.id}/duplicar`, {
            nome_projeto: nome.trim(),
            cliente_id: cliente,
          });
          dados.aplicarMudancas(resposta.mudancas);
          aoFechar();
          abrirOrcamento(resposta.orcamento_id, 'resumo');
        } catch (err) {
          setErro(mensagemDeErro(err));
        } finally {
          setGravando(false);
        }
      }}
    >
      <h2>Duplicar orçamento</h2>
      <p className="fino">
        Cria um orçamento novo, com número próprio, copiando {quantos(o.ambientes.length, 'ambiente', 'ambientes')}, {quantos(itens, 'item', 'itens')} (materiais,
        mão de obra e despesas), a precificação e o pagamento. A cópia começa como <strong>Rascunho</strong>, sem aprovação, e este orçamento continua igual.
      </p>
      <div className="grade-campos">
        <label className="campo">
          <span className="campo-rotulo">Nome do novo orçamento *</span>
          <input required maxLength={200} value={nome} onChange={(e) => setNome(e.target.value)} autoFocus />
        </label>
        <label className="campo">
          <span className="campo-rotulo">Cliente</span>
          <SelecaoRef tabela="clientes" valor={cliente} aoMudar={setCliente} />
        </label>
      </div>
      {erro && <p className="erro">{erro}</p>}
      <div className="acoes">
        <button type="button" className="secundario" onClick={aoFechar}>
          Cancelar
        </button>
        <button className="primario" disabled={gravando || conexao !== 'conectado' || !nome.trim()}>
          {gravando ? 'Duplicando…' : 'Duplicar e abrir a cópia'}
        </button>
      </div>
    </form>
  );
}

/** "Cozinha (cópia)", "Cozinha (cópia 2)"… (o mesmo critério do servidor). */
function nomeSugerido(base: string, usados: Set<string>, mesmoOrcamento: boolean) {
  if (!mesmoOrcamento && !usados.has(normalizeName(base))) return base;
  for (let n = 1; ; n++) {
    const nome = `${base} (cópia${n > 1 ? ` ${n}` : ''})`;
    if (!usados.has(normalizeName(nome))) return nome;
  }
}

export function DuplicarAmbiente({
  o,
  ambiente,
  aoFechar,
  aoDuplicar,
}: {
  o: Orcamento;
  ambiente: Registro;
  aoFechar: () => void;
  /** Cópia no mesmo orçamento: a tela já abre o ambiente novo. */
  aoDuplicar: (id: string) => void;
}) {
  const conexao = useConexao();
  const orcamentos = useTabela('orcamentos').lista;
  const ambientes = useTabela('orcamento_ambientes').lista;
  const clientes = useTabela('clientes').lista;
  const [destino, setDestino] = useState(o.orcamento.id);
  const [nome, setNome] = useState<string | null>(null);
  const [gravando, setGravando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [feito, setFeito] = useState<{ orcamento: string; nome: string } | null>(null);
  const mesmo = destino === o.orcamento.id;
  const usados = new Set(ambientes.filter((a) => a.orcamento_id === destino).map((a) => normalizeName(a.nome)));
  const base = String(ambiente.nome ?? 'Ambiente');
  const nomeMostrado = nome ?? nomeSugerido(base, usados, mesmo);
  const repetido = usados.has(normalizeName(nomeMostrado));
  const itens = o.itens.filter((i) => i.ambiente_id === ambiente.id).length;
  const cliente = o.orcamento.cliente_id;
  const nomeCliente = (id: unknown) => clientes.find((c) => c.id === id)?.nome as string | undefined;
  const outros = orcamentos.filter((x) => x.id !== o.orcamento.id).sort(maisRecentes);
  const doCliente = cliente ? outros.filter((x) => x.cliente_id === cliente) : [];
  const resto = outros.filter((x) => !cliente || x.cliente_id !== cliente);
  const opcao = (x: Registro) => (
    <option key={x.id} value={x.id}>
      {tituloOrcamento(x)}
      {x.cliente_id && x.cliente_id !== cliente && nomeCliente(x.cliente_id) ? ` — ${nomeCliente(x.cliente_id)}` : ''}
    </option>
  );
  if (feito) {
    const alvo = orcamentos.find((x) => x.id === feito.orcamento);
    return (
      <div className="cartao" role="status">
        <p className="sucesso">
          Ambiente copiado como "{feito.nome}" para {alvo ? tituloOrcamento(alvo) : 'o outro orçamento'}.
        </p>
        <div className="acoes" style={{ justifyContent: 'flex-start' }}>
          <button className="secundario" onClick={() => abrirOrcamento(feito.orcamento, 'ambientes')}>
            Abrir aquele orçamento
          </button>
          <button className="secundario" onClick={aoFechar}>
            Fechar
          </button>
        </div>
      </div>
    );
  }
  return (
    <form
      className="cartao"
      aria-label="Duplicar ambiente"
      onSubmit={async (e) => {
        e.preventDefault();
        setErro(null);
        setGravando(true);
        try {
          const r = await api<RespostaDuplicar & { ambiente_id: string; orcamento_id: string; nome: string }>('POST', `/api/orcamento_ambientes/${ambiente.id}/duplicar`, {
            nome: nomeMostrado.trim(),
            orcamento_id: destino,
          });
          dados.aplicarMudancas(r.mudancas);
          if (mesmo) {
            aoDuplicar(r.ambiente_id);
            aoFechar();
          } else setFeito({ orcamento: r.orcamento_id, nome: r.nome });
        } catch (err) {
          setErro(mensagemDeErro(err));
        } finally {
          setGravando(false);
        }
      }}
    >
      <h3>Duplicar o ambiente "{base}"</h3>
      <p className="fino">
        Copia o ambiente com {quantos(itens, 'item', 'itens')} (materiais e mão de obra) e as observações. Depois é só trocar o que muda na outra opção.
        {ambiente.preco_ajustado != null && ` O preço fixado (${reais(ambiente.preco_ajustado)}) também é copiado: apague-o na cópia para calcular pela margem.`}
      </p>
      <div className="grade-campos">
        <label className="campo">
          <span className="campo-rotulo">Nome da cópia do ambiente *</span>
          <input required maxLength={80} value={nomeMostrado} onChange={(e) => setNome(e.target.value)} aria-invalid={repetido} autoFocus />
          {repetido && <span className="erro">Já existe um ambiente com este nome no orçamento escolhido.</span>}
        </label>
        <label className="campo">
          <span className="campo-rotulo">Copiar para</span>
          <select value={destino} onChange={(e) => setDestino(e.target.value)}>
            <option value={o.orcamento.id}>Este orçamento</option>
            {doCliente.length > 0 && <optgroup label="Outros orçamentos do mesmo cliente">{doCliente.map(opcao)}</optgroup>}
            {resto.length > 0 && <optgroup label={cliente ? 'Orçamentos de outros clientes' : 'Outros orçamentos'}>{resto.map(opcao)}</optgroup>}
          </select>
        </label>
      </div>
      {erro && <p className="erro">{erro}</p>}
      <div className="acoes">
        <button type="button" className="secundario" onClick={aoFechar}>
          Cancelar
        </button>
        <button className="primario" disabled={gravando || conexao !== 'conectado' || !nomeMostrado.trim() || repetido}>
          {gravando ? 'Duplicando…' : 'Duplicar ambiente'}
        </button>
      </div>
    </form>
  );
}
