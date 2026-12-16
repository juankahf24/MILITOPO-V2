#!/usr/bin/env bash
# Ejecutar desde la raíz de la copia de GitHub en Cloud Shell.
set -euo pipefail
cd "$(dirname "$0")/../.."
project=militopo-v2-dev
export GOOGLE_CLOUD_PROJECT="$project"
if [[ -n "${FIRESTORE_EMULATOR_HOST:-}" || -n "${FIREBASE_AUTH_EMULATOR_HOST:-}" ]]; then
  echo "Abre una sesión de Cloud Shell sin emuladores externos." >&2
  exit 1
fi
trap 'echo "FASE 9A.1 DETENIDA en la línea $LINENO. Conserva el error anterior. No subas el ZIP 02." >&2' ERR
for tool in firebase java node npm; do
  if ! command -v "$tool" >/dev/null; then
    echo "Falta $tool en Cloud Shell. No se ha iniciado el despliegue." >&2
    exit 1
  fi
done
echo "1/4 · Pruebas de servidor y reglas en el emulador local"
npm --prefix functions install --no-audit --no-fund
node --test functions/test/*.test.js
temp="$(mktemp -d)"
trap 'rm -rf -- "$temp"' EXIT
cp functions/admin/test-punch-rules.cjs "$temp/test.cjs"
npm install --prefix "$temp" --no-audit --no-fund --ignore-scripts @firebase/rules-unit-testing@5 firebase@12
GOOGLE_CLOUD_PROJECT=demo-militopo firebase emulators:exec --project demo-militopo --only firestore "node '$temp/test.cjs'"
echo "2/4 · Comprobación de carreras en $project, solo lectura"
node functions/admin/migrate-private-punches.js --check
if [[ "${1:-}" != "--deploy" ]]; then
  echo "PRUEBAS OK. No se ha desplegado ni trasladado nada."
  exit 0
fi
echo "3/4 · Actualizando ocho funciones y las reglas de Firestore"
firebase deploy --project "$project" --only functions:publishPreparedEvent,functions:getLiveStartReadiness,functions:startLiveRun,functions:closeOrientationRegistration
firebase deploy --project "$project" --only functions:getOrientationPackageRoster,functions:orientationFieldOperations,functions:orientationClassicFinish,functions:orientationPunchReviews
firebase deploy --project "$project" --only firestore:rules
echo "4/4 · Traslado y verificación de las plantillas"
node functions/admin/migrate-private-punches.js --apply
echo "FASE 9A.1 OK · Ya puedes subir el ZIP de la aplicación a GitHub."
