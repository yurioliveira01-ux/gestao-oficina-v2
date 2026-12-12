#!/usr/bin/env bash
# Copia as cópias diárias e os arquivos para FORA da VPS (backup na mesma máquina não protege contra perder a máquina).
# Antes: rclone config  (cria o destino "externo": Backblaze B2, Google Drive, outro servidor SFTP etc.)
# Agendar: crontab -e (como root)  ->  30 4 * * * /opt/oficina/deploy/vps/copia-externa.sh >> /var/log/oficina-copia.log 2>&1
set -euo pipefail
DADOS=${DADOS:-/var/lib/oficina}
DESTINO=${DESTINO:-externo:oficina-backup}
rclone copy "$DADOS/copias" "$DESTINO/copias" --max-age 3d
rclone sync "$DADOS/arquivos" "$DESTINO/arquivos"   # espelha os anexos e as fotos
echo "$(date -Is) copia externa ok"
