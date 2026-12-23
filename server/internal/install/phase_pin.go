package install

import (
	"context"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/access"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/prompt"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/service"
)

func accessCode(_ context.Context, d *Deps, s *state) error {
	if d.PinEnv != "" {
		st := d.UI.Start("Codice da SALE_PRANZO_PIN")
		if !access.ValidPin(d.PinEnv) {
			st.Fail("servono 6 cifre")
			return access.ErrBadPin
		}
		s.pin = d.PinEnv
		st.Done("")
		return nil
	}
	if old, ok := service.CurrentPin(d.Root); ok {
		d.UI.Bullets("C'è già un codice impostato")
		if prompt.YesNo(d.In, d.Out, "Tenere il codice attuale?", true) {
			s.pin = old
			d.UI.Start("Codice di accesso").Done("quello attuale")
			return nil
		}
	}
	d.UI.Bullets("Serve ai dispositivi per collegarsi", "6 cifre, da comunicare solo a chi usa l'app")
	pin, err := prompt.Pin(d.In, d.Out, d.Echo)
	st := d.UI.Start("Codice di accesso")
	if err != nil {
		st.Fail(err.Error())
		return err
	}
	s.pin = pin
	st.Done("impostato")
	return nil
}
