package update

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/service"
	"github.com/micdepietro-netizen/sale-pranzo/server/internal/release"
)

const (
	oldTag = "v3.0.0"
	newTag = "v3.1.0"
)

// world is a fake LXC: files under root, a scripted systemd and a server.
type world struct {
	t    *testing.T
	root string

	mu          sync.Mutex
	calls       []string
	fail        map[string]error // command prefix -> error
	latest      string
	latestErr   error
	downloadErr error
	downloads   int
	running     string // version the server answers with; "" means no answer
	broken      bool   // the new server does not start
	stale       bool   // the old server keeps answering after apply
	oldBroken   bool   // the old server does not come back either
	applying    func() // runs in the middle of apply
}

func newWorld(t *testing.T) *world {
	t.Helper()
	w := &world{t: t, root: t.TempDir(), fail: map[string]error{}, latest: newTag, running: oldTag}
	w.put(service.BinaryPath, "old server")
	w.put(service.EnvPath, "PIN=123456\n")
	w.put(service.UnitPath, "old unit")
	w.put(service.ProgramPath, "old installer")
	w.put(service.VersionPath, oldTag+"\n")
	w.put(service.TimerPath, "old timer")
	w.put(serateRel, "old evenings")
	return w
}

func (w *world) path(rel string) string { return filepath.Join(w.root, rel) }

func (w *world) put(rel, content string) {
	p := w.path(rel)
	if err := os.MkdirAll(filepath.Dir(p), 0o755); err != nil {
		w.t.Fatal(err)
	}
	if err := os.WriteFile(p, []byte(content), 0o644); err != nil {
		w.t.Fatal(err)
	}
}

func (w *world) read(rel string) string {
	b, err := os.ReadFile(w.path(rel))
	if err != nil {
		return "<missing>"
	}
	return string(b)
}

func (w *world) Run(_ context.Context, name string, args ...string) ([]byte, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	c := strings.Join(append([]string{name}, args...), " ")
	c = strings.TrimPrefix(c, w.path(workDir)+"/download/")
	w.calls = append(w.calls, c)
	for prefix, err := range w.fail {
		if strings.HasPrefix(c, prefix) {
			return nil, err
		}
	}
	switch c {
	case "systemctl stop sale-pranzo":
		// The last changes reach the disk when the server stops.
		if w.running == oldTag && w.read(serateRel) == "old evenings" {
			w.put(serateRel, "old evenings, saved")
		}
		w.running = ""
	case "installer-new apply":
		w.put(service.BinaryPath, "new server")
		w.put(service.UnitPath, "new unit")
		w.put(service.ProgramPath, "new installer")
		w.put(service.VersionPath, newTag+"\n")
		w.put(service.RequestServicePath, "added by the new version")
		w.put(serateRel, "converted by the new version")
		switch {
		case w.stale:
			w.running = oldTag
		case !w.broken:
			w.running = newTag
		}
		if w.applying != nil {
			w.applying()
		}
	case "systemctl restart sale-pranzo":
		if w.oldBroken {
			w.running = ""
		} else if w.read(service.BinaryPath) == "old server" {
			w.running = oldTag
		}
	}
	return nil, nil
}

func (w *world) Stream(context.Context, func(string), string, ...string) error { return nil }

func (w *world) Latest(context.Context) (release.Release, error) {
	if w.latestErr != nil {
		return release.Release{}, w.latestErr
	}
	v, err := release.ParseVersion(w.latest)
	return release.Release{Tag: w.latest, Version: v}, err
}

func (w *world) Download(_ context.Context, _ release.Release, arch, dir string) (string, error) {
	w.mu.Lock()
	w.downloads++
	w.mu.Unlock()
	if w.downloadErr != nil {
		return "", w.downloadErr
	}
	if arch != "amd64" {
		return "", errors.New("arch " + arch)
	}
	p := filepath.Join(dir, "installer-new")
	return p, os.WriteFile(p, []byte("new installer"), 0o755)
}

func (w *world) updater() *Updater {
	return &Updater{
		Releases: w, System: w, Root: w.root, Arch: "amd64", Version: "dev",
		Health: func(_ context.Context, url, want string) error {
			w.mu.Lock()
			defer w.mu.Unlock()
			if url != LocalPing {
				return errors.New("url " + url)
			}
			if w.running != want {
				return errors.New("answers " + w.running)
			}
			return nil
		},
	}
}

func (w *world) status() Status {
	w.t.Helper()
	s, err := ReadStatus(w.path(StatusPath))
	if err != nil {
		w.t.Fatal(err)
	}
	return s
}

func (w *world) expect(state State, version, latest string) Status {
	w.t.Helper()
	s := w.status()
	if s.State != state || s.Version != version || s.Latest != latest {
		w.t.Fatalf("status %+v, want %s %s %s", s, state, version, latest)
	}
	if (state == Failed) != (s.Error != "") {
		w.t.Fatalf("error %q in state %s", s.Error, state)
	}
	if since := time.Since(time.UnixMilli(s.At)); since < 0 || since > time.Minute {
		w.t.Fatalf("at %d", s.At)
	}
	return s
}

func (w *world) ran(prefix string) bool {
	for _, c := range w.calls {
		if strings.HasPrefix(c, prefix) {
			return true
		}
	}
	return false
}

func runIt(u *Updater, m Mode) error { return u.Run(context.Background(), m) }

func (w *world) untouched() {
	w.t.Helper()
	if w.ran("systemctl stop") || w.ran("installer-new") || w.read(service.BinaryPath) != "old server" {
		w.t.Fatalf("nothing may change: %v", w.calls)
	}
}

func (w *world) restored() {
	w.t.Helper()
	for rel, want := range map[string]string{
		service.BinaryPath: "old server", service.UnitPath: "old unit", service.ProgramPath: "old installer",
		service.VersionPath: oldTag + "\n", service.TimerPath: "old timer", service.EnvPath: "PIN=123456\n",
		serateRel: "old evenings, saved", service.RequestServicePath: "<missing>",
	} {
		if got := w.read(rel); got != want {
			w.t.Errorf("%s: %q, want %q", rel, got, want)
		}
	}
	for _, c := range []string{"systemctl daemon-reload", "systemctl reset-failed sale-pranzo", "systemctl restart sale-pranzo"} {
		if !w.ran(c) {
			w.t.Errorf("did not run %q", c)
		}
	}
}

func TestAlreadyUpToDate(t *testing.T) {
	for _, latest := range []string{oldTag, "v2.9.0"} {
		for _, m := range []Mode{Check, Install} {
			w := newWorld(t)
			w.latest = latest
			if err := runIt(w.updater(), m); err != nil {
				t.Fatal(err)
			}
			w.expect(Current, oldTag, latest)
			w.untouched()
		}
	}
}

func TestCheckOnlyReportsANewVersion(t *testing.T) {
	w := newWorld(t)
	if err := runIt(w.updater(), Check); err != nil {
		t.Fatal(err)
	}
	w.expect(Available, oldTag, newTag)
	w.untouched()
	if w.downloads != 0 {
		t.Fatal("a check downloads nothing")
	}
}

func TestInstall(t *testing.T) {
	w := newWorld(t)
	w.put(filepath.Join(workDir, "skip"), newTag+"\n")
	u := w.updater()
	u.Requested = true
	var during Status
	w.applying = func() { during, _ = ReadStatus(w.path(StatusPath)) }
	if err := runIt(u, Install); err != nil {
		t.Fatal(err)
	}
	w.expect(Updated, newTag, newTag)
	if during.State != Installing || during.Version != oldTag || during.Latest != newTag {
		t.Fatalf("during apply: %+v", during)
	}
	if w.read(service.BinaryPath) != "new server" || w.read(service.ProgramPath) != "new installer" {
		t.Fatal("not updated")
	}
	if w.read(filepath.Join(workDir, "skip")) != "<missing>" {
		t.Fatal("the mark must go")
	}
	if got := w.read(filepath.Join(workDir, "backup", serateRel)); got != "old evenings, saved" {
		t.Fatalf("the copy of the evenings is taken with the server stopped: %q", got)
	}
	if got := strings.Join(w.calls, "|"); got != "systemctl stop sale-pranzo|installer-new apply" {
		t.Fatalf("calls: %s", got)
	}
	for _, c := range []struct {
		rel  string
		mode os.FileMode
	}{{workDir, 0o700}, {"run/sale-pranzo-update", 0o755}, {StatusPath, 0o644}} {
		st, err := os.Stat(w.path(c.rel))
		if err != nil || st.Mode().Perm() != c.mode {
			t.Fatalf("%s: %v %v", c.rel, st.Mode(), err)
		}
	}
}

func rollsBack(t *testing.T, breakIt func(w *world)) *world {
	t.Helper()
	w := newWorld(t)
	breakIt(w)
	if err := runIt(w.updater(), Install); err == nil {
		t.Fatal("expected an error")
	}
	w.expect(Failed, oldTag, newTag)
	w.restored()
	if w.running != oldTag {
		t.Fatalf("server running %q", w.running)
	}
	if got := w.read(filepath.Join(workDir, "skip")); got != newTag+"\n" {
		t.Fatalf("skip: %q", got)
	}
	return w
}

func TestApplyFails(t *testing.T) {
	rollsBack(t, func(w *world) { w.fail["installer-new apply"] = errors.New("boom") })
}

func TestNewServerDoesNotAnswer(t *testing.T) {
	rollsBack(t, func(w *world) { w.broken = true })
}

func TestNewServerAnswersWithTheOldVersion(t *testing.T) {
	rollsBack(t, func(w *world) { w.stale = true })
}

func TestRestoreFails(t *testing.T) {
	for name, breakIt := range map[string]func(w *world){
		"old server does not answer": func(w *world) { w.broken, w.oldBroken = true, true },
		"restart fails":              func(w *world) { w.broken = true; w.fail["systemctl restart sale-pranzo"] = errors.New("boom") },
		"reload fails":               func(w *world) { w.broken = true; w.fail["systemctl daemon-reload"] = errors.New("boom") },
		"file cannot be put back": func(w *world) {
			w.broken = true
			w.applying = func() {
				_ = os.Remove(w.path(service.BinaryPath))
				_ = os.MkdirAll(w.path(service.BinaryPath+"/x"), 0o755)
			}
		},
		"new file cannot be removed": func(w *world) {
			w.broken = true
			w.applying = func() {
				_ = os.Remove(w.path(service.RequestServicePath))
				_ = os.MkdirAll(w.path(service.RequestServicePath+"/x"), 0o755)
			}
		},
		"copy of the evenings is lost": func(w *world) {
			w.broken = true
			w.applying = func() { _ = os.RemoveAll(w.path(filepath.Join(workDir, "backup"))) }
		},
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			breakIt(w)
			if err := runIt(w.updater(), Install); err == nil {
				t.Fatal("expected an error")
			}
			s := w.expect(Failed, oldTag, newTag)
			if !strings.Contains(s.Error, "ripristino") {
				t.Fatalf("error %q", s.Error)
			}
		})
	}
}

func TestShutdownDuringApplyRestoresWithoutMarking(t *testing.T) {
	w := newWorld(t)
	ctx, cancel := context.WithCancel(context.Background())
	w.broken = true
	w.applying = cancel
	if err := w.updater().Run(ctx, Install); err == nil {
		t.Fatal("expected an error")
	}
	w.restored()
	if w.read(filepath.Join(workDir, "skip")) != "<missing>" {
		t.Fatal("an interrupted update is not a bad version")
	}
}

func TestMarkedVersion(t *testing.T) {
	w := newWorld(t)
	w.put(filepath.Join(workDir, "skip"), newTag+"\n")
	if err := runIt(w.updater(), Install); err != nil {
		t.Fatal(err)
	}
	w.expect(Available, oldTag, newTag)
	w.untouched()

	u := w.updater()
	u.Requested = true
	if err := runIt(u, Install); err != nil {
		t.Fatal(err)
	}
	w.expect(Updated, newTag, newTag)

	// The mark is for that version only.
	w = newWorld(t)
	w.put(filepath.Join(workDir, "skip"), "v3.0.9\n")
	if err := runIt(w.updater(), Install); err != nil {
		t.Fatal(err)
	}
	w.expect(Updated, newTag, newTag)
}

func TestTwoRunsTogether(t *testing.T) {
	w := newWorld(t)
	inside, proceed := make(chan struct{}), make(chan struct{})
	w.applying = func() {
		close(inside)
		w.mu.Unlock()
		<-proceed
		w.mu.Lock()
	}
	first, second := make(chan error, 1), make(chan error, 1)
	go func() { first <- runIt(w.updater(), Install) }()
	<-inside
	// The second one gives up when its time is over.
	ctx, cancel := context.WithTimeout(context.Background(), 300*time.Millisecond)
	defer cancel()
	if err := w.updater().Run(ctx, Install); !errors.Is(err, context.DeadlineExceeded) {
		t.Fatalf("locked: %v", err)
	}
	w.expect(Installing, oldTag, newTag)
	go func() { second <- runIt(w.updater(), Install) }()
	select {
	case err := <-second:
		t.Fatalf("the second run did not wait: %v", err)
	case <-time.After(300 * time.Millisecond):
	}
	close(proceed)
	if err := <-first; err != nil {
		t.Fatal(err)
	}
	if err := <-second; err != nil {
		t.Fatal(err)
	}
	// It reads the version installed by the first: nothing left to do.
	w.expect(Current, newTag, newTag)
	if w.downloads != 1 {
		t.Fatalf("downloads %d", w.downloads)
	}
}

func TestFailuresBeforeAnythingChanges(t *testing.T) {
	for name, c := range map[string]struct {
		breakIt func(w *world, u *Updater)
		latest  string
	}{
		"GitHub unreachable": {func(w *world, _ *Updater) { w.latestErr = errors.New("offline") }, ""},
		"unknown version": {func(w *world, u *Updater) {
			_ = os.Remove(w.path(service.VersionPath))
			u.Version = "dev"
		}, newTag},
		"download refused": {func(w *world, _ *Updater) { w.downloadErr = errors.New("wrong signature") }, newTag},
		"download folder": {func(w *world, _ *Updater) {
			w.put(filepath.Join(workDir, "download", "x", "y"), "")
			_ = os.Chmod(w.path(filepath.Join(workDir, "download", "x")), 0o500)
		}, newTag},
	} {
		t.Run(name, func(t *testing.T) {
			if name == "download folder" && os.Geteuid() == 0 {
				t.Skip("root ignores permissions")
			}
			w := newWorld(t)
			u := w.updater()
			c.breakIt(w, u)
			if err := runIt(u, Install); err == nil {
				t.Fatal("expected an error")
			}
			if s := w.status(); s.State != Failed || s.Error == "" || s.Latest != c.latest {
				t.Fatalf("%+v", s)
			}
			w.untouched()
			_ = os.Chmod(w.path(filepath.Join(workDir, "download", "x")), 0o700)
		})
	}
}

func TestInstalledVersionFallsBackToTheProgramVersion(t *testing.T) {
	w := newWorld(t)
	_ = os.Remove(w.path(service.VersionPath))
	u := w.updater()
	u.Version = newTag
	if err := runIt(u, Install); err != nil {
		t.Fatal(err)
	}
	w.expect(Current, newTag, newTag)
}

func TestStopOrCopyFailureRestartsTheServer(t *testing.T) {
	for name, breakIt := range map[string]func(w *world){
		"stop": func(w *world) { w.fail["systemctl stop sale-pranzo"] = errors.New("boom") },
		"copy": func(w *world) {
			w.put(filepath.Join(workDir, "backup", "x"), "")
			_ = os.Remove(w.path(serateRel))
			_ = os.MkdirAll(w.path(serateRel), 0o755)
		},
		"copy of a program": func(w *world) {
			_ = os.Remove(w.path(service.EnvPath))
			_ = os.MkdirAll(w.path(service.EnvPath), 0o755)
		},
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			breakIt(w)
			if err := runIt(w.updater(), Install); err == nil {
				t.Fatal("expected an error")
			}
			w.expect(Failed, oldTag, newTag)
			if !w.ran("systemctl restart sale-pranzo") || w.ran("installer-new") {
				t.Fatalf("calls %v", w.calls)
			}
		})
	}
}

// The data folder belongs to the service user, who is not trusted: nothing
// found inside it may make root read or write another file.
func TestLinkInPlaceOfTheEvenings(t *testing.T) {
	for name, plant := range map[string]func(t *testing.T, w *world, secret string){
		"symbolic link": func(t *testing.T, w *world, secret string) { must(t, os.Symlink(secret, w.path(serateRel))) },
		"hard link":     func(t *testing.T, w *world, secret string) { must(t, os.Link(secret, w.path(serateRel))) },
		"pipe":          func(t *testing.T, w *world, _ string) { must(t, syscall.Mkfifo(w.path(serateRel), 0o644)) },
	} {
		t.Run(name, func(t *testing.T) {
			w := newWorld(t)
			w.put("secret", "root only")
			must(t, os.Remove(w.path(serateRel)))
			plant(t, w, w.path("secret"))
			// Stopping the fake server must not write through the link.
			w.running = ""
			if err := runIt(w.updater(), Install); err == nil {
				t.Fatal("expected an error")
			}
			w.expect(Failed, oldTag, newTag)
			if w.ran("installer-new") {
				t.Fatal("must stop before apply")
			}
			if w.read("secret") != "root only" || w.read(filepath.Join(workDir, "backup", serateRel)) != "<missing>" {
				t.Fatal("the link was followed")
			}
		})
	}
}

func TestRestoreReplacesALinkWithoutFollowingIt(t *testing.T) {
	w := newWorld(t)
	w.put("secret", "root only")
	w.broken = true
	w.applying = func() {
		_ = os.Remove(w.path(serateRel))
		_ = os.Symlink(w.path("secret"), w.path(serateRel))
	}
	u := w.updater()
	var owner []int
	u.chown = func(_ *os.File, uid, gid int) error { owner = []int{uid, gid}; return nil }
	if err := runIt(u, Install); err == nil {
		t.Fatal("expected an error")
	}
	w.restored()
	if w.read("secret") != "root only" {
		t.Fatal("the link was followed")
	}
	st, err := os.Lstat(w.path(serateRel))
	if err != nil || !st.Mode().IsRegular() || st.Mode().Perm() != 0o644 {
		t.Fatalf("%v %v", st.Mode(), err)
	}
	// Given back to the owner of the data folder, the service user.
	if len(owner) != 2 || owner[0] != os.Getuid() || owner[1] != os.Getgid() {
		t.Fatalf("owner %v", owner)
	}
}

func TestEveningsThatDidNotExistAreRemovedOnRestore(t *testing.T) {
	w := newWorld(t)
	must(t, os.Remove(w.path(serateRel)))
	w.running, w.broken = "", true
	if err := runIt(w.updater(), Install); err == nil {
		t.Fatal("expected an error")
	}
	if w.read(serateRel) != "<missing>" {
		t.Fatal("the new version's file must go")
	}
}

func TestChownFailureIsARestoreFailure(t *testing.T) {
	w := newWorld(t)
	w.broken = true
	u := w.updater()
	u.chown = func(*os.File, int, int) error { return errors.New("boom") }
	_ = runIt(u, Install)
	if s := w.status(); !strings.Contains(s.Error, "ripristino") {
		t.Fatalf("%+v", s)
	}
}

func TestUnwritableWorkFolder(t *testing.T) {
	w := newWorld(t)
	w.put(workDir, "a file where the folder goes")
	if err := runIt(w.updater(), Check); err == nil {
		t.Fatal("expected an error")
	}
	w = newWorld(t)
	must(t, os.MkdirAll(w.path(filepath.Join(workDir, "lock")), 0o755))
	if err := runIt(w.updater(), Check); err == nil {
		t.Fatal("lock: expected an error")
	}
	// Without the state file the update still runs.
	w = newWorld(t)
	w.put("run", "a file")
	if err := runIt(w.updater(), Install); err != nil {
		t.Fatal(err)
	}
	if w.read(service.BinaryPath) != "new server" {
		t.Fatal("not updated")
	}
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func TestTakeRequest(t *testing.T) {
	root := t.TempDir()
	p := filepath.Join(root, service.DataDir, RequestName)
	must(t, os.MkdirAll(filepath.Dir(p), 0o755))
	if _, ok, err := TakeRequest(root); ok || err != nil {
		t.Fatalf("no request: %v %v", ok, err)
	}
	for content, want := range map[string]Mode{
		"install": Install, "install\n": Install, "check": Check, "": Check, "v9.9.9": Check,
		"install http://evil": Check, "install" + strings.Repeat(" ", 100) + "x": Check,
	} {
		must(t, os.WriteFile(p, []byte(content), 0o644))
		m, ok, err := TakeRequest(root)
		if m != want || !ok || err != nil {
			t.Errorf("%q: %s %v %v", content, m, ok, err)
		}
		if _, err := os.Lstat(p); !os.IsNotExist(err) {
			t.Fatal("the request must be removed")
		}
	}
}

func TestTakeRequestNeverFollowsLinks(t *testing.T) {
	root := t.TempDir()
	p := filepath.Join(root, service.DataDir, RequestName)
	must(t, os.MkdirAll(filepath.Dir(p), 0o755))
	target := filepath.Join(root, "target")
	must(t, os.WriteFile(target, []byte("install"), 0o644))
	for name, plant := range map[string]func() error{
		"symbolic link": func() error { return os.Symlink(target, p) },
		"dangling link": func() error { return os.Symlink(target+"x", p) },
		"hard link":     func() error { return os.Link(target, p) },
		"pipe":          func() error { return syscall.Mkfifo(p, 0o644) },
		"folder":        func() error { return os.MkdirAll(filepath.Join(p, "x"), 0o755) },
	} {
		must(t, plant())
		m, ok, err := TakeRequest(root)
		if m != Check || !ok || err != nil {
			t.Errorf("%s: %s %v %v", name, m, ok, err)
		}
		if _, err := os.Lstat(p); !os.IsNotExist(err) {
			t.Fatalf("%s: must be removed", name)
		}
	}
	if b, _ := os.ReadFile(target); string(b) != "install" {
		t.Fatal("target touched")
	}
	// The data folder that cannot be read is an error, not a request.
	file := filepath.Join(root, "file")
	must(t, os.WriteFile(file, nil, 0o644))
	if _, _, err := TakeRequest(file); err == nil {
		t.Fatal("expected an error")
	}
}

func TestReadStatusErrors(t *testing.T) {
	p := filepath.Join(t.TempDir(), "s")
	if _, err := ReadStatus(p); !errors.Is(err, os.ErrNotExist) {
		t.Fatal(err)
	}
	must(t, os.WriteFile(p, []byte("{"), 0o644))
	if _, err := ReadStatus(p); err == nil {
		t.Fatal("expected an error")
	}
	b, _ := json.Marshal(Status{State: Current, Version: "v1.0.0", Latest: "v1.0.0", At: 5})
	if string(b) != `{"state":"current","version":"v1.0.0","latest":"v1.0.0","error":"","at":5}` {
		t.Fatalf("%s", b)
	}
}

func TestHTTPHealth(t *testing.T) {
	saved := HealthWait
	HealthWait = time.Second
	defer func() { HealthWait = saved }()
	calls := 0
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		calls++
		switch calls {
		case 1:
			w.WriteHeader(http.StatusServiceUnavailable)
		case 2:
			_, _ = w.Write([]byte("<html>"))
		default:
			_, _ = w.Write([]byte(`{"ok":true,"app":"sale-pranzo","version":"v3.1.0"}`))
		}
	}))
	defer srv.Close()
	if err := HTTPHealth(context.Background(), srv.URL, newTag); err != nil || calls != 3 {
		t.Fatalf("%v after %d", err, calls)
	}
	if err := HTTPHealth(context.Background(), srv.URL, oldTag); err == nil || !strings.Contains(err.Error(), newTag) {
		t.Fatalf("old version wanted: %v", err)
	}
	if err := HTTPHealth(context.Background(), "http://127.0.0.1:1/", newTag); err == nil {
		t.Fatal("nobody answers")
	}
	if err := HTTPHealth(context.Background(), "::bad", newTag); err == nil {
		t.Fatal("bad address")
	}
}
