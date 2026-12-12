# Colocar o sistema na VPS (passo a passo)

Ver o plano geral em `docs/plano-migracao-vps.md`. Este arquivo é o roteiro de comandos.
Requisitos da VPS: Linux (Ubuntu 22.04/24.04), acesso root por SSH, 2 GB de RAM ou mais, Node.js **22.13 ou mais novo**.
A VPS contratada: HostGator "OCI NVMe 4" (2 vCPU, 4 GB de RAM, 100 GB), IP 143.95.0.91, SSH na porta **22022**, usuário root. Quando este roteiro disser `ssh` ou `rsync`, use `-p 22022` (rsync: `-e 'ssh -p 22022'`).

## 1. Preparar a VPS (uma vez)
```bash
adduser --disabled-password --gecos "" oficina
apt update && apt install -y ufw fail2ban unattended-upgrades rclone debian-keyring debian-archive-keyring curl
# Node 22 (NodeSource) e Caddy (repositório oficial): siga as instruções oficiais de cada um
# ATENÇÃO: nesta VPS (HostGator) o SSH usa a porta 22022, não a 22. Liberar a 22022 ANTES de ligar o firewall, ou você se tranca para fora.
ufw allow 22022/tcp && ufw allow 80 && ufw allow 443 && ufw enable
mkdir -p /opt/oficina /var/lib/oficina /etc/oficina
chown oficina:oficina /var/lib/oficina
```
SSH só com chave (desligar senha em `/etc/ssh/sshd_config`: `PasswordAuthentication no`).

## 2. Instalar o sistema
Na máquina onde está o código (`npm ci && npm run build:vps`), enviar:
```bash
rsync -a --delete dist/client dist/vps migrations deploy package.json package-lock.json root@VPS:/opt/oficina/ 
# na VPS:
cd /opt/oficina && npm ci --omit=dev
cp deploy/vps/oficina.env.exemplo /etc/oficina/oficina.env && chown root:oficina /etc/oficina/oficina.env && chmod 640 /etc/oficina/oficina.env
cp deploy/vps/oficina.service /etc/systemd/system/ && cp deploy/vps/Caddyfile /etc/caddy/Caddyfile
```
(O DNS de `gestao.oficinamoveisplanejados.com.br` precisa apontar para o IP da VPS antes de o Caddy conseguir o certificado.)

## 3. Primeiro administrador
```bash
sudo -u oficina env DADOS=/var/lib/oficina node /opt/oficina/dist/vps/senha-cli.mjs seu@email.com
```
A senha é digitada na hora (não aparece na tela). Depois: `systemctl enable --now oficina caddy`.

## 4. Trazer os dados da Cloudflare (ENSAIO e CORTE usam os mesmos comandos)
Na máquina que tem o `wrangler` e o token da Cloudflare:
```bash
npx wrangler d1 export oficina --remote --output=dump.sql           # banco
npx wrangler d1 execute oficina --remote --json --command "$(node dist/vps/impressao.mjs sql)" > cloudflare.json   # impressão digital
rclone copy cloudflare-r2:oficina-arquivos ./arquivos                 # fotos e anexos (R2 configurado no rclone)
```
Enviar `dump.sql`, `cloudflare.json` e a pasta `arquivos` para a VPS, e lá:
```bash
systemctl stop oficina
sudo -u oficina env DADOS=/var/lib/oficina node dist/vps/importar-d1.mjs dump.sql
rsync -a arquivos/ /var/lib/oficina/arquivos/ && chown -R oficina:oficina /var/lib/oficina
node dist/vps/impressao.mjs banco /var/lib/oficina/oficina.sqlite > vps.json
node dist/vps/impressao.mjs comparar cloudflare.json vps.json       # TEM de dizer OK
# arquivos: comparar quantidade e tamanho
rclone size cloudflare-r2:oficina-arquivos ; du -sb /var/lib/oficina/arquivos
systemctl start oficina
```
**Se `comparar` apontar qualquer diferença, não troque o domínio.** O importador recusa trabalhar sobre um banco que já tem dados.

Depois de importar, as senhas: ninguém tem senha ainda (a tabela de login é nova). Use o `senha-cli` para os administradores e depois, pela tela Usuários, gere a senha provisória de cada pessoa.

## 5. Cópias de segurança
- Diária, automática (03:00): `/var/lib/oficina/copias/oficina-AAAA-MM-DD.sqlite` (30 dias) e o JSON em `arquivos/backups/`.
- Para fora da VPS: `deploy/vps/copia-externa.sh` (configurar `rclone` e o agendamento no cron).
- Restaurar: parar o serviço, trocar `oficina.sqlite` por uma cópia, iniciar. Teste isso uma vez por mês.

## 6. Atualizar o sistema depois
```bash
npm run build:vps && rsync ... (como no passo 2) && ssh root@VPS "systemctl restart oficina"
```
As migrações novas são aplicadas sozinhas na partida.

## 7. Plano de volta
A Cloudflare fica intacta (em modo só leitura) por 30 dias: basta apontar o domínio de volta. Dados digitados na VPS depois do corte teriam de ser trazidos de volta; por isso a troca é feita fora do expediente e só depois da conferência.
