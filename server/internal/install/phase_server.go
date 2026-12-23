package install

import (
	"context"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/service"
)

// LocalPing è l'indirizzo con cui si controlla che il server risponda.
const LocalPing = "http://127.0.0.1/api/ping"

func serverPhase(ctx context.Context, d *Deps, s *state) error {
	st := d.UI.Start("Programma e configurazione")
	if err := service.Files(d.Root, s.server, s.pin); err != nil {
		st.Fail("")
		d.UI.Bullets(err.Error())
		return err
	}
	st.Done("/" + service.BinaryPath)

	st = d.UI.Start("Servizio " + service.Name)
	if err := service.Enable(ctx, d.Run); err != nil {
		st.Fail("")
		d.UI.Bullets(err.Error())
		return err
	}
	st.Done("avviato")

	st = d.UI.Start("Risposta del server")
	if err := d.Ping(ctx, LocalPing); err != nil {
		st.Fail("non risponde")
		d.UI.Bullets(err.Error(), "Controlla con: journalctl -u "+service.Name)
		return err
	}
	st.Done("ok")

	return dailyUpdate(ctx, d)
}

// dailyUpdate installs the automatic updates.
func dailyUpdate(ctx context.Context, d *Deps) error {
	st := d.UI.Start("Aggiornamento automatico")
	err := func() error {
		// The time zone of Rome, for the timer.
		if _, err := d.Run.Run(ctx, "apt-get", "install", "-y", "tzdata"); err != nil {
			return err
		}
		if err := updaterFiles(d); err != nil {
			return err
		}
		return service.EnableUpdates(ctx, d.Run)
	}()
	if err != nil {
		st.Fail("")
		d.UI.Bullets(err.Error())
		return err
	}
	st.Done("ogni giorno alle 7:00")
	return nil
}
