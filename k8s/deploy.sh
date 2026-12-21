#!/bin/sh
set -eu
cd "$(dirname "$0")"
# Generate the Secret manifest through stdin once, never commit it.
if [ -z "$(kubectl get secret study-groups-secret --ignore-not-found -o name)" ]; then
  key="$(openssl rand -hex 48)"
  test "${#key}" = 96
  printf '%s' "$key" | kubectl create secret generic study-groups-secret \
    --from-file=JWT_SECRET=/dev/stdin --dry-run=client -o yaml | kubectl create -f -
  unset key
fi
kubectl apply -f app.yaml
kubectl rollout status deployment/study-groups --timeout=150s
