// Package update updates an installed server to the latest signed release and
// goes back to the previous one when the new server does not answer.
package update

import (
	"encoding/json"
	"io"
	"os"
	"path/filepath"
)

// State is what the updater is doing, or how it ended.
type State string

const (
	Checking   State = "checking"
	Current    State = "current"
	Available  State = "available"
	Installing State = "installing"
	Updated    State = "updated"
	Failed     State = "failed"
)

// Mode is what an update run is asked to do.
type Mode string

const (
	Check   Mode = "check"
	Install Mode = "install"
)

const (
	// RequestName is the file, in the data folder of the server, where the
	// server leaves a request.
	RequestName = "update-request"
	// StatusPath is where the updater writes its state, relative to the root.
	StatusPath = "run/sale-pranzo-update/stato.json"

	// workDir keeps the lock, the copies of the previous version and the
	// version not to try again. Only root may read it.
	workDir = "var/lib/sale-pranzo-update"
)

// Status is the content of the state file.
type Status struct {
	State   State  `json:"state"`
	Version string `json:"version"` // installed
	Latest  string `json:"latest"`
	Error   string `json:"error"` // shown to the person, in Italian
	At      int64  `json:"at"`    // Unix milliseconds
}

// ReadStatus reads the state file.
func ReadStatus(path string) (Status, error) {
	f, err := os.Open(path)
	if err != nil {
		return Status{}, err
	}
	defer func() { _ = f.Close() }()
	var s Status
	err = json.NewDecoder(io.LimitReader(f, 64<<10)).Decode(&s)
	return s, err
}

// writeStatus replaces the state file atomically, readable by everyone: the
// server, which has no rights, reads it.
func writeStatus(path string, s Status) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	if err := os.Chmod(dir, 0o755); err != nil {
		return err
	}
	b, err := json.Marshal(s)
	if err != nil {
		return err
	}
	return replace(path, b, 0o644)
}

// replace writes a file through a new one renamed over it, so a running
// program is never written into and a link in its place is not followed.
func replace(path string, b []byte, mode os.FileMode) error {
	f, err := os.CreateTemp(filepath.Dir(path), ".new-*")
	if err != nil {
		return err
	}
	defer func() {
		_ = f.Close()
		_ = os.Remove(f.Name()) // nothing left to remove after the rename
	}()
	if _, err := f.Write(b); err != nil {
		return err
	}
	if err := f.Chmod(mode); err != nil {
		return err
	}
	return os.Rename(f.Name(), path)
}
