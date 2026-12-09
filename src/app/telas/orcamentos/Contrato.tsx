// Contrato de compra: preenche o modelo da oficina (.docx) com os dados do cliente e do orçamento.
// Tudo vem do sistema já preenchido, mas dá para conferir e corrigir cada campo antes de baixar.
import { useState } from 'react';
import modeloUrl from '../../../contrato/modelo-contrato.docx?url';
import { useTabela } from '../../dados';
import { mensagemDeErro } from '../../componentes/Formulario';
import { lerNumero } from '../../formato';
import { baixarArquivo } from '../../pdf';
import { hojeEmSaoPaulo } from '../../../regras';
import { approvedQuoteSale } from '../../../regras/nucleo/custos';
import { validDeliveryDays } from '../../../regras/nucleo/prazos';
import { condicoesDePagamento } from '../../../regras/orcamento';
import { camposDoContrato, dataPorExtenso, enderecoCompleto } from '../../../regras/contrato';
import { descritivoDoProjeto } from '../../../regras/descritivo';
import type { Orcamento } from './dados';

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
const LOCAL_PADRAO = 'Bragança Paulista/SP';

interface Formulario {
  contratanteNome: string;
  estadoCivil: string;
  nacionalidade: string;
  profissao: string;
  cpf: string;
  rg: string;
  endereco: string;
  telefone: string;
  numeroProjeto: string;
  valor: string;
  formaPagamento: string;
  prazoEntrega: string;
  enderecoInstalacao: string;
  itens: string;
  emailEm: string;
  emailAte: string;
  local: string;
  data: string;
}

const txt = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const virgula = (n: number) => n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: false });

export function CartaoContrato({ o }: { o: Orcamento }) {
  const clientes = useTabela('clientes');
  const materiais = useTabela('materiais');
  const r = o.orcamento;
  const q = o.calc.resultado;
  const [form, setForm] = useState<Formulario | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [gerando, setGerando] = useState(false);
  const cliente = clientes.lista.find((c) => c.id === r.cliente_id);

  /** Os valores do sistema, no momento em que a pessoa abre o formulário. */
  function padrao(): Formulario {
    const c = (cliente ?? {}) as Record<string, unknown>;
    const venda = approvedQuoteSale(o.calc.projeto, q.error ? undefined : q.sale);
    const total = typeof venda === 'number' && Number.isFinite(venda) && venda > 0 ? venda : q.error ? NaN : Number(q.sale);
    const cadastro = new Map(materiais.lista.map((m) => [m.id, m]));
    const descritivo = descritivoDoProjeto(
      o.ambientes.map((a) => ({ id: a.id, nome: txt(a.nome) || 'Ambiente' })),
      o.itens.map((i) => {
        const m = cadastro.get(String(i.material_id ?? ''));
        return {
          tipo: txt(i.tipo),
          nome: txt(i.nome),
          categoria: txt(m?.categoria) || txt(i.categoria) || null,
          materialTipo: txt(m?.tipo) || null,
          ambienteId: txt(i.ambiente_id) || null,
        };
      }),
      txt(r.nome_projeto) || 'Projeto',
    );
    const dias = Number(r.prazo_dias_uteis);
    const endereco = enderecoCompleto(c);
    return {
      contratanteNome: txt(c.nome),
      estadoCivil: txt(c.estado_civil),
      nacionalidade: txt(c.nacionalidade),
      profissao: txt(c.profissao),
      cpf: txt(c.documento),
      rg: txt(c.rg),
      endereco,
      telefone: txt(c.telefone),
      numeroProjeto: txt(r.numero).replace(/^#/, ''),
      valor: Number.isFinite(total) ? virgula(total) : '',
      formaPagamento: q.error ? '' : condicoesDePagamento(o.calc.projeto, q),
      prazoEntrega: validDeliveryDays(dias) ? `${dias} ${dias === 1 ? 'dia útil' : 'dias úteis'}` : txt(r.prazo_texto),
      enderecoInstalacao: endereco,
      itens: descritivo.join('\n'),
      emailEm: '',
      emailAte: '',
      local: LOCAL_PADRAO,
      data: hojeEmSaoPaulo(),
    };
  }

  const campo = (rotulo: string, chave: keyof Formulario, extra?: { tipo?: string; largo?: boolean; ajuda?: string; linhas?: number }) => (
    <label className="campo" style={extra?.largo ? { gridColumn: '1 / -1' } : undefined}>
      <span className="campo-rotulo">{rotulo}</span>
      {extra?.linhas ? (
        <textarea rows={extra.linhas} value={form![chave]} onChange={(e) => setForm({ ...form!, [chave]: e.target.value })} />
      ) : (
        <input type={extra?.tipo ?? 'text'} value={form![chave]} onChange={(e) => setForm({ ...form!, [chave]: e.target.value })} />
      )}
      {extra?.ajuda && <span className="fino">{extra.ajuda}</span>}
    </label>
  );

  async function gerar() {
    if (!form) return;
    setAviso(null);
    setGerando(true);
    try {
      const valor = lerNumero(form.valor);
      if (valor === null || !(valor > 0)) throw new Error('Informe o valor total do contrato.');
      if (!form.contratanteNome.trim()) throw new Error('Informe o nome do contratante.');
      const itens = form.itens.split('\n').map((i) => i.trim()).filter(Boolean);
      if (!itens.length) throw new Error('Informe pelo menos um item do projeto.');
      const campos = camposDoContrato({
        ...form,
        valorTotal: valor,
        itens,
        emailEm: dataPorExtenso(form.emailEm),
        emailAte: dataPorExtenso(form.emailAte),
      });
      const resposta = await fetch(modeloUrl);
      if (!resposta.ok) throw new Error('Não consegui carregar o modelo do contrato. Tente de novo.');
      const modelo = new Uint8Array(await resposta.arrayBuffer());
      const { preencherModelo } = await import('../../../regras/contrato-docx');
      const bytes = preencherModelo(modelo, campos, itens);
      const nome = form.contratanteNome.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').slice(0, 40) || 'cliente';
      baixarArquivo(bytes, `contrato-${form.numeroProjeto.replace(/[^a-z0-9-]/gi, '') || 'oficina'}-${nome}.docx`, DOCX);
      setAviso('Contrato gerado. Confira o arquivo baixado antes de enviar para assinatura.');
    } catch (e) {
      setAviso(mensagemDeErro(e));
    }
    setGerando(false);
  }

  const faltam = form
    ? ([
        ['estado civil', form.estadoCivil],
        ['nacionalidade', form.nacionalidade],
        ['profissão', form.profissao],
        ['CPF', form.cpf],
        ['RG', form.rg],
        ['endereço', form.endereco],
        ['telefone', form.telefone],
      ] as const).filter(([, v]) => !v.trim()).map(([n]) => n)
    : [];

  return (
    <div className="cartao">
      <h2>Contrato de compra</h2>
      <p className="fino">Gera o contrato da oficina (Word) já preenchido com o cliente, o projeto, o valor por extenso, a forma de pagamento e os ambientes. As cláusulas fixas e o papel timbrado vêm do modelo.</p>
      {!form ? (
        <button className="primario" onClick={() => setForm(padrao())}>
          Preparar contrato
        </button>
      ) : (
        <>
          <h3>Contratante</h3>
          <div className="grade-campos">
            {campo('Nome', 'contratanteNome')}
            {campo('Estado civil', 'estadoCivil')}
            {campo('Nacionalidade', 'nacionalidade')}
            {campo('Profissão', 'profissao')}
            {campo('CPF', 'cpf')}
            {campo('RG', 'rg')}
            {campo('Telefone', 'telefone')}
            {campo('Endereço do contratante', 'endereco', { largo: true })}
          </div>
          {faltam.length > 0 && (
            <p className="fino">
              Faltam no cadastro: {faltam.join(', ')}. {cliente ? <a href={`#/clientes?id=${cliente.id}`}>Completar o cadastro do cliente</a> : 'Este orçamento não tem cliente ligado.'} (ou preencha aqui só para este contrato; os campos em branco ficam de fora do texto).
            </p>
          )}
          <h3>Projeto e pagamento</h3>
          <div className="grade-campos">
            {campo('Número do projeto', 'numeroProjeto')}
            {campo('Valor total (R$)', 'valor', { ajuda: 'Escrito por extenso no contrato.' })}
            {campo('Prazo de entrega', 'prazoEntrega', { ajuda: 'Entra na cláusula 3.1: “será de … contados a partir da liberação da obra”.' })}
            {campo('Forma de pagamento', 'formaPagamento', { largo: true, linhas: 2 })}
            {campo('Endereço da instalação', 'enderecoInstalacao', { largo: true })}
            {campo('Itens do projeto (um por linha)', 'itens', { largo: true, linhas: 5, ajuda: 'Um parágrafo por ambiente, montado do orçamento: cor, puxador, dobradiça, corrediça e acessórios. Pode ajustar à mão.' })}
            {campo('E-mail com o projeto enviado em (opcional)', 'emailEm', { tipo: 'date' })}
            {campo('Atualizações feitas até (opcional)', 'emailAte', { tipo: 'date' })}
          </div>
          <h3>Assinatura</h3>
          <div className="grade-campos">
            {campo('Cidade e estado', 'local')}
            {campo('Data do contrato', 'data', { tipo: 'date' })}
          </div>
          <div className="acoes" style={{ justifyContent: 'flex-start', marginTop: 12 }}>
            <button className="primario" disabled={gerando} onClick={() => void gerar()}>
              {gerando ? 'Gerando…' : 'Baixar contrato (.docx)'}
            </button>
            <button className="secundario" disabled={gerando} onClick={() => setForm(null)}>
              Fechar
            </button>
          </div>
        </>
      )}
      {aviso && (
        <p className="fino" role="status">
          {aviso}
        </p>
      )}
    </div>
  );
}
