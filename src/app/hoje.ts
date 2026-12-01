// "Hoje" em São Paulo que vira sozinho à meia-noite (telas que ficam abertas o dia todo, como o celular
// do almoxarifado e o painel).
import { useEffect, useState } from 'react';
import { hojeEmSaoPaulo } from '../regras';

export function useHoje() {
  const [hoje, setHoje] = useState(hojeEmSaoPaulo);
  useEffect(() => {
    const t = setInterval(() => setHoje(hojeEmSaoPaulo()), 60_000);
    const aoVoltar = () => document.visibilityState === 'visible' && setHoje(hojeEmSaoPaulo());
    document.addEventListener('visibilitychange', aoVoltar);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', aoVoltar);
    };
  }, []);
  return hoje;
}
