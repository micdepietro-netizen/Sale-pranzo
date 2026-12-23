#!/usr/bin/env bash
# End-to-end test of the installer: runs it in a fresh Debian container with
# systemd and checks that it gets as far as showing the Tailscale login link.
# Usage: installer-e2e.sh <installer binary> [debian image]
set -euo pipefail

installer="${1:?installer binary missing}"
image="${2:-debian:13}"
name="sale-pranzo-e2e"
log="$(mktemp)"

cleanup() { docker rm -f "$name" >/dev/null 2>&1 || true; }
trap cleanup EXIT

docker build -q -t sale-pranzo-e2e - <<DOCKERFILE
FROM $image
RUN apt-get update && apt-get install -y --no-install-recommends systemd systemd-sysv && rm -rf /var/lib/apt/lists/*
CMD ["/sbin/init"]
DOCKERFILE

docker run -d --name "$name" --privileged --cgroupns=host -v /sys/fs/cgroup:/sys/fs/cgroup:rw sale-pranzo-e2e >/dev/null

for _ in $(seq 60); do
  state="$(docker exec "$name" systemctl is-system-running 2>/dev/null || true)"
  [[ "$state" == running || "$state" == degraded ]] && break
  sleep 1
done
echo "systemd: ${state:-unknown}"

docker cp "$installer" "$name:/root/sale-pranzo-installer"
docker exec -e SALE_PRANZO_PIN=123456 "$name" /root/sale-pranzo-installer >"$log" 2>&1 &
pid=$!

for _ in $(seq 600); do
  grep -q 'login.tailscale.com' "$log" && break
  kill -0 "$pid" 2>/dev/null || break
  sleep 1
done
kill "$pid" 2>/dev/null || true

cat "$log"
for want in 'Sistema Debian' 'Server incluso' 'Pacchetto tailscale' 'Servizio tailscaled' 'login.tailscale.com'; do
  if ! grep -q "$want" "$log"; then
    echo "::error::installer output misses: $want"
    exit 1
  fi
done
echo "Installer reached the Tailscale login."
