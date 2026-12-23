// Package osinfo legge le informazioni del sistema che servono all'installer.
package osinfo

import (
	"bufio"
	"errors"
	"io"
	"io/fs"
	"os"
	"strings"
)

// Release sono i dati di /etc/os-release.
type Release struct {
	ID       string // es. "debian"
	IDLike   string // es. "debian" per le derivate
	Version  string // es. "13"
	Codename string // es. "trixie"
	Pretty   string // es. "Debian GNU/Linux 13 (trixie)"
}

// ErrNoCodename indica un sistema di cui non si conosce il nome in codice,
// che serve per scegliere il repository di Tailscale.
var ErrNoCodename = errors.New("nome in codice del sistema non trovato in os-release")

// ParseRelease legge il formato di /etc/os-release.
func ParseRelease(r io.Reader) (Release, error) {
	v := map[string]string{}
	sc := bufio.NewScanner(r)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		k, val, ok := strings.Cut(line, "=")
		if !ok {
			continue
		}
		v[k] = strings.Trim(val, `"'`)
	}
	if err := sc.Err(); err != nil {
		return Release{}, err
	}
	rel := Release{ID: v["ID"], IDLike: v["ID_LIKE"], Version: v["VERSION_ID"], Pretty: v["PRETTY_NAME"]}
	rel.Codename = v["VERSION_CODENAME"]
	if rel.Codename == "" {
		rel.Codename = v["DEBIAN_CODENAME"]
	}
	if rel.Codename == "" {
		return rel, ErrNoCodename
	}
	return rel, nil
}

// ReadRelease legge /etc/os-release dal file system indicato.
func ReadRelease(fsys fs.FS) (Release, error) {
	f, err := fsys.Open("etc/os-release")
	if err != nil {
		return Release{}, err
	}
	defer func() { _ = f.Close() }()
	return ParseRelease(f)
}

// IsDebian dice se il sistema è Debian.
func (r Release) IsDebian() bool { return r.ID == "debian" }

// HasTun dice se il dispositivo /dev/net/tun esiste. In un container LXC
// manca finché non viene abilitato nella configurazione del container.
func HasTun(fsys fs.FS) bool {
	st, err := fs.Stat(fsys, "dev/net/tun")
	return err == nil && st.Mode()&fs.ModeCharDevice != 0
}

// Root è il file system del sistema.
func Root() fs.FS { return os.DirFS("/") }
