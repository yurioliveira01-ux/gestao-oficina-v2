// Liga o servidor da VPS. Configuração por variáveis de ambiente (arquivo /etc/oficina.env no systemd):
//   DADOS=/var/lib/oficina           (banco, arquivos e cópias)
//   PORTA=3000
//   TELAS=/opt/oficina/dist/client
//   MIGRACOES=/opt/oficina/migrations
//   TRUST_PROXY=1                    (atrás do Caddy)
//   ADMINS_INICIAIS=a@x.com,b@x.com  (só no primeiro acesso, com a tabela de usuários vazia)
//   ANTHROPIC_API_KEY=...            (opcional, IA da lista de compras)
//   SENHA_VOLTAS=600000              (opcional)

import { criarServidor } from './servidor';

const lerEnv = (nome: string) => process.env[nome] || undefined;
const porta = Number(lerEnv('PORTA') ?? 3000);

const vps = criarServidor({
  dados: lerEnv('DADOS') ?? './dados',
  telas: lerEnv('TELAS') ?? './dist/client',
  migracoes: lerEnv('MIGRACOES') ?? './migrations',
  porta,
  confiarNoProxy: lerEnv('TRUST_PROXY') === '1',
  segredos: {
    ADMINS_INICIAIS: lerEnv('ADMINS_INICIAIS'),
    ANTHROPIC_API_KEY: lerEnv('ANTHROPIC_API_KEY'),
    SENHA_VOLTAS: lerEnv('SENHA_VOLTAS'),
    COOKIE_SEGURO: lerEnv('COOKIE_SEGURO'),
  },
});

vps.servidor.listen(porta, lerEnv('ENDERECO') ?? '127.0.0.1', () => console.log(`Oficina rodando na porta ${porta}`));

// Cópia diária por volta das 03:00 (horário do servidor): confere a cada 10 minutos.
let ultimaCopia = '';
setInterval(() => {
  const agora = new Date();
  const dia = agora.toISOString().slice(0, 10);
  if (agora.getHours() === 3 && ultimaCopia !== dia) {
    ultimaCopia = dia;
    vps.fazerCopia().then((a) => console.log('Cópia diária feita:', a)).catch((e) => console.error('Cópia diária FALHOU', e));
  }
}, 10 * 60_000).unref();

const encerrar = () => {
  vps.fechar().finally(() => process.exit(0));
};
process.on('SIGTERM', encerrar);
process.on('SIGINT', encerrar);
