# Plano de conversão: Cloudflare → VPS (HostGator)

Objetivo: levar o sistema de gestão da Cloudflare para a VPS **sem perder nenhum dado**, com a opção de voltar atrás a qualquer momento durante a transição.

## 1. O que o sistema usa hoje na Cloudflare

| Peça (hoje) | Para que serve | Como fica na VPS |
|---|---|---|
| Workers + Hono (`src/worker`) | O servidor do sistema | Mesmo código rodando em Node.js (`@hono/node-server`), como serviço do sistema (systemd) |
| D1 (`DB`, 19 migrações) | Banco de dados (SQLite) | SQLite em arquivo (`better-sqlite3`). Mesmo SQL e mesmas migrações |
| R2 (`ARQUIVOS`) | Fotos, anexos, notas fiscais | Pasta no disco da VPS (ou MinIO, compatível com R2) |
| Durable Object `Sala` | Tempo real (aviso para todos os aparelhos) | Um módulo dentro do próprio servidor (WebSocket); com um só servidor não precisa de mais nada |
| Access (login) | Entrada com código por e-mail ou Google | Ver decisão 1 abaixo |
| Cron semanal (`backup.ts`) | Cópia semanal da base | cron do Linux (diário) + cópia para fora da VPS |
| Workers AI / API da Cloudflare | IA da lista de compras (reserva) e sincronia do grupo de usuários | IA: só a chave da Anthropic. Usuários: gerenciados no próprio sistema |
| Arquivos estáticos (React) | As telas | Servidos por Caddy ou nginx, com HTTPS automático |

O sistema depende de **8 pontos** da Cloudflare (`env.DB`, `env.ARQUIVOS`, `env.SALA`, `env.AI`, Access, token da API, cron, assets). Todos têm substituto direto.

## 2. Decisões

**Já decididas (12/12):**
- **Login próprio** (opção B): o sistema passa a ter o próprio login, sem Cloudflare Access. Acrescenta a etapa 1b (abaixo).
- **VPS:** HostGator, plano "4 NVMe" (a confirmar: vCPU, RAM, disco e se tem acesso root por SSH).

- **Domínio:** oficinamoveisplanejados.com.br. O site corporativo vai usar o endereço principal, então o sistema ficaria em um subdomínio (proposta: `gestao.oficinamoveisplanejados.com.br`, a confirmar).

**Ainda abertas:** subdomínio exato e quem controla o DNS (item 3) e janela do corte (item 4). Itens 1 e 2 abaixo ficam como registro.

1. **Login.** Duas opções:
   - **A (recomendada para começar):** manter o Cloudflare Access na frente, usando um Cloudflare Tunnel gratuito (`cloudflared` na VPS). O login continua igual, nenhum usuário muda de senha, e só os dados saem da Cloudflare.
   - **B:** login próprio no sistema (e-mail e senha ou código por e-mail). Dá independência total, mas é trabalho a mais e uma parte sensível de segurança.
2. **Tipo da VPS.** Preciso confirmar que é uma VPS Linux com acesso root (SSH) e não uma hospedagem com painel fechado. Mínimo: 2 vCPU, 2 GB de RAM, 40 GB de disco, Ubuntu 22.04/24.04.
3. **Domínio.** Qual endereço o sistema vai usar (por exemplo, `gestao.suaoficina.com.br`) e quem controla o DNS.
4. **Janela de troca.** Um horário fora do expediente (noite ou domingo) para o corte final.

## 3. Etapas

**Etapa 0 — Preparo (sem risco, o sistema atual segue normal)**
- Contratar e preparar a VPS: usuário sem root, chave SSH, firewall (só 22, 80, 443), atualizações automáticas, fail2ban.
- Instalar Node.js 22, Caddy e o `rclone`.

**Etapa 1 — Adaptar o código (feito por mim, em uma branch separada)**
- Camada de compatibilidade do banco: um adaptador que imita `env.DB.prepare().bind().run()/all()/first()/batch()` por cima do `better-sqlite3`. O resto do código quase não muda.
- Camada de arquivos: trocar `env.ARQUIVOS` (R2) por leitura e gravação em disco.
- Tempo real: trocar o Durable Object por um módulo WebSocket no mesmo processo.
- Servidor Node que serve `/api/*` e as telas.
- Cron de backup no Linux.
- Rodar os testes existentes (535) contra o novo servidor.

**Etapa 1b — Login próprio**
- Tabela de credenciais no próprio banco, ligada à tabela de usuários que já existe (e-mails e perfis atuais são mantidos).
- Senha guardada só como hash forte (Argon2id ou scrypt), nunca em texto.
- Sessão por cookie seguro (HttpOnly, Secure, SameSite), com expiração e botão de sair.
- Limite de tentativas e bloqueio temporário contra chute de senha.
- Primeira entrada: o administrador cria o usuário e o usuário define a senha por link de uso único. Redefinição de senha pelo administrador.
- Opcional recomendado: segundo fator (código no app autenticador) para os perfis de administrador, já que o sistema guarda CPF e finanças.
- A matriz de permissões (`src/shared/permissoes.ts`) e o registro de quem fez cada alteração continuam iguais.
- Testes de segurança novos (senha errada, sessão vencida, tentativa em excesso, acesso sem login).

**Etapa 2 — Ensaio com uma cópia (o sistema atual segue valendo)**
- Exportar o banco da Cloudflare (`wrangler d1 export`) e copiar todos os arquivos do R2 (`rclone`).
- Subir na VPS e **conferir tudo** (seção 4).
- A equipe testa o fluxo do dia a dia por alguns dias, só para olhar. Nada digitado ali vale.

**Etapa 3 — Corte final (30 a 60 minutos, fora do expediente)**
1. Avisar a equipe.
2. Colocar o sistema da Cloudflare em modo só leitura (ninguém grava).
3. Fazer a exportação final do banco e a última sincronia dos arquivos.
4. Importar na VPS e rodar **todas as conferências** da seção 4.
5. Apontar o domínio para a VPS.
6. Equipe confere 3 ou 4 telas conhecidas (um orçamento, o financeiro, uma foto).

**Etapa 4 — Depois do corte**
- Manter o sistema antigo na Cloudflare, desligado para gravação, por **30 dias**. Ele é o plano de volta.
- Depois de 30 dias sem problemas, desativar. Antes disso guardar uma última cópia do banco.

## 4. Como garantir que nada se perdeu

Em cada ensaio e no corte final, comparar a Cloudflare com a VPS:
- **Contagem de linhas de cada tabela** (clientes, orçamentos, lançamentos, produção, histórico, lixeira etc.). Tem que ser idêntica.
- **Somas financeiras:** total de receitas e despesas, por mês e por projeto.
- **Histórico:** número de entradas e a última versão de cada registro.
- **Arquivos:** quantidade e tamanho total, mais um checksum (SHA-256) de cada arquivo comparado entre R2 e disco.
- **Amostra manual:** abrir 10 projetos conhecidos nos dois lados e comparar.
- Se qualquer item diferir, **não se troca o domínio**. O sistema antigo segue sendo o oficial.

## 5. Backups e segurança na VPS

- Backup diário do arquivo do banco (`sqlite3 .backup`, consistente mesmo com o sistema ligado), mantido por 30 dias.
- Cópia diária **fora da VPS** (outro provedor ou bucket externo). Backup na mesma máquina não protege contra perda da VPS.
- Teste de restauração todo mês.
- HTTPS automático (Caddy), firewall, atualizações automáticas, acesso SSH só com chave.
- Os dados dos clientes (CPF, RG, endereço) são pessoais (LGPD). Disco da VPS com acesso restrito e backups protegidos.
- Segredos (chave da Anthropic, ADMINS_INICIAIS) em arquivo de ambiente da VPS com permissão só do serviço, **nunca** no repositório.

## 6. Riscos

| Risco | Como evitamos |
|---|---|
| Diferenças entre o D1 e o SQLite local | A camada de compatibilidade é testada com a suíte de testes existente e com o ensaio da etapa 2 |
| VPS cai ou enche o disco | Monitoramento simples e backup externo; o sistema antigo fica 30 dias como reserva |
| Perder o tempo real (aparelhos desatualizados) | Testado no ensaio com dois aparelhos ao mesmo tempo |
| Login quebrar | Com a opção A, o login continua o mesmo |
| Arquivos grandes demorando para copiar | Sincronia feita antes (ensaio) e só a diferença no corte |

## 7. Esforço estimado

- Etapa 1 (adaptar o código e testar): a parte principal, alguns dias de trabalho.
- Etapa 2 (ensaio): 3 a 5 dias de observação.
- Etapa 3 (corte): menos de 1 hora.
- Se escolher o login próprio (opção B), soma mais alguns dias.

## 8. Resultado esperado

Sistema rodando em `https://seu-endereço`, com os mesmos dados, o mesmo histórico, a lixeira, as fotos e as notas, e a Cloudflare como plano de volta por 30 dias.


## 9. Situação da adaptação do código (branch `feat/vps-node`)

Pronto e testado (553 testes passando, 18 deles novos, só da VPS):
- Servidor Node com a mesma API (`src/vps/servidor.ts`); banco SQLite com a "cara" do D1; arquivos em disco; tempo real por WebSocket no próprio servidor.
- Login próprio: e-mail e senha, sessão por cookie seguro, bloqueio após 5 erros, senha provisória que obriga a trocar, tela de entrada e botão "Trocar senha".
- Importador do banco exportado da Cloudflare (recusa importar por cima de um banco com dados) e conferência (impressão digital das tabelas e dos totais do financeiro).
- Cópia diária automática do banco; modelos de systemd, Caddy e roteiro de comandos em `deploy/vps/`.
- O sistema que está na Cloudflare **não foi alterado**: continua usando o Access.

Ainda não feito (decidir):
- **Segundo fator (código no celular) para administradores**: recomendado, não implementado.
- Testes com a VPS de verdade (domínio, HTTPS, Caddy) e o ensaio com a cópia real dos dados: dependem da VPS e do acesso à Cloudflare.
- Copiar os arquivos do R2 (fotos e anexos): roteiro pronto (rclone), precisa de um token do R2.
- Aviso: o SQLite embutido no Node ainda aparece como "experimental" (Node 22); é estável na prática, e o serviço já esconde o aviso. Alternativa mais conservadora, se preferir: trocar por `better-sqlite3` (exige compilar na VPS).
