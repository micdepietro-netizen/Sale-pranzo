package service

import (
	"context"
	"os"
	"path/filepath"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/run"
)

// Only protections the server unit already uses, so they are known to work in
// the container, and none that stops the updater from writing the system.
const updateProtections = `NoNewPrivileges=yes
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictNamespaces=yes
LockPersonality=yes
MemoryDenyWriteExecute=yes
RestrictRealtime=yes
SystemCallArchitectures=native
`

// The state folder is kept between runs, so the server can still read the
// state after the updater has ended. The time limit is above what the updater
// gives itself, so it can go back to the previous version before being killed.
const updateService = `Type=oneshot
RuntimeDirectory=sale-pranzo-update
RuntimeDirectoryMode=0755
RuntimeDirectoryPreserve=yes
TimeoutStartSec=20min
` + updateProtections

const dailyUnit = `[Unit]
Description=Aggiornamento del simulatore sale
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=/usr/local/lib/sale-pranzo/installer update
` + updateService

// No start limit: hitting it would stop the path unit until a reboot.
const requestUnit = `[Unit]
Description=Aggiornamento del simulatore sale chiesto dall'app
After=network-online.target
Wants=network-online.target
StartLimitIntervalSec=0

[Service]
ExecStart=/usr/local/lib/sale-pranzo/installer update --request
` + updateService

// Not persistent: a container that was off at 7:00 waits for the next day.
const timerUnit = `[Unit]
Description=Aggiornamento del simulatore sale alle 7:00 di Roma

[Timer]
OnCalendar=*-*-* 07:00:00 Europe/Rome
Persistent=false
Unit=sale-pranzo-update.service

[Install]
WantedBy=timers.target
`

const watchUnit = `[Unit]
Description=Richieste di aggiornamento del simulatore sale

[Path]
PathExists=/var/lib/sale-pranzo/update-request
Unit=sale-pranzo-update-request.service

[Install]
WantedBy=multi-user.target
`

// UpdateUnits are the systemd units of the automatic updates, by path.
func UpdateUnits() map[string]string {
	return map[string]string{
		UpdateServicePath:  dailyUnit,
		RequestServicePath: requestUnit,
		TimerPath:          timerUnit,
		WatchPath:          watchUnit,
	}
}

// UpdateFiles writes what the automatic updates need: the copy of the
// installer, the command to run it by hand, the units and the installed
// version. Every file is replaced by rename, so a running updater is never
// written into.
func UpdateFiles(root string, installer []byte, version string) error {
	if err := write(root, ProgramPath, installer, 0o755); err != nil {
		return err
	}
	if err := link(root); err != nil {
		return err
	}
	for path, unit := range UpdateUnits() {
		if err := write(root, path, []byte(unit), 0o644); err != nil {
			return err
		}
	}
	return write(root, VersionPath, []byte(version+"\n"), 0o644)
}

// link makes the command to run an update by hand.
func link(root string) error {
	p := filepath.Join(root, LinkPath)
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return err
	}
	tmp := p + ".new"
	_ = os.Remove(tmp) // left by an interrupted installation
	if err := os.Symlink("/"+ProgramPath, tmp); err != nil {
		return err
	}
	return os.Rename(tmp, p)
}

// EnableUpdates turns on the daily timer and the request watcher.
func EnableUpdates(ctx context.Context, r run.Runner) error {
	units := []string{UpdateName + ".timer", UpdateName + ".path"}
	for _, args := range [][]string{{"daemon-reload"}, append([]string{"enable"}, units...), append([]string{"restart"}, units...)} {
		if _, err := r.Run(ctx, "systemctl", args...); err != nil {
			return err
		}
	}
	return nil
}

// RestartUpdates makes a running timer and request watcher take their new
// definitions. It enables and starts nothing.
func RestartUpdates(ctx context.Context, r run.Runner) error {
	for _, args := range [][]string{{"daemon-reload"}, {"try-restart", UpdateName + ".timer", UpdateName + ".path"}} {
		if _, err := r.Run(ctx, "systemctl", args...); err != nil {
			return err
		}
	}
	return nil
}
