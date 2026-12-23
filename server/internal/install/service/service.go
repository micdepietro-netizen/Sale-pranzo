// Package service installa il server come servizio di sistema (systemd).
package service

import (
	"bufio"
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/run"
)

// Name è il nome del servizio.
const Name = "sale-pranzo"

// Percorsi, relativi alla radice del sistema.
const (
	BinaryPath = "usr/local/bin/sale-pranzo-server"
	EnvPath    = "etc/sale-pranzo/env"
	UnitPath   = "etc/systemd/system/sale-pranzo.service"
	DataDir    = "var/lib/sale-pranzo"
)

// Unit è il file del servizio systemd, con le protezioni del sistema attive.
const Unit = `[Unit]
Description=Simulatore sale da pranzo
After=network-online.target tailscaled.service
Wants=network-online.target

[Service]
EnvironmentFile=/etc/sale-pranzo/env
ExecStart=/usr/local/bin/sale-pranzo-server
Restart=always
RestartSec=3
DynamicUser=yes
StateDirectory=sale-pranzo
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
NoNewPrivileges=yes
ProtectSystem=strict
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

[Install]
WantedBy=multi-user.target
`

// Env è il contenuto del file di configurazione del servizio.
func Env(pin string) string {
	return fmt.Sprintf("PIN=%s\nADDR=:80\nDATA=/%s\n", pin, DataDir)
}

// CurrentPin legge il codice dalla configurazione già installata, se c'è.
func CurrentPin(root string) (string, bool) {
	f, err := os.Open(filepath.Join(root, EnvPath))
	if err != nil {
		return "", false
	}
	defer func() { _ = f.Close() }()
	sc := bufio.NewScanner(f)
	for sc.Scan() {
		if v, ok := strings.CutPrefix(sc.Text(), "PIN="); ok && v != "" {
			return v, true
		}
	}
	return "", false
}

func write(root, rel string, data []byte, mode os.FileMode) error {
	p := filepath.Join(root, rel)
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return err
	}
	tmp := p + ".new"
	if err := os.WriteFile(tmp, data, mode); err != nil {
		return err
	}
	if err := os.Chmod(tmp, mode); err != nil {
		return err
	}
	return os.Rename(tmp, p)
}

// Files scrive il programma del server, la configurazione (leggibile solo
// da root, perché contiene il codice) e il file del servizio.
func Files(root string, binary []byte, pin string) error {
	if err := write(root, BinaryPath, binary, 0o755); err != nil {
		return err
	}
	if err := write(root, EnvPath, []byte(Env(pin)), 0o600); err != nil {
		return err
	}
	return write(root, UnitPath, []byte(Unit), 0o644)
}

// Enable ricarica systemd, abilita il servizio e lo (ri)avvia.
func Enable(ctx context.Context, r run.Runner) error {
	for _, args := range [][]string{{"daemon-reload"}, {"enable", Name}, {"restart", Name}} {
		if _, err := r.Run(ctx, "systemctl", args...); err != nil {
			return err
		}
	}
	return nil
}
