// Preenche rua, bairro, cidade e estado a partir do CEP (ViaCEP), sem apagar o que a pessoa digitou.
import { useEffect, useRef, useState } from 'react';

const CAMPOS = { rua: 'logradouro', bairro: 'bairro', cidade: 'localidade', estado: 'uf' } as const;

export function BuscaCep({ cep, valor, mudar }: { cep: unknown; valor: (c: string) => unknown; mudar: (c: string, v: unknown) => void }) {
  const [status, setStatus] = useState('');
  const ultimo = useRef('');
  const digitos = String(cep ?? '').replace(/\D/g, '');
  useEffect(() => {
    if (digitos.length !== 8 || digitos === ultimo.current) return;
    ultimo.current = digitos;
    const antes = Object.fromEntries(Object.keys(CAMPOS).map((c) => [c, valor(c)]));
    // AbortController + setTimeout (AbortSignal.any não existe no Safari antes do iOS 17.4).
    const controle = new AbortController();
    let saiu = false;
    const limite = setTimeout(() => controle.abort(), 6000);
    setStatus('Buscando endereço…');
    fetch(`https://viacep.com.br/ws/${digitos}/json/`, { signal: controle.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error('indisponível'))))
      .then((d: Record<string, string> & { erro?: boolean }) => {
        if (d.erro) return setStatus('CEP não encontrado. Preencha o endereço à mão.');
        let preservou = false;
        for (const [campo, chave] of Object.entries(CAMPOS)) {
          const atual = valor(campo);
          if (atual && atual !== antes[campo]) {
            preservou = true;
            continue;
          }
          if (!atual && d[chave]) mudar(campo, d[chave]);
        }
        setStatus(preservou ? 'O que foi digitado durante a busca foi mantido.' : d.logradouro ? 'Endereço preenchido. Informe o número.' : 'Cidade e estado preenchidos. Complete o endereço.');
      })
      .catch(() => !saiu && setStatus('Não foi possível consultar o CEP. Preencha o endereço à mão.'))
      .finally(() => clearTimeout(limite));
    return () => {
      saiu = true;
      clearTimeout(limite);
      controle.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [digitos]);
  return status ? (
    <p className="fino" role="status">
      {status}
    </p>
  ) : null;
}
