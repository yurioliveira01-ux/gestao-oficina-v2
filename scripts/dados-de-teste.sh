#!/usr/bin/env bash
# Cria a equipe de teste no app local (npm run dev precisa estar rodando).
# O primeiro acesso cria os administradores de ADMINS_INICIAIS (.dev.vars).
set -euo pipefail
B=${1:-http://localhost:5173}
Y='X-Dev-Email: yuri@oficina.test'
J='Content-Type: application/json'
curl -sf -H "$Y" "$B/api/eu" > /dev/null
for u in 'taina@oficina.test|Tainá|vendas' 'matheus@oficina.test|Matheus|almoxarifado' 'marcelo@oficina.test|Marcelo|administrador'; do
  IFS='|' read -r e n p <<< "$u"
  curl -s -X POST -H "$Y" -H "$J" "$B/api/t/usuarios" -d "{\"dados\":{\"email\":\"$e\",\"nome\":\"$n\",\"perfil\":\"$p\",\"ativo\":true}}" > /dev/null
done
echo "Usuários de teste prontos em $B"
