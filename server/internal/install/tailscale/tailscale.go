// Package tailscale installa Tailscale dal repository ufficiale e collega
// il server alla rete Tailscale dell'operatore.
package tailscale

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/run"
)

// Hostname è il nome con cui il server compare nella rete Tailscale.
const Hostname = "sale-pranzo"

// RepoBase è l'indirizzo del repository ufficiale per Debian.
var RepoBase = "https://pkgs.tailscale.com/stable/debian/"

const (
	keyringPath  = "usr/share/keyrings/tailscale-archive-keyring.gpg"
	sourcesPath  = "etc/apt/sources.list.d/tailscale.list"
	defaultsPath = "etc/default/tailscaled"
)

// Get scarica un file. Viene sostituita nei test.
type Get func(ctx context.Context, url string) ([]byte, error)

// HTTPGet scarica con il client HTTP standard.
func HTTPGet(ctx context.Context, url string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, 60*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return nil, err
	}
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("%s: risposta %s", url, res.Status)
	}
	return io.ReadAll(res.Body)
}

func write(root, rel string, data []byte, mode os.FileMode) error {
	p := filepath.Join(root, rel)
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		return err
	}
	return os.WriteFile(p, data, mode)
}

// AddRepo aggiunge il repository di Tailscale per la versione di Debian indicata.
func AddRepo(ctx context.Context, get Get, root, codename string) error {
	key, err := get(ctx, RepoBase+codename+".noarmor.gpg")
	if err != nil {
		return err
	}
	list, err := get(ctx, RepoBase+codename+".tailscale-keyring.list")
	if err != nil {
		return err
	}
	if !strings.Contains(string(list), "pkgs.tailscale.com") {
		return errors.New("elenco del repository Tailscale non valido")
	}
	if err := write(root, keyringPath, key, 0o644); err != nil {
		return err
	}
	return write(root, sourcesPath, list, 0o644)
}

// Install installa il pacchetto tailscale.
func Install(ctx context.Context, r run.Runner) error {
	if _, err := r.Run(ctx, "apt-get", "update"); err != nil {
		return err
	}
	_, err := r.Run(ctx, "apt-get", "install", "-y", "tailscale")
	return err
}

// UseUserspace configura tailscaled per funzionare senza /dev/net/tun.
func UseUserspace(root string) error {
	return write(root, defaultsPath, []byte("PORT=\"41641\"\nFLAGS=\"--tun=userspace-networking\"\n"), 0o644)
}

// Start abilita e avvia il servizio tailscaled.
func Start(ctx context.Context, r run.Runner) error {
	if _, err := r.Run(ctx, "systemctl", "enable", "tailscaled"); err != nil {
		return err
	}
	_, err := r.Run(ctx, "systemctl", "restart", "tailscaled")
	return err
}

// LoggedIn dice se il server è già collegato alla rete Tailscale.
func LoggedIn(ctx context.Context, r run.Runner) bool {
	out, err := r.Run(ctx, "tailscale", "status", "--json")
	if err != nil {
		return false
	}
	var st struct{ BackendState string }
	return json.Unmarshal(out, &st) == nil && st.BackendState == "Running"
}

var loginURL = regexp.MustCompile(`https://login\.tailscale\.com/\S+`)

// LoginURL trova il link di accesso in una riga di output di "tailscale up".
func LoginURL(line string) string { return loginURL.FindString(line) }

// Up collega il server alla rete Tailscale. Se serve l'accesso, onURL riceve
// il link da aprire; la funzione ritorna quando l'operatore ha fatto il login.
func Up(ctx context.Context, r run.Runner, onURL func(string)) error {
	shown := false
	return r.Stream(ctx, func(line string) {
		if u := LoginURL(line); u != "" && !shown {
			shown = true
			onURL(u)
		}
	}, "tailscale", "up", "--hostname="+Hostname, "--accept-dns=false")
}

// ErrNoIP indica che Tailscale non ha ancora un indirizzo.
var ErrNoIP = errors.New("tailscale non ha restituito un indirizzo IPv4")

// IP restituisce l'indirizzo IPv4 del server nella rete Tailscale.
func IP(ctx context.Context, r run.Runner) (string, error) {
	out, err := r.Run(ctx, "tailscale", "ip", "-4")
	if err != nil {
		return "", err
	}
	for _, f := range strings.Fields(string(out)) {
		if ip := net.ParseIP(f); ip != nil && ip.To4() != nil {
			return f, nil
		}
	}
	return "", ErrNoIP
}
