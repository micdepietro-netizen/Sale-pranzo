package web

import (
	"io/fs"
	"net/http"
	"strings"
	"testing"
	"testing/fstest"
)

// withFiles serves the given page files instead of the embedded ones.
func withFiles(t *testing.T, files fstest.MapFS) *App {
	t.Helper()
	a, _ := newTestApp(t)
	a.Files = files
	return a
}

func landingFile(t *testing.T) []byte {
	t.Helper()
	b, err := fs.ReadFile(Assets, "landing.html")
	if err != nil {
		t.Fatal(err)
	}
	return b
}

func TestEmbeddedLandingPage(t *testing.T) {
	_, srv := newTestApp(t)
	r := call(t, srv, "GET", "/", "", "")
	if r.code != http.StatusOK || !strings.Contains(r.body, "Simulatore sale") {
		t.Fatalf("landing: %d", r.code)
	}
	if !strings.Contains(r.body, "Versione 1.2.3") || strings.Contains(r.body, "{{") {
		t.Fatal("placeholders not filled in")
	}
}

func TestLandingShowsDownloadOnlyWithApk(t *testing.T) {
	landing := landingFile(t)
	without := withFiles(t, fstest.MapFS{"landing.html": {Data: landing}})
	r := serve(without, "GET", "/")
	if !strings.Contains(r.body, `class="hide"`) {
		t.Fatal("download must be hidden without the APK")
	}
	with := withFiles(t, fstest.MapFS{"landing.html": {Data: landing}, apkName: {Data: []byte("apk")}})
	if r := serve(with, "GET", "/"); strings.Contains(r.body, `class="hide"`) {
		t.Fatal("download must be shown with the APK")
	}
}

func TestLandingWithoutPageFileIs500(t *testing.T) {
	a := withFiles(t, fstest.MapFS{})
	if r := serve(a, "GET", "/"); r.code != http.StatusInternalServerError {
		t.Fatalf("got %d", r.code)
	}
}

func TestUnknownPageIs404(t *testing.T) {
	_, srv := newTestApp(t)
	if r := call(t, srv, "GET", "/nope", "", ""); r.code != http.StatusNotFound {
		t.Fatalf("got %d", r.code)
	}
}

func TestAppPageAndApk(t *testing.T) {
	a := withFiles(t, fstest.MapFS{"index.html": {Data: []byte("<html>app</html>")}, apkName: {Data: []byte("PK")}})
	r := serve(a, "GET", "/app")
	if r.code != http.StatusOK || r.body != "<html>app</html>" || !strings.HasPrefix(r.header.Get("Content-Type"), "text/html") {
		t.Fatalf("app: %d %q %v", r.code, r.body, r.header)
	}
	a.Version = "v4.1.1"
	r = serve(a, "GET", "/"+apkName)
	if r.code != http.StatusOK || r.header.Get("Content-Type") != "application/vnd.android.package-archive" ||
		r.header.Get("Content-Disposition") != `attachment; filename="simulatore-sale-v4.1.1.apk"` || r.header.Get("Cache-Control") != "no-cache" {
		t.Fatalf("apk: %d %v", r.code, r.header)
	}
}

func TestMissingFilesAre404(t *testing.T) {
	a := withFiles(t, fstest.MapFS{})
	for _, p := range []string{"/app", "/" + apkName} {
		if r := serve(a, "GET", p); r.code != http.StatusNotFound {
			t.Errorf("%s: got %d", p, r.code)
		}
	}
}
