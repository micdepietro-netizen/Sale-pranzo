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
	return nil
}
