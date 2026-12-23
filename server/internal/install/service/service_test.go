package service

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

type fake struct {
	calls []string
	fail  map[string]error
}

func (f *fake) Run(_ context.Context, name string, args ...string) ([]byte, error) {
	c := strings.Join(append([]string{name}, args...), " ")
	f.calls = append(f.calls, c)
	return nil, f.fail[c]
}

func (f *fake) Stream(context.Context, func(string), string, ...string) error { return nil }

func TestFilesWritesBinaryConfigAndUnit(t *testing.T) {
	root := t.TempDir()
	if err := Files(root, []byte("BIN"), "123456"); err != nil {
		t.Fatal(err)
	}
	check := func(rel, want string, mode os.FileMode) {
		t.Helper()
		p := filepath.Join(root, rel)
		b, err := os.ReadFile(p)
		if err != nil || string(b) != want {
			t.Fatalf("%s: %q %v", rel, b, err)
		}
		st, _ := os.Stat(p)
		if st.Mode().Perm() != mode {
			t.Fatalf("%s mode %v, want %v", rel, st.Mode().Perm(), mode)
		}
	}
	check(BinaryPath, "BIN", 0o755)
	check(EnvPath, "PIN=123456\nADDR=:80\nDATA=/var/lib/sale-pranzo\n", 0o600)
	check(UnitPath, Unit, 0o644)
}

func TestFilesReplacesExisting(t *testing.T) {
	root := t.TempDir()
	_ = Files(root, []byte("OLD"), "111111")
	if err := Files(root, []byte("NEW"), "222222"); err != nil {
		t.Fatal(err)
	}
	if pin, _ := CurrentPin(root); pin != "222222" {
		t.Fatalf("pin %q", pin)
	}
	if b, _ := os.ReadFile(filepath.Join(root, BinaryPath)); string(b) != "NEW" {
		t.Fatalf("binary %q", b)
	}
}

func TestFilesFailsOnUnwritableRoot(t *testing.T) {
	file := filepath.Join(t.TempDir(), "f")
	_ = os.WriteFile(file, nil, 0o644)
	if err := Files(file, nil, "123456"); err == nil {
		t.Fatal("expected an error")
	}
}

func TestCurrentPin(t *testing.T) {
	root := t.TempDir()
	if _, ok := CurrentPin(root); ok {
		t.Fatal("no config yet")
	}
	p := filepath.Join(root, EnvPath)
	_ = os.MkdirAll(filepath.Dir(p), 0o755)
	_ = os.WriteFile(p, []byte("ADDR=:80\nPIN=\n"), 0o600)
	if _, ok := CurrentPin(root); ok {
		t.Fatal("empty PIN is not a pin")
	}
	_ = os.WriteFile(p, []byte("ADDR=:80\nPIN=654321\n"), 0o600)
	if pin, ok := CurrentPin(root); !ok || pin != "654321" {
		t.Fatalf("got %q %v", pin, ok)
	}
}

func TestUnitIsHardenedAndCanBindPort80(t *testing.T) {
	for _, want := range []string{"DynamicUser=yes", "StateDirectory=sale-pranzo", "ProtectSystem=strict", "NoNewPrivileges=yes", "AmbientCapabilities=CAP_NET_BIND_SERVICE", "EnvironmentFile=/etc/sale-pranzo/env", "Restart=always"} {
		if !strings.Contains(Unit, want) {
			t.Errorf("unit misses %q", want)
		}
	}
}

func TestEnable(t *testing.T) {
	f := &fake{}
	if err := Enable(context.Background(), f); err != nil {
		t.Fatal(err)
	}
	if got := strings.Join(f.calls, "|"); got != "systemctl daemon-reload|systemctl enable sale-pranzo|systemctl restart sale-pranzo" {
		t.Fatalf("calls: %s", got)
	}
	boom := errors.New("boom")
	f = &fake{fail: map[string]error{"systemctl enable sale-pranzo": boom}}
	if err := Enable(context.Background(), f); !errors.Is(err, boom) || len(f.calls) != 2 {
		t.Fatalf("must stop at the failing command: %v %v", err, f.calls)
	}
}

func TestFilesFailsWhenTargetCannotBeReplaced(t *testing.T) {
	for _, rel := range []string{BinaryPath, EnvPath, UnitPath} {
		root := t.TempDir()
		// A non-empty directory where the file should go cannot be replaced.
		if err := os.MkdirAll(filepath.Join(root, rel, "x"), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := Files(root, []byte("BIN"), "123456"); err == nil {
			t.Fatalf("%s: expected an error", rel)
		}
	}
}
