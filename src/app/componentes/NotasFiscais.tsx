// Notas fiscais / comprovantes do custo real de um projeto: botão para anexar, lista, abrir, baixar e mandar para a lixeira.
import { useRef, useState } from 'react';
import { maisRecentes } from '../ordem';
import type { RespostaGravacao } from '../../shared/api';
import { dados, useConexao, useTabela } from '../dados';
import { usePode } from '../sessao';
import { mensagemDeErro } from './Formulario';
import { quando } from '../formato';

const LIMITE = 50 * 1024 * 1024;
const ACEITA = '.pdf,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif,.avif,.xml';

const tamanho = (b: unknown) => {
  const n = Number(b) || 0;
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
};

export function NotasFiscais({ producaoId }: { producaoId: string }) {
  const notas = useTabela('notas_fiscais');
  const pode = usePode('notas_fiscais');
  const conexao = useConexao();
  const entrada = useRef<HTMLInputElement>(null);
  const [descricao, setDescricao] = useState('');
  const [status, setStatus] = useState('');
  const [enviando, setEnviando] = useState(false);
  const lista = notas.lista.filter((n) => n.producao_id === producaoId).sort(maisRecentes);

  async function enviar(arquivos: File[]) {
    setEnviando(true);
    const erros: string[] = [];
    let enviados = 0;
    for (const [i, arquivo] of arquivos.entries()) {
      setStatus(`Enviando ${i + 1} de ${arquivos.length}: ${arquivo.name}…`);
      try {
        if (arquivo.size > LIMITE) throw new Error('o limite é de 50 MB por arquivo');
        const cabecalhos: Record<string, string> = { 'Content-Type': 'application/octet-stream', 'X-Nome-Arquivo': encodeURIComponent(arquivo.name) };
        if (descricao.trim()) cabecalhos['X-Descricao'] = encodeURIComponent(descricao.trim());
        const r = await fetch(`/api/producao/${encodeURIComponent(producaoId)}/notas-fiscais`, { method: 'POST', headers: cabecalhos, body: arquivo });
        const corpo = await r.json().catch(() => null);
        if (!r.ok) throw new Error(corpo?.mensagem ?? `erro ${r.status}`);
        dados.aplicarResposta('notas_fiscais', corpo as RespostaGravacao);
        enviados++;
      } catch (e) {
        erros.push(`${arquivo.name}: ${mensagemDeErro(e)}`);
      }
    }
    setStatus([enviados ? `${enviados} arquivo(s) enviado(s).` : '', ...erros].filter(Boolean).join(' '));
    if (enviados) setDescricao('');
    setEnviando(false);
    if (entrada.current) entrada.current.value = '';
  }

  return (
    <div className="cartao anexos">
      <h2>Notas fiscais e custo real do projeto</h2>
      <p className="fino">Anexe aqui as notas fiscais do material deste projeto (PDF, foto ou XML). Ficam guardadas só neste projeto.</p>
      {pode.gravar && (
        <div className="linha-adicionar">
          <label className="campo" style={{ flex: '1 1 240px' }}>
            <span className="campo-rotulo">Descrição (opcional)</span>
            <input value={descricao} onChange={(e) => setDescricao(e.target.value)} placeholder="Ex.: NF 1234 · HD Ferragens" maxLength={200} />
          </label>
          <input
            ref={entrada}
            type="file"
            multiple
            hidden
            accept={ACEITA}
            aria-label="Escolher notas fiscais"
            onChange={(e) => e.target.files?.length && void enviar(Array.from(e.target.files))}
          />
          <button type="button" className="botao" disabled={enviando || conexao !== 'conectado'} onClick={() => entrada.current?.click()}>
            {enviando ? 'Enviando…' : 'Anexar nota fiscal'}
          </button>
          <span className="fino">PDF, fotos e XML. Até 50 MB por arquivo.</span>
        </div>
      )}
      {status && <p className="fino" role="status">{status}</p>}
      {lista.length ? (
        <ul className="lista-anexos">
          {lista.map((n) => {
            const tipo = String(n.tipo_conteudo ?? '');
            const abre = tipo === 'application/pdf' || tipo.startsWith('image/');
            return (
              <li key={n.id}>
                <a href={`/api/notas-fiscais/${n.id}/arquivo${abre ? '?abrir=1' : ''}`} target={abre ? '_blank' : undefined} rel="noreferrer">
                  {n.nome_arquivo as string}
                </a>
                {n.descricao ? <span>{n.descricao as string}</span> : null}
                <span className="fino">
                  {tamanho(n.tamanho)} · {quando(n.criado_em)}
                </span>
                {abre && (
                  <a className="fino" href={`/api/notas-fiscais/${n.id}/arquivo`}>
                    baixar
                  </a>
                )}
                {pode.gravar && (
                  <button className="link perigo-texto" onClick={() => void dados.excluir('notas_fiscais', n).catch((e) => setStatus(mensagemDeErro(e)))}>
                    lixeira
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="fino">{notas.carregada ? 'Nenhuma nota fiscal anexada neste projeto.' : 'Carregando…'}</p>
      )}
    </div>
  );
}
