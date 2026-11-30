import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import { ProtecaoDeTela } from './componentes/ProtecaoDeTela';
import './estilo.css';

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <ProtecaoDeTela chave="app">
      <App />
    </ProtecaoDeTela>
  </StrictMode>,
);
