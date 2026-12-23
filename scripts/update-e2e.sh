#!/usr/bin/env bash
# Trial of the automatic updates on a Debian with a real systemd, in a
# container. It builds installers of several versions from the working tree,
# with the address of a fake GitHub and a throwaway certificate built in, signs
# their releases with sign-sums.sh and runs update-e2e-inside.sh in the
# container. The published installer is never built this way (see
# installer-flags-check.sh).
#
# The container has no network, a private cgroup namespace and only what
# systemd needs to set up its services: SYS_ADMIN, without the AppArmor
# profile that forbids mounts. It is not privileged.
# Needs: docker, go, openssl.
# Usage: update-e2e.sh [debian image]
set -euo pipefail

image="${1:-debian:13}"
name=sale-pranzo-update-e2e
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d)"
started=

cleanup() {
  local rc=$?
  if ((rc != 0)) && [[ -n "$started" ]]; then
    echo "----- journal of the container -----"
    docker exec "$name" journalctl --no-pager -b -o short-precise 2>&1 | tail -250 || docker logs "$name" 2>&1 | tail -50
    echo "----- state of the updater -----"
    docker exec "$name" cat /run/sale-pranzo-update/stato.json 2>&1 || true
  fi
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker rmi "$name" >/dev/null 2>&1 || true
  rm -rf -- "$work"
}
trap cleanup EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

free_mb=$(awk '/^MemAvailable:/ { print int($2 / 1024) }' /proc/meminfo)
disk_mb=$(df -Pm "$work" | awk 'NR == 2 { print $4 }')
echo "Available: ${free_mb} MB of memory, ${disk_mb} MB of disk."
if ((free_mb < 1500 || disk_mb < 2000)); then
  echo "Not enough: 1500 MB of memory and 2000 MB of disk are needed." >&2
  exit 1
fi
arch="$(docker version -f '{{.Server.Arch}}')"

# The trial key, as the two secrets hold the real one, and another key to sign
# a forged release with.
password=trial-password
for k in trial other; do
  openssl req -x509 -newkey rsa:2048 -nodes -subj "/CN=$k" -days 2 \
    -keyout "$work/$k.pem" -out "$work/$k-cert.pem" 2>/dev/null
  PASS="$password" openssl pkcs12 -export -name simulatore -passout env:PASS \
    -inkey "$work/$k.pem" -in "$work/$k-cert.pem" -out "$work/$k.p12"
done

cp -a "$here/../server" "$work/src"
payload="$work/src/internal/install/payload/assets/sale-pranzo-server"
flags="-X main.releaseAPI=http://127.0.0.1:8080/latest -X main.releaseCert=$(base64 -w0 "$work/trial-cert.pem")"

# build <package> <version> <output> [more linker flags]
build() {
  (cd "$work/src" && CGO_ENABLED=0 GOOS=linux GOARCH="$arch" \
    go build -trimpath -ldflags "-s -w -X main.version=$2 ${4:-}" -o "$3" "./cmd/$1")
}

# release <folder> <version> <key> <server program>: the files of a release.
release() {
  local dir="$work/github/$1" installer="sale-pranzo-installer-linux-$arch"
  mkdir -p "$dir"
  cp "$4" "$payload"
  build sale-pranzo-installer "$2" "$dir/$installer" "$flags"
  {
    echo "# sale-pranzo $2"
    (cd "$dir" && sha256sum "$installer")
  } >"$dir/SHA256SUMS"
  ANDROID_KEYSTORE_BASE64="$(base64 -w0 "$work/$3.p12")" ANDROID_KEYSTORE_PASSWORD="$password" \
    "$here/sign-sums.sh" "$dir/SHA256SUMS" "$dir/SHA256SUMS.sig" "$work/$3-cert.pem" >/dev/null
}

for v in v1.0.0 v1.1.0 v1.2.0 v1.3.0; do
  build sale-pranzo-server "$v" "$work/server-$v"
done
# The server of v1.3.0 does not start, and damages the evenings, until the trial
# puts a working one in /opt/trial: then the same release works.
cat >"$work/broken-server" <<'BROKEN'
#!/bin/sh
if [ -x /opt/trial/server-v1.3.0 ]; then exec /opt/trial/server-v1.3.0; fi
echo damaged >/var/lib/sale-pranzo/serate.json
echo "trial: this server does not start" >&2
exit 1
BROKEN
for v in v1.0.0 v1.1.0 v1.2.0; do
  release "$v" "$v" trial "$work/server-$v"
done
release forged v1.1.0 other "$work/server-v1.1.0"
release v1.3.0 v1.3.0 trial "$work/broken-server"
echo "✓ installers built and releases signed ($((SECONDS))s)"

docker rm -f "$name" >/dev/null 2>&1 || true
docker build -q -t "$name" - >/dev/null <<DOCKERFILE
FROM $image
RUN apt-get update && apt-get install -y --no-install-recommends systemd systemd-sysv tzdata curl python3 && rm -rf /var/lib/apt/lists/*
DOCKERFILE

# Docker mounts the cgroups read only: remounting them is allowed by SYS_ADMIN,
# and with a private namespace it is only the tree of this container.
docker run -d --name "$name" --network none --cgroupns=private \
  --cap-add SYS_ADMIN --security-opt apparmor=unconfined \
  --tmpfs /run --tmpfs /run/lock \
  "$name" sh -c 'mount -o remount,rw /sys/fs/cgroup && exec /sbin/init' >/dev/null
started=1

state=
for _ in $(seq 60); do
  state="$(docker exec "$name" systemctl is-system-running 2>/dev/null || true)"
  [[ "$state" == running || "$state" == degraded ]] && break
  sleep 1
done
if [[ "$state" != running && "$state" != degraded ]]; then
  echo "systemd did not start: ${state:-unknown}" >&2
  exit 1
fi
echo "✓ systemd in the container: $state"

docker cp "$work/github" "$name:/srv/github"
docker exec "$name" mkdir -p /opt/trial
docker cp "$work/server-v1.2.0" "$name:/root/server-v1.2.0"
docker cp "$work/server-v1.3.0" "$name:/root/server-v1.3.0"
docker cp "$here/update-e2e-inside.sh" "$name:/root/trial.sh"
docker exec "$name" bash /root/trial.sh "$arch"
echo "✓ update trial passed in $((SECONDS))s"
