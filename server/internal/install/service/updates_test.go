package service

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"testing"
)

func TestUpdateUnits(t *testing.T) {
	units := UpdateUnits()
	if len(units) != 4 {
		t.Fatalf("units: %d", len(units))
	}
	for path, want := range map[string][]string{
		TimerPath: {"OnCalendar=*-*-* 07:00:00 Europe/Rome\n", "Persistent=false\n", "Unit=sale-pranzo-update.service\n", "WantedBy=timers.target"},
		WatchPath: {"PathExists=/var/lib/sale-pranzo/update-request\n", "Unit=sale-pranzo-update-request.service\n", "WantedBy=multi-user.target"},
		UpdateServicePath: {"Type=oneshot\n", "ExecStart=/usr/local/lib/sale-pranzo/installer update\n",
			"RuntimeDirectory=sale-pranzo-update\n", "RuntimeDirectoryMode=0755\n", "RuntimeDirectoryPreserve=yes\n", "TimeoutStartSec=20min\n"},
		RequestServicePath: {"Type=oneshot\n", "ExecStart=/usr/local/lib/sale-pranzo/installer update --request\n",
			"RuntimeDirectory=sale-pranzo-update\n", "RuntimeDirectoryPreserve=yes\n", "TimeoutStartSec=20min\n", "StartLimitIntervalSec=0\n"},
	} {
		for _, w := range want {
			if !strings.Contains(units[path], w) {
				t.Errorf("%s misses %q:\n%s", path, w, units[path])
			}
		}
	}
}

// The updater services may only use protections this LXC is known to support,
// and none that stops them from writing the system.
func TestUpdateServicesUseOnlyKnownProtections(t *testing.T) {
	protection := regexp.MustCompile(`(?m)^(Protect|Private|Restrict|NoNewPrivileges|LockPersonality|MemoryDeny|SystemCall|Capability|Ambient|DynamicUser|ReadOnly|ReadWrite|Inaccessible|Temporary|IPAddress|Device)\w*=.*$`)
	for _, path := range []string{UpdateServicePath, RequestServicePath} {
		for _, line := range protection.FindAllString(UpdateUnits()[path], -1) {
			if !strings.Contains(Unit, line+"\n") || strings.HasPrefix(line, "ProtectSystem") || strings.HasPrefix(line, "DynamicUser") || strings.Contains(line, "Capabilit") {
				t.Errorf("%s: %q", path, line)
			}
		}
	}
}

func TestUpdateFiles(t *testing.T) {
	root := t.TempDir()
	for range 2 { // a second installation replaces what is there
		if err := UpdateFiles(root, []byte("INSTALLER"), "v3.1.0"); err != nil {
			t.Fatal(err)
		}
	}
	for rel, want := range map[string]string{ProgramPath: "INSTALLER", VersionPath: "v3.1.0\n", TimerPath: UpdateUnits()[TimerPath]} {
		b, err := os.ReadFile(filepath.Join(root, rel))
		if err != nil || string(b) != want {
			t.Fatalf("%s: %q %v", rel, b, err)
		}
	}
	st, _ := os.Stat(filepath.Join(root, ProgramPath))
	if st.Mode().Perm() != 0o755 {
		t.Fatalf("mode %v", st.Mode())
	}
	if target, err := os.Readlink(filepath.Join(root, LinkPath)); err != nil || target != "/"+ProgramPath {
		t.Fatalf("link %q %v", target, err)
	}
	for _, rel := range Installed() {
		if rel == BinaryPath || rel == EnvPath || rel == UnitPath {
			continue
		}
		if _, err := os.Stat(filepath.Join(root, rel)); err != nil {
			t.Errorf("listed for the copies but not written: %v", err)
		}
	}
}

func TestUpdateFilesFailures(t *testing.T) {
	for _, rel := range []string{ProgramPath, VersionPath, TimerPath, LinkPath} {
		root := t.TempDir()
		if err := os.MkdirAll(filepath.Join(root, rel, "x"), 0o755); err != nil {
			t.Fatal(err)
		}
		if err := UpdateFiles(root, []byte("I"), "v1.0.0"); err == nil {
			t.Fatalf("%s: expected an error", rel)
		}
	}
	root := t.TempDir()
	if err := os.WriteFile(filepath.Join(root, "usr"), nil, 0o644); err != nil {
		t.Fatal(err)
	}
	if err := link(root); err == nil {
		t.Fatal("expected an error")
	}
}

func TestEnableUpdates(t *testing.T) {
	f := &fake{}
	if err := EnableUpdates(context.Background(), f); err != nil {
		t.Fatal(err)
	}
	want := "systemctl daemon-reload|systemctl enable sale-pranzo-update.timer sale-pranzo-update.path|systemctl restart sale-pranzo-update.timer sale-pranzo-update.path"
	if got := strings.Join(f.calls, "|"); got != want {
		t.Fatalf("calls: %s", got)
	}
	boom := errors.New("boom")
	f = &fake{fail: map[string]error{"systemctl daemon-reload": boom}}
	if err := EnableUpdates(context.Background(), f); !errors.Is(err, boom) || len(f.calls) != 1 {
		t.Fatalf("%v %v", err, f.calls)
	}
}

func TestRestartUpdatesEnablesNothing(t *testing.T) {
	f := &fake{}
	if err := RestartUpdates(context.Background(), f); err != nil {
		t.Fatal(err)
	}
	want := "systemctl daemon-reload|systemctl try-restart sale-pranzo-update.timer sale-pranzo-update.path"
	if got := strings.Join(f.calls, "|"); got != want {
		t.Fatalf("calls: %s", got)
	}
	boom := errors.New("boom")
	f = &fake{fail: map[string]error{"systemctl daemon-reload": boom}}
	if err := RestartUpdates(context.Background(), f); !errors.Is(err, boom) || len(f.calls) != 1 {
		t.Fatalf("%v %v", err, f.calls)
	}
}
