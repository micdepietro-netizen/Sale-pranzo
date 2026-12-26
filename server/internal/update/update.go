package update

import (
	"context"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/run"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/service"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/release"
)

const (
	applyTimeout    = 5 * time.Minute
	rollbackTimeout = 3 * time.Minute
)

// Releases finds and downloads releases; release.Client in production.
type Releases interface {
	Latest(ctx context.Context) (release.Release, error)
	Download(ctx context.Context, rel release.Release, arch, dir string) (string, error)
}

// Updater is everything an update talks to.
type Updater struct {
	Releases  Releases
	System    run.Runner
	Health    func(ctx context.Context, url, want string) error
	Root      string // root of the system, "/" in production
	Arch      string
	Version   string // of this program, used when the installed one is not written
	Requested bool   // asked by a person: a marked version is tried again

	chown func(f *os.File, uid, gid int) error
}

// Run checks for a new release and, with mode Install, installs it. Only one
// run at a time: another one waits for its turn.
func (u *Updater) Run(ctx context.Context, mode Mode) error {
	unlock, err := u.lock(ctx)
	if err != nil {
		return err
	}
	defer unlock()

	// Read after the lock: a run that had to wait must see what the other did.
	current := u.installed()
	latest := ""
	fail := func(message string, err error) error {
		u.report(Failed, current, latest, message)
		return err
	}
	u.report(Checking, current, latest, "")
	rel, err := u.Releases.Latest(ctx)
	if err != nil {
		return fail("Non riesco a leggere l’ultima versione da GitHub.", err)
	}
	latest = rel.Tag
	have, err := release.ParseVersion(current)
	if err != nil {
		return fail("La versione installata non è riconosciuta.", err)
	}
	// Never back to an older version.
	if !rel.Version.Newer(have) {
		u.report(Current, current, latest, "")
		return nil
	}
	if mode != Install {
		u.report(Available, current, latest, "")
		return nil
	}
	if !u.Requested && u.marked(rel.Tag) {
		log.Printf("%s did not work last time: not tried again until asked from the app", rel.Tag)
		u.report(Available, current, latest, "")
		return nil
	}
	u.report(Installing, current, latest, "")

	dir := filepath.Join(u.Root, workDir, "download")
	if err := os.RemoveAll(dir); err != nil {
		return fail("Non riesco a preparare lo scaricamento.", err)
	}
	if err := os.Mkdir(dir, 0o700); err != nil {
		return fail("Non riesco a preparare lo scaricamento.", err)
	}
	defer func() { _ = os.RemoveAll(dir) }()
	program, err := u.Releases.Download(ctx, rel, u.Arch, dir)
	if err != nil {
		return fail("Scaricamento o verifica della nuova versione non riusciti.", err)
	}

	// Stopped, the server writes its last changes to disk.
	if _, err := u.command(ctx, "systemctl", "stop", service.Name); err != nil {
		return fail("Non riesco a fermare il server.", errors.Join(err, u.restart(context.WithoutCancel(ctx))))
	}
	before, err := u.backup()
	if err != nil {
		return fail("Copia di sicurezza non riuscita: resta la versione di prima.", errors.Join(err, u.restart(context.WithoutCancel(ctx))))
	}
	if err := u.apply(ctx, program, rel.Tag); err != nil {
		log.Printf("update to %s failed, going back to %s: %v", rel.Tag, current, err)
		message := fmt.Sprintf("La %s non è partita: è tornata la %s.", rel.Tag, current)
		if back := u.rollback(ctx, before, current); back != nil {
			message = fmt.Sprintf("La %s non è partita e il ripristino della %s non è riuscito.", rel.Tag, current)
			err = errors.Join(err, back)
		}
		// Interrupted, by a shutdown for instance: the version may be good.
		if ctx.Err() == nil {
			if werr := replace(u.markPath(), []byte(rel.Tag+"\n"), 0o600); werr != nil {
				err = errors.Join(err, werr)
			}
		}
		return fail(message, err)
	}
	_ = os.Remove(u.markPath())
	u.report(Updated, rel.Tag, latest, "")
	return nil
}

// apply installs the downloaded version and waits for its server to answer.
func (u *Updater) apply(ctx context.Context, program, tag string) error {
	ctx, cancel := context.WithTimeout(ctx, applyTimeout)
	defer cancel()
	out, err := u.command(ctx, program, "apply")
	if len(out) > 0 {
		log.Printf("apply:\n%s", strings.TrimSpace(string(out)))
	}
	if err != nil {
		return err
	}
	return u.Health(ctx, LocalPing, tag)
}

// rollback puts the previous version and its evenings back and checks that its
// server answers. It runs to the end even when ctx is already cancelled.
func (u *Updater) rollback(ctx context.Context, before []saved, version string) error {
	ctx, cancel := context.WithTimeout(context.WithoutCancel(ctx), rollbackTimeout)
	defer cancel()
	_, stopErr := u.command(ctx, "systemctl", "stop", service.Name)
	restoreErr := u.restore(before)
	_, reloadErr := u.command(ctx, "systemctl", "daemon-reload")
	// The timer and the path unit take the restored definitions.
	_, _ = u.command(ctx, "systemctl", "try-restart", service.UpdateName+".timer", service.UpdateName+".path")
	if err := errors.Join(restoreErr, reloadErr, u.restart(ctx), u.Health(ctx, LocalPing, version)); err != nil {
		return errors.Join(err, stopErr)
	}
	return nil
}

// restart starts the server, also after it failed too many times.
func (u *Updater) restart(ctx context.Context) error {
	_, _ = u.command(ctx, "systemctl", "reset-failed", service.Name)
	_, err := u.command(ctx, "systemctl", "restart", service.Name)
	return err
}

func (u *Updater) command(ctx context.Context, name string, args ...string) ([]byte, error) {
	return u.System.Run(ctx, name, args...)
}

// lock waits for the only turn to update.
func (u *Updater) lock(ctx context.Context) (func(), error) {
	dir := filepath.Join(u.Root, workDir)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return nil, err
	}
	if err := os.Chmod(dir, 0o700); err != nil {
		return nil, err
	}
	f, err := os.OpenFile(filepath.Join(dir, "lock"), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return nil, err
	}
	for {
		err := syscall.Flock(int(f.Fd()), syscall.LOCK_EX|syscall.LOCK_NB)
		if err == nil {
			return func() { _ = f.Close() }, nil // closing releases the lock
		}
		if !errors.Is(err, syscall.EWOULDBLOCK) {
			_ = f.Close()
			return nil, err
		}
		select {
		case <-ctx.Done():
			_ = f.Close()
			return nil, fmt.Errorf("another update is running: %w", ctx.Err())
		case <-time.After(100 * time.Millisecond):
		}
	}
}

// installed is the version written by the last installation.
func (u *Updater) installed() string {
	b, err := os.ReadFile(filepath.Join(u.Root, service.VersionPath))
	if v := strings.TrimSpace(string(b)); err == nil && v != "" {
		return v
	}
	return u.Version
}

func (u *Updater) markPath() string { return filepath.Join(u.Root, workDir, "skip") }

// marked says whether this version already failed here.
func (u *Updater) marked(tag string) bool {
	b, err := os.ReadFile(u.markPath())
	return err == nil && strings.TrimSpace(string(b)) == tag
}

// report writes the state. An update goes on even if it cannot be written.
func (u *Updater) report(state State, version, latest, message string) {
	log.Printf("%s (installed %s, latest %s) %s", state, version, latest, message)
	s := Status{State: state, Version: version, Latest: latest, Error: message, At: time.Now().UnixMilli()}
	if err := writeStatus(filepath.Join(u.Root, StatusPath), s); err != nil {
		log.Printf("state not written: %v", err)
	}
}
