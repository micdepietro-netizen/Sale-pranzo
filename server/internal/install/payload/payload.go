// Package payload contiene il programma del server incluso nell'installer.
package payload

import (
	"embed"
	"errors"
	"io/fs"
)

// ServerName è il nome del file del server tra i file inclusi.
const ServerName = "sale-pranzo-server"

//go:embed assets
var embedded embed.FS

// Files sono i file inclusi nell'installer.
var Files fs.FS = embedded

// ErrMissing indica un installer compilato senza il server dentro.
var ErrMissing = errors.New("questo installer non contiene il server: usa quello pubblicato nelle release")

// Server restituisce il programma del server.
func Server() ([]byte, error) {
	b, err := fs.ReadFile(Files, "assets/"+ServerName)
	if err != nil || len(b) == 0 {
		return nil, ErrMissing
	}
	return b, nil
}
