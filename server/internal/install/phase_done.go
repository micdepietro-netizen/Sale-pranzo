package install

import (
	"context"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/service"
)

func done(_ context.Context, d *Deps, s *state) error {
	d.UI.Start("Installazione completata").Done("")
	d.UI.Box("Simulatore pronto",
		"Indirizzo: http://"+s.ip,
		"Dal telefono, con Tailscale attivo, apri l'indirizzo",
		"Scarica l'APK e installalo",
		"Nella configurazione dell'app: IP "+s.ip+" e il codice di 6 cifre",
		"Aggiornamenti: ogni giorno alle 7:00 (ora di Roma)",
		"Aggiorna a mano: "+service.UpdateName,
		"Dati: /"+service.DataDir,
		"Registro: journalctl -u "+service.Name,
	)
	return nil
}
