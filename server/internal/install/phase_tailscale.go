package install

import (
	"context"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/tailscale"
)

func tailscalePhase(ctx context.Context, d *Deps, s *state) error {
	step := func(label string, f func() error) error {
		st := d.UI.Start(label)
		if err := f(); err != nil {
			st.Fail("")
			d.UI.Bullets(err.Error())
			return err
		}
		st.Done("")
		return nil
	}
	if err := step("Certificati di sistema", func() error {
		if _, err := d.Run.Run(ctx, "apt-get", "update"); err != nil {
			return err
		}
		_, err := d.Run.Run(ctx, "apt-get", "install", "-y", "ca-certificates")
		return err
	}); err != nil {
		return err
	}
	if err := step("Repository Tailscale", func() error { return tailscale.AddRepo(ctx, d.Get, d.Root, s.codename) }); err != nil {
		return err
	}
	if err := step("Pacchetto tailscale", func() error { return tailscale.Install(ctx, d.Run) }); err != nil {
		return err
	}
	if s.userspace {
		if err := step("Modalità userspace", func() error { return tailscale.UseUserspace(d.Root) }); err != nil {
			return err
		}
	}
	if err := step("Servizio tailscaled", func() error { return tailscale.Start(ctx, d.Run) }); err != nil {
		return err
	}

	st := d.UI.Start("Login Tailscale")
	if tailscale.LoggedIn(ctx, d.Run) {
		st.Done("già collegato")
	} else {
		err := tailscale.Up(ctx, d.Run, func(url string) {
			d.UI.Box("Login Tailscale", "Apri il link nel browser", url, "Accedi con il tuo account Tailscale", "L'installazione riparte da sola")
		})
		if err != nil {
			st.Fail("")
			d.UI.Bullets(err.Error())
			return err
		}
		st.Done("collegato")
	}

	st = d.UI.Start("Indirizzo Tailscale")
	ip, err := tailscale.IP(ctx, d.Run)
	if err != nil {
		st.Fail("")
		d.UI.Bullets(err.Error())
		return err
	}
	s.ip = ip
	st.Done(ip)
	return nil
}
