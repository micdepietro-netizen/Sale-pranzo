#!/usr/bin/env bash
# The checks of the update trial, run by update-e2e.sh inside its container.
# Not to be run on a real system.
# Usage: update-e2e-inside.sh <arch>
set -euo pipefail

arch="${1:?architecture}"
installer="sale-pranzo-installer-linux-$arch"
pin=123456
api=http://127.0.0.1
serata="$api/api/serata?name=Cena"

pass() { echo "✓ $1"; }
die() {
  echo "✗ $1" >&2
  exit 1
}
# same <label> <expected> <found>
same() { [[ "$2" == "$3" ]] || die "$1: expected «$2», found «$3»"; }
get() { curl -fsS --max-time 5 -H "X-Pin: $pin" -H "X-Format: 2" "$1"; }
post() { curl -fsS --max-time 5 -H "X-Pin: $pin" -H "X-Format: 2" -H 'Content-Type: application/json' -d "$2" "$1" >/dev/null; }
# field <python expression on d>: reads the JSON of the input.
field() { python3 -c "import json,sys; d=json.load(sys.stdin); print($1)"; }
version() { get "$api/api/ping" | field 'd["version"]'; }
status() { field "d[\"$1\"]" </run/sale-pranzo-update/stato.json; }
server_pid() { systemctl show sale-pranzo -p MainPID --value; }

# publish <folder> <version>: makes a release of the fake GitHub the latest one.
publish() {
  python3 - "$1" "$2" "$installer" <<'PY'
import json, sys
folder, tag, installer = sys.argv[1:]
assets = [{"name": n, "browser_download_url": f"http://127.0.0.1:8080/{folder}/{n}"}
          for n in (installer, "SHA256SUMS", "SHA256SUMS.sig")]
with open("/srv/github/latest", "w") as f:
    json.dump({"tag_name": tag, "assets": assets}, f)
PY
}

# ask <check|install>: asks through the API of the server, as the app does, and
# waits for the updater to finish. Sets answer to what the API then says.
ask() {
  local before now
  before="$(get "$api/api/update" | field '(d["status"] or {}).get("at", 0)')"
  post "$api/api/update" "{\"action\":\"$1\"}"
  for _ in $(seq 600); do
    # The server does not answer while it restarts.
    if answer="$(get "$api/api/update" 2>/dev/null)"; then
      now="$(field '(d["status"] or {}).get("at", 0)' <<<"$answer")"
      if ((now > before)) && [[ "$(field 'd["status"]["state"]' <<<"$answer")" != @(checking|installing) ]] &&
        ! systemctl is-active -q sale-pranzo-update-request.service; then
        return 0
      fi
    fi
    sleep 0.2
  done
  die "the request $1 was never carried out"
}

python3 -m http.server 8080 --bind 127.0.0.1 -d /srv/github >/var/log/fake-github.log 2>&1 &
trap 'kill $! 2>/dev/null || true' EXIT

# The installed state: the access code is all the normal installation asks
# for; "apply" writes everything else.
install -d /etc/sale-pranzo
printf 'PIN=%s\nADDR=:80\nDATA=/var/lib/sale-pranzo\n' "$pin" >/etc/sale-pranzo/env
chmod 600 /etc/sale-pranzo/env
/srv/github/v1.0.0/"$installer" apply >/root/apply.log 2>&1 || {
  cat /root/apply.log
  die "installation of v1.0.0"
}
for _ in $(seq 50); do
  get "$api/api/ping" >/dev/null 2>&1 && break
  sleep 0.2
done
same "installed version" v1.0.0 "$(version)"
# A dynamic user has an id in the range systemd keeps for them.
uid="$(awk '/^Uid:/ { print $2 }' "/proc/$(server_pid)/status")"
((uid >= 61184 && uid <= 65519)) || die "the server runs as user $uid, not as a dynamic one"
same "data folder" private/sale-pranzo "$(readlink /var/lib/sale-pranzo)"
# The protections of the unit are applied in this container: / is read only.
awk '$5 == "/" { print $6 }' "/proc/$(server_pid)/mountinfo" | grep '^ro' >/dev/null || die "the server is not sandboxed"
env_before="$(sha256sum /etc/sale-pranzo/env)"
pass "v1.0.0 installed, the server runs as a dynamic user with its data under /var/lib/private"

systemctl is-enabled -q sale-pranzo-update.timer || die "timer not enabled"
systemctl is-active -q sale-pranzo-update.path || die "path unit not active"
next="$(systemctl show sale-pranzo-update.timer -p NextElapseUSecRealtime --value)"
same "next run of the timer in Rome" 07:00:00 "$(TZ=Europe/Rome date -d "$next" +%H:%M:%S)"
wait_s=$(($(date -d "$next" +%s) - $(date +%s)))
((wait_s > 0 && wait_s <= 25 * 3600)) || die "next run of the timer is in $wait_s seconds"
pass "the timer runs next at $(TZ=Europe/Rome date -d "$next" '+%F %H:%M Europe/Rome') ($next)"

post "$api/api/serata" '{"name":"Cena","by":"trial","doc":{"t":{"t1":{"x":10}},"r":{},"ro":[]}}'
evening="$(get "$serata" | field 'json.dumps(d, sort_keys=True)')"
keeps_data() {
  same "$1: evenings" "$evening" "$(get "$serata" | field 'json.dumps(d, sort_keys=True)')"
  same "$1: access code and configuration" "$env_before" "$(sha256sum /etc/sale-pranzo/env)"
}

# A release signed with another key.
publish forged v1.1.0
pid="$(server_pid)"
if systemctl start sale-pranzo-update.service 2>/dev/null; then die "a forged release was installed"; fi
same "state after a wrong signature" failed "$(status state)"
journalctl --no-pager -u sale-pranzo-update.service | grep 'wrong signature' >/dev/null || die "the refusal is not about the signature"
same "server process" "$pid" "$(server_pid)"
same "version" v1.0.0 "$(version)"
keeps_data "wrong signature"
ask install
same "state of a forged release asked through the API" failed "$(field 'd["status"]["state"]' <<<"$answer")"
same "server process" "$pid" "$(server_pid)"
pass "a wrong signature is refused, by the timer and by request, and the server keeps running"

# Through the service of the timer. The old units get a mark: the new version
# must write its own.
publish v1.1.0 v1.1.0
echo '# left by v1.0.0' >>/etc/systemd/system/sale-pranzo.service
echo '# left by v1.0.0' >>/etc/systemd/system/sale-pranzo-update.timer
systemctl start sale-pranzo-update.service || die "update through the service of the timer"
same "state" updated "$(status state)"
same "version" v1.1.0 "$(version)"
same "written version" v1.1.0 "$(cat /usr/local/lib/sale-pranzo/version)"
! grep -q 'left by' /etc/systemd/system/sale-pranzo.service /etc/systemd/system/sale-pranzo-update.timer || die "the units were not renewed"
cmp -s /usr/local/lib/sale-pranzo/installer /srv/github/v1.1.0/"$installer" || die "the updater was not renewed"
systemctl is-active -q sale-pranzo-update.timer sale-pranzo-update.path || die "timer and path unit after the update"
keeps_data "update by the timer"
same "state file kept after the service ended" 644 "$(stat -c %a /run/sale-pranzo-update/stato.json)"
pass "update to v1.1.0 through the service of the timer: code, evenings kept, units renewed"

# Through the real HTTP API of the server, seen by the path unit through the
# link of the data folder.
publish v1.2.0 v1.2.0
systemctl disable --now sale-pranzo-update.timer 2>/dev/null
ask install
same "state seen by the server" updated "$(field 'd["status"]["state"]' <<<"$answer")"
same "version seen by the server" v1.2.0 "$(field 'd["version"]' <<<"$answer")"
[[ ! -e /var/lib/sale-pranzo/update-request ]] || die "the request was not removed"
keeps_data "update by request"
pass "update to v1.2.0 asked through the API: path unit and state file work with DynamicUser"
same "timer after the update" "disabled inactive" \
  "$(systemctl is-enabled sale-pranzo-update.timer || true) $(systemctl is-active sale-pranzo-update.timer || true)"
systemctl enable --now sale-pranzo-update.timer 2>/dev/null
pass "a timer turned off by hand stays off after an update"

ask check
same "second request" current "$(field 'd["status"]["state"]' <<<"$answer")"
systemctl is-active -q sale-pranzo-update.path || die "path unit after the second request"
pass "a second request is carried out too"

# A version whose server does not start.
publish v1.3.0 v1.3.0
echo '# of v1.2.0' >>/etc/systemd/system/sale-pranzo.service
started=$SECONDS
if systemctl start sale-pranzo-update.service 2>/dev/null; then die "the broken version was accepted"; fi
same "state after the rollback" failed "$(status state)"
[[ "$(status error)" == *"è tornata la v1.2.0"* ]] || die "rollback message: $(status error)"
journalctl --no-pager -u sale-pranzo | grep 'this server does not start' >/dev/null || die "the broken server never ran"
same "version" v1.2.0 "$(version)"
same "written version" v1.2.0 "$(cat /usr/local/lib/sale-pranzo/version)"
grep -q '^# of v1.2.0' /etc/systemd/system/sale-pranzo.service || die "the previous unit was not restored"
cmp -s /usr/local/lib/sale-pranzo/installer /srv/github/v1.2.0/"$installer" || die "the previous updater was not restored"
cmp -s /usr/local/bin/sale-pranzo-server /root/server-v1.2.0 || die "the previous server was not restored"
keeps_data "rollback"
post "$api/api/serata" '{"name":"Dopo","by":"trial","doc":{}}'
sleep 2
grep -q '"Dopo"' /var/lib/sale-pranzo/serate.json || die "the server cannot write the evenings after the rollback"
[[ ! -e /var/lib/sale-pranzo/serate.json.rotto ]] || die "the server found damaged evenings"
pass "a server that does not start: back to v1.2.0 with its evenings, in $((SECONDS - started))s"

systemctl start sale-pranzo-update.service || die "timer run on a marked version"
same "state" available "$(status state)"
same "version" v1.2.0 "$(version)"
pass "the timer skips the version that did not work"

install -m 755 /root/server-v1.3.0 /opt/trial/server-v1.3.0
ask install
same "state of the retry" updated "$(field 'd["status"]["state"]' <<<"$answer")"
same "version" v1.3.0 "$(version)"
keeps_data "retry on request"
pass "a request tries that version again"

# The command by hand.
sale-pranzo-update >/root/by-hand.log 2>&1 || die "sale-pranzo-update by hand: $(cat /root/by-hand.log)"
same "state after the command by hand" current "$(status state)"
pass "sale-pranzo-update works by hand"
