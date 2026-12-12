#!/usr/bin/env bash
set -e
curl -fsSL -o /root/oficina-vps.tar.gz https://raw.githubusercontent.com/yurioliveira01-ux/gestao-oficina-v2/vps-pacote/oficina-vps.tar.gz
mkdir -p /opt/oficina
tar xzf /root/oficina-vps.tar.gz -C /opt/oficina
bash /opt/oficina/deploy/vps/instalar.sh
