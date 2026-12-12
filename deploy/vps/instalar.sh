#!/usr/bin/env bash
# Instala o sistema de gestão nesta VPS. Rode como root, de dentro de /opt/oficina (onde o pacote foi aberto).
# SEGURANÇA: antes de mexer em qualquer coisa, confere se as portas 80 e 443 estão livres (a Bia pode estar usando).
# Se estiverem ocupadas, o script PARA sem alterar nada.
set -euo pipefail
DOMINIO=${DOMINIO:-gestao.oficinamoveisplanejados.com.br}
IP_ESPERADO=${IP_ESPERADO:-143.95.0.91}
cd "$(dirname "$0")/../.."
[ "$(id -u)" = 0 ] || { echo "Rode como root."; exit 1; }

echo "== 1. Conferindo as portas 80 e 443"
OCUPADAS=$(ss -tlnp 2>/dev/null | awk '$4 ~ /:(80|443)$/ {print $4, $6}' || true)
if [ -n "$OCUPADAS" ] && ! systemctl is-active --quiet caddy; then
  echo "PAREI SEM MUDAR NADA. Estas portas já estão em uso (provavelmente pela Bia):"
  echo "$OCUPADAS"
  echo "Me mande esta mensagem que eu ajusto o roteiro para usar o mesmo servidor web."
  exit 2
fi

echo "== 2. Conferindo o endereço $DOMINIO"
ACHADO=$(getent hosts "$DOMINIO" | awk '{print $1}' | head -1 || true)
if [ "$ACHADO" != "$IP_ESPERADO" ]; then
  echo "AVISO: $DOMINIO ainda não aponta para $IP_ESPERADO (aponta para: ${ACHADO:-nada}). O HTTPS só funciona depois que o DNS propagar."
fi

echo "== 3. Node.js 22"
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 22 ]; then
  apt-get update -y && apt-get install -y curl ca-certificates gnupg
  curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
  apt-get install -y nodejs
fi
node -v

echo "== 4. Caddy (HTTPS automático)"
if ! command -v caddy >/dev/null; then
  apt-get install -y debian-keyring debian-archive-keyring apt-transport-https curl gnupg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi

echo "== 5. Usuário, pastas e dependências"
id oficina >/dev/null 2>&1 || adduser --disabled-password --gecos "" oficina
mkdir -p /var/lib/oficina /etc/oficina
chown oficina:oficina /var/lib/oficina
npm ci --omit=dev
[ -f /etc/oficina/oficina.env ] || { cp deploy/vps/oficina.env.exemplo /etc/oficina/oficina.env; chown root:oficina /etc/oficina/oficina.env; chmod 640 /etc/oficina/oficina.env; }

echo "== 6. Serviço e HTTPS"
cp deploy/vps/oficina.service /etc/systemd/system/oficina.service
sed "s/gestao.oficinamoveisplanejados.com.br/$DOMINIO/" deploy/vps/Caddyfile > /etc/caddy/Caddyfile
systemctl daemon-reload
systemctl enable oficina caddy
systemctl restart caddy
echo
echo "Pronto, falta só criar o primeiro administrador (você digita a senha, ela não aparece na tela):"
echo "  sudo -u oficina env DADOS=/var/lib/oficina node /opt/oficina/dist/vps/senha-cli.mjs SEU@EMAIL.COM"
echo "  systemctl start oficina"
