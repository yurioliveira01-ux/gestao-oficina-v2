// Proteção contra erro de tela: um erro numa tela mostra um aviso com "Recarregar" no lugar dela,
// em vez de deixar o app inteiro em branco. O menu continua funcionando para ir a outra tela.
import { Component, type ErrorInfo, type ReactNode } from 'react';

export class ProtecaoDeTela extends Component<{ children: ReactNode; chave: string }, { erro: Error | null }> {
  override state: { erro: Error | null } = { erro: null };

  static getDerivedStateFromError(erro: Error) {
    return { erro };
  }

  override componentDidCatch(erro: Error, info: ErrorInfo) {
    console.error('Erro na tela', erro, info.componentStack);
  }

  override componentDidUpdate(anterior: { chave: string }) {
    // Mudou de tela: tenta mostrar a nova normalmente.
    if (anterior.chave !== this.props.chave && this.state.erro) this.setState({ erro: null });
  }

  override render() {
    const { erro } = this.state;
    if (!erro) return this.props.children;
    return (
      <section className="pagina">
        <div className="cartao" role="alert">
          <h2>Algo deu errado nesta tela</h2>
          <p>Nada do que já estava salvo se perdeu. Recarregue a página; se continuar, avise o administrador com a mensagem abaixo.</p>
          <div className="acoes" style={{ justifyContent: 'flex-start' }}>
            <button className="primario" onClick={() => location.reload()}>
              Recarregar
            </button>
            <button className="secundario" onClick={() => this.setState({ erro: null })}>
              Tentar de novo
            </button>
          </div>
          <details>
            <summary className="fino">Detalhes do erro</summary>
            <pre className="fino" style={{ whiteSpace: 'pre-wrap' }}>{String(erro?.message ?? erro)}</pre>
          </details>
        </div>
      </section>
    );
  }
}
