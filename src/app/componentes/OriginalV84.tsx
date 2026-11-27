// Mostra o registro como estava no v84 (só administradores, só para registros importados).
import { useState } from 'react';
import { api } from '../api';
import { useUsuario } from '../sessao';
import { mensagemDeErro } from './Formulario';

export function OriginalV84({ registroId }: { registroId: string }) {
  const u = useUsuario();
  const [dados, setDados] = useState<unknown>(undefined);
  const [erro, setErro] = useState<string | null>(null);
  if (u.perfil !== 'administrador') return null;
  return (
    <details
      className="cartao original-v84"
      onToggle={(e) => {
        if (!(e.target as HTMLDetailsElement).open || dados !== undefined) return;
        api<{ registro: { dados: unknown } }>('GET', `/api/v84/original/${encodeURIComponent(registroId)}`)
          .then((r) => setDados(r.registro.dados))
          .catch((x) => setErro(mensagemDeErro(x)));
      }}
    >
      <summary>Ver o registro original do v84</summary>
      {erro ? <p className="erro">{erro}</p> : dados === undefined ? <p className="fino">Carregando…</p> : <pre>{JSON.stringify(dados, null, 2)}</pre>}
    </details>
  );
}
