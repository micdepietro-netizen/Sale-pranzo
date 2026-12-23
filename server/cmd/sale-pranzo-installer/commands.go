package main

import (
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/run"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/service"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/release"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/update"
)

// Set only at build time, with -ldflags -X, for the update trial of the CI:
// the published installer has no way to change them. releaseCert is a PEM
// certificate in base64. Empty means the real repository and key.
var releaseAPI, releaseCert string

// updateTimeout bounds a whole update, waiting for another one included.
const updateTimeout = 15 * time.Minute

type commands struct {
	install func(ctx context.Context) error
	apply   func(ctx context.Context) error
	update  func(ctx context.Context, requested bool) error
}

// dispatch runs the command named by the arguments; argv[0] is the program.
func dispatch(ctx context.Context, argv []string, c commands) error {
	args := strings.Join(argv[1:], " ")
	byHand := filepath.Base(argv[0]) == service.UpdateName
	switch {
	case args == "update" || args == "" && byHand:
		return c.update(ctx, false)
	case args == "":
		return c.install(ctx)
	case args == "update --request":
		return c.update(ctx, true)
	case args == "apply":
		return c.apply(ctx)
	}
	return fmt.Errorf("comando sconosciuto: %s\ncomandi: (nessuno) installa; update; update --request; apply", args)
}

// self reads the program that is running.
func self() ([]byte, error) {
	p, err := os.Executable()
	if err != nil {
		return nil, err
	}
	return os.ReadFile(p)
}

func newUpdater() (*update.Updater, error) {
	api, cert := release.DefaultAPI, release.EmbeddedCert
	if releaseAPI != "" {
		api = releaseAPI
	}
	if releaseCert != "" {
		b, err := base64.StdEncoding.DecodeString(releaseCert)
		if err != nil {
			return nil, fmt.Errorf("release certificate: %w", err)
		}
		cert = b
	}
	return &update.Updater{
		Releases: &release.Client{API: api, Cert: cert},
		System:   run.Exec{Env: []string{"DEBIAN_FRONTEND=noninteractive"}},
		Health:   update.HTTPHealth,
		Root:     "/",
		Arch:     runtime.GOARCH,
		Version:  version,
	}, nil
}

// runUpdate runs the daily update, or with requested what the app asked for.
func runUpdate(ctx context.Context, u *update.Updater, euid int, requested bool) error {
	if euid != 0 {
		return errors.New("serve root")
	}
	mode := update.Install
	if requested {
		// Taken before the work starts, so a new request is seen again.
		asked, ok, err := update.TakeRequest(u.Root)
		if err != nil {
			return err
		}
		if !ok {
			log.Print("no request")
			return nil
		}
		mode = asked
		u.Requested = true
	}
	ctx, cancel := context.WithTimeout(ctx, updateTimeout)
	defer cancel()
	return u.Run(ctx, mode)
}
