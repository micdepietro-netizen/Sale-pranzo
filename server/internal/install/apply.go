package install

import (
	"context"
	"errors"
	"os"
	"path/filepath"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/service"
)

// Apply puts this version in place of the installed one: server, units and
// copy of the installer. It asks nothing, keeps the access code and leaves
// Tailscale as it is. The updater runs it and then checks the server.
// Timer and request watcher stay enabled or disabled as the person left them:
// they are enabled only when this version is the first with updates here.
func Apply(ctx context.Context, d Deps) error {
	step := func(label string, f func() error) error {
		st := d.UI.Start(label)
		if err := f(); err != nil {
			st.Fail("")
			d.UI.Bullets(err.Error())
			return errors.Join(ErrStopped, err)
		}
		st.Done("")
		return nil
	}
	var server []byte
	var pin string
	var updating bool // the automatic updates were installed before
	if err := step("Controlli", func() (err error) {
		if d.Euid != 0 {
			return errors.New("serve root")
		}
		var ok bool
		if pin, ok = service.CurrentPin(d.Root); !ok {
			return errors.New("qui non c'è un'installazione da aggiornare")
		}
		_, stat := os.Stat(filepath.Join(d.Root, service.TimerPath))
		updating = stat == nil
		server, err = d.Server()
		return err
	}); err != nil {
		return err
	}
	if err := step("Programma e configurazione", func() error {
		if err := service.Files(d.Root, server, pin); err != nil {
			return err
		}
		return updaterFiles(&d)
	}); err != nil {
		return err
	}
	return step("Servizi", func() error {
		if err := service.Enable(ctx, d.Run); err != nil {
			return err
		}
		if updating {
			return service.RestartUpdates(ctx, d.Run)
		}
		return service.EnableUpdates(ctx, d.Run)
	})
}

// updaterFiles installs this program as the updater.
func updaterFiles(d *Deps) error {
	self, err := d.Self()
	if err != nil {
		return err
	}
	return service.UpdateFiles(d.Root, self, d.Version)
}
