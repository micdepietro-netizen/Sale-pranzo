package install

import (
	"context"
	"errors"
	"fmt"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/osinfo"
)

// TunHelp sono le istruzioni per abilitare /dev/net/tun in un LXC di Proxmox.
var TunHelp = []string{
	"Sul Proxmox, file /etc/pve/lxc/<ID>.conf, aggiungi:",
	"  lxc.cgroup2.devices.allow: c 10:200 rwm",
	"  lxc.mount.entry: /dev/net/tun dev/net/tun none bind,create=file",
	"Riavvia il container e rilancia l'installer",
	"Senza: Tailscale funziona lo stesso, in modalità userspace",
}

func checks(_ context.Context, d *Deps, s *state) error {
	st := d.UI.Start("Utente root")
	if d.Euid != 0 {
		st.Fail("serve root")
		d.UI.Bullets("Rilancia con: sudo " + "./sale-pranzo-installer")
		return errors.New("non è root")
	}
	st.Done("")

	st = d.UI.Start("Sistema Debian")
	rel, err := osinfo.ReadRelease(d.FS)
	if err != nil || !rel.IsDebian() {
		st.Fail("serve Debian")
		if err == nil {
			err = fmt.Errorf("sistema non supportato: %s", rel.Pretty)
		}
		return err
	}
	st.Done(fmt.Sprintf("%s · %s", rel.Pretty, d.Arch))
	s.codename = rel.Codename

	st = d.UI.Start("Dispositivo /dev/net/tun")
	if osinfo.HasTun(d.FS) {
		st.Done("presente")
	} else {
		s.userspace = true
		st.Warn("assente: Tailscale in modalità userspace")
		d.UI.Bullets(TunHelp...)
	}

	st = d.UI.Start("Server incluso nell'installer")
	bin, err := d.Server()
	if err != nil {
		st.Fail("mancante")
		return err
	}
	s.server = bin
	st.Done(fmt.Sprintf("%.1f MB", float64(len(bin))/1e6))
	return nil
}
