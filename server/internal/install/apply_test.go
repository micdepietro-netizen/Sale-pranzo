package install

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/service"
)

func apply(h *harness) error { return Apply(context.Background(), h.deps) }

func (h *harness) read(rel string) string {
	b, _ := os.ReadFile(filepath.Join(h.root, rel))
	return string(b)
}

func installed(t *testing.T) *harness {
	t.Helper()
	h := newHarness(t, "")
	if err := service.Files(h.root, []byte("OLD"), "135790"); err != nil {
		t.Fatal(err)
	}
	return h
}

func TestApplyKeepsTheCodeAndAsksNothing(t *testing.T) {
	h := installed(t)
	h.deps.PinEnv = "000000" // must be ignored: the code stays as it is
	h.deps.In = nil          // any question would panic
	h.deps.Get = nil
	if err := apply(h); err != nil {
		t.Fatal(err)
	}
	if pin, _ := service.CurrentPin(h.root); pin != "135790" {
		t.Fatalf("pin %q", pin)
	}
	for rel, want := range map[string]string{service.BinaryPath: "SERVER", service.ProgramPath: "INSTALLER", service.VersionPath: "1.0.0\n"} {
		if got := h.read(rel); got != want {
			t.Errorf("%s: %q", rel, got)
		}
	}
	want := []string{
		"systemctl daemon-reload", "systemctl enable sale-pranzo", "systemctl restart sale-pranzo",
		"systemctl daemon-reload", "systemctl enable sale-pranzo-update.timer sale-pranzo-update.path",
		"systemctl restart sale-pranzo-update.timer sale-pranzo-update.path",
	}
	if got := strings.Join(h.sys.calls, "|"); got != strings.Join(want, "|") {
		t.Fatalf("only the server and its updates, no Tailscale or apt: %s", got)
	}
}

func TestApplyFailures(t *testing.T) {
	boom := errors.New("boom")
	for name, breakIt := range map[string]func(h *harness){
		"not root":       func(h *harness) { h.deps.Euid = 1000 },
		"not installed":  func(h *harness) { _ = os.Remove(filepath.Join(h.root, service.EnvPath)) },
		"no server":      func(h *harness) { h.deps.Server = func() ([]byte, error) { return nil, boom } },
		"no own program": func(h *harness) { h.deps.Self = func() ([]byte, error) { return nil, boom } },
		"server file":    func(h *harness) { _ = os.MkdirAll(filepath.Join(h.root, service.BinaryPath+".new"), 0o755) },
		"installer copy": func(h *harness) { _ = os.MkdirAll(filepath.Join(h.root, service.ProgramPath, "x"), 0o755) },
		"server service": func(h *harness) { h.sys.fail["systemctl restart sale-pranzo"] = boom },
		"update timer": func(h *harness) {
			h.sys.fail["systemctl restart sale-pranzo-update.timer sale-pranzo-update.path"] = boom
		},
	} {
		h := installed(t)
		breakIt(h)
		if err := apply(h); err == nil {
			t.Errorf("%s: expected an error", name)
		}
	}
}

func TestInstallSetsUpTheDailyUpdate(t *testing.T) {
	h := newHarness(t, "123456\n123456\n")
	if err := h.run(t); err != nil {
		t.Fatal(err)
	}
	for _, c := range []string{"apt-get install -y tzdata", "systemctl enable sale-pranzo-update.timer sale-pranzo-update.path", "systemctl restart sale-pranzo-update.timer sale-pranzo-update.path"} {
		if !h.sys.ran(c) {
			t.Errorf("did not run %q", c)
		}
	}
	if h.read(service.ProgramPath) != "INSTALLER" || h.read(service.VersionPath) != "1.0.0\n" || h.read(service.TimerPath) == "" {
		t.Fatal("updater not installed")
	}
	h.has(t, "Aggiornamento automatico · ogni giorno alle 7:00", "sale-pranzo-update")
}

func TestUpdateSetupFailuresStopTheInstall(t *testing.T) {
	boom := errors.New("boom")
	for name, breakIt := range map[string]func(h *harness){
		"tzdata":  func(h *harness) { h.sys.fail["apt-get install -y tzdata"] = boom },
		"program": func(h *harness) { h.deps.Self = func() ([]byte, error) { return nil, boom } },
		"timer": func(h *harness) {
			h.sys.fail["systemctl enable sale-pranzo-update.timer sale-pranzo-update.path"] = boom
		},
	} {
		h := newHarness(t, "123456\n123456\n")
		breakIt(h)
		if err := h.run(t); !errors.Is(err, boom) {
			t.Errorf("%s: got %v", name, err)
		}
		h.has(t, "Installazione interrotta: Server")
	}
}

// Whoever turned the timer off, or the button, must find it still off after an
// update: a version installed before is left enabled or disabled as it was.
func TestApplyDoesNotTurnTheUpdatesBackOn(t *testing.T) {
	h := installed(t)
	if err := service.UpdateFiles(h.root, []byte("OLD"), "0.9.0"); err != nil {
		t.Fatal(err)
	}
	if err := apply(h); err != nil {
		t.Fatal(err)
	}
	want := []string{
		"systemctl daemon-reload", "systemctl enable sale-pranzo", "systemctl restart sale-pranzo",
		"systemctl daemon-reload", "systemctl try-restart sale-pranzo-update.timer sale-pranzo-update.path",
	}
	if got := strings.Join(h.sys.calls, "|"); got != strings.Join(want, "|") {
		t.Fatalf("the updates must not be enabled or started: %s", got)
	}
	if h.read(service.ProgramPath) != "INSTALLER" {
		t.Fatal("updater not replaced")
	}
}

func TestApplyFailsWhenTheUpdateUnitsDoNotRestart(t *testing.T) {
	boom := errors.New("boom")
	for _, c := range []string{"systemctl daemon-reload", "systemctl try-restart sale-pranzo-update.timer sale-pranzo-update.path"} {
		h := installed(t)
		if err := service.UpdateFiles(h.root, []byte("OLD"), "0.9.0"); err != nil {
			t.Fatal(err)
		}
		h.sys.fail[c] = boom
		if err := apply(h); !errors.Is(err, boom) {
			t.Errorf("%s: got %v", c, err)
		}
	}
}
