// Lista, envio e download de anexos de um briefing (arquivos do cliente ou detalhamentos).
import { useRef, useState } from 'react';
import { maisRecentes } from '../ordem';
import type { RespostaGravacao } from '../../shared/api';
import { dados, useConexao, useTabela } from '../dados';
import { usePode } from '../sessao';
import { mensagemDeErro } from './Formulario';
import { quando } from '../formato';

const LIMITE = 50 * 1024 * 1024;
const ACEITA = {
  briefing: '.pdf,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif,.avif,.promob,.prom,.skp,.zip',
  detalhamento: '.pdf,.jpg,.jpeg,.png,.webp,.gif,.heic,.heif,.avif,.promob,.prom',
};

const tamanho = (b: unknown) => {
  const n = Number(b) || 0;
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;
};

export function Anexos({ briefingId, categoria }: { briefingId: string; categoria: 'briefing' | 'detalhamento' }) {
  const anexos = useTabela('anexos');
  const pode = usePode('anexos');
  const conexao = useConexao();
  const entrada = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState('');
  const [enviando, setEnviando] = useState(false);
  const lista = anexos.lista
    .filter((a) => a.briefing_id === briefingId && a.categoria === categoria)
    .sort(maisRecentes);

  async function enviar(arquivos: File[]) {
    setEnviando(true);
    const erros: string[] = [];
    let enviados = 0;
    for (const [i, arquivo] of arquivos.entries()) {
      setStatus(`Enviando ${i + 1} de ${arquivos.length}: ${arquivo.name}…`);
      try {
        if (arquivo.size > LIMITE) throw new Error('o limite é de 50 MB por arquivo');
        const r = await fetch(`/api/briefings/${encodeURIComponent(briefingId)}/anexos/${categoria}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream', 'X-Nome-Arquivo': encodeURIComponent(arquivo.name) },
          body: arquivo,
        });
        const corpo = await r.json().catch(() => null);
        if (!r.ok) throw new Error(corpo?.mensagem ?? `erro ${r.status}`);
        dados.aplicarResposta('anexos', corpo as RespostaGravacao);
        enviados++;
      } catch (e) {
        erros.push(`${arquivo.name}: ${mensagemDeErro(e)}`);
      }
    }
    setStatus([enviados ? `${enviados} arquivo(s) enviado(s).` : '', ...erros].filter(Boolean).join(' '));
    setEnviando(false);
    if (entrada.current) entrada.current.value = '';
  }

  return (
    <div className="anexos">
      <h3>{categoria === 'detalhamento' ? 'Arquivos de detalhamento' : 'Arquivos do cliente'}</h3>
      {pode.gravar && (
        <div className="linha-adicionar">
          <input
            ref={entrada}
            type="file"
            multiple
            accept={ACEITA[categoria]}
            disabled={enviando || conexao !== 'conectado'}
            aria-label="Escolher arquivos"
            onChange={(e) => e.target.files?.length && void enviar(Array.from(e.target.files))}
          />
          <span className="fino">
            {categoria === 'detalhamento' ? 'PDF, imagens e Promob.' : 'PDF, fotos, SketchUp (SKP), Promob e ZIP.'} Até 50 MB por arquivo.
          </span>
        </div>
      )}
      {status && <p className="fino" role="status">{status}</p>}
      {lista.length ? (
        <ul className="lista-anexos">
          {lista.map((a) => {
            const tipo = String(a.tipo_conteudo ?? '');
            const abre = tipo === 'application/pdf' || tipo.startsWith('image/');
            return (
              <li key={a.id}>
                <a href={`/api/anexos/${a.id}/arquivo${abre ? '?abrir=1' : ''}`} target={abre ? '_blank' : undefined} rel="noreferrer">
                  {a.nome_arquivo as string}
                </a>
                <span className="fino">
                  {tamanho(a.tamanho)} · {quando(a.criado_em)}
                </span>
                {abre && (
                  <a className="fino" href={`/api/anexos/${a.id}/arquivo`}>
                    baixar
                  </a>
                )}
                {pode.gravar && (
                  <button className="link perigo-texto" onClick={() => void dados.excluir('anexos', a).catch((e) => setStatus(mensagemDeErro(e)))}>
                    lixeira
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="fino">{anexos.carregada ? 'Nenhum arquivo anexado.' : 'Carregando…'}</p>
      )}
    </div>
  );
}
