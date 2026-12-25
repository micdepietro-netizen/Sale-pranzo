package web

import (
	"embed"
	"io"
	"io/fs"
	"net/http"
	"strings"
)

// embedded contiene la pagina iniziale e, nella build di rilascio, l'app web
// (index.html) e l'APK, copiati lì dal flusso di release.
//
//go:embed assets
var embedded embed.FS

// Assets sono i file serviti di base: quelli inclusi nel programma.
var Assets = mustSub(embedded, "assets")

func mustSub(f fs.FS, dir string) fs.FS {
	sub, err := fs.Sub(f, dir)
	if err != nil {
		panic(err)
	}
	return sub
}

const apkName = "simulatore-sale.apk"

func (a *App) files() fs.FS {
	if a.Files != nil {
		return a.Files
	}
	return Assets
}

func (a *App) has(name string) bool {
	_, err := fs.Stat(a.files(), name)
	return err == nil
}

// landing è la pagina che si apre dal browser: scarica l'APK o apri l'app.
func (a *App) landing(w http.ResponseWriter, _ *http.Request) {
	b, err := fs.ReadFile(a.files(), "landing.html")
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	apkClass := "hide"
	if a.has(apkName) {
		apkClass = ""
	}
	page := strings.NewReplacer("{{VERSION}}", a.Version, "{{APK}}", apkClass).Replace(string(b))
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	w.Header().Set("Cache-Control", "no-cache")
	_, _ = io.WriteString(w, page)
}

func (a *App) serveFile(w http.ResponseWriter, name, contentType, download string) {
	b, err := fs.ReadFile(a.files(), name)
	if err != nil {
		http.Error(w, "File non incluso in questa versione del server.", http.StatusNotFound)
		return
	}
	w.Header().Set("Content-Type", contentType)
	w.Header().Set("Cache-Control", "no-cache")
	if download != "" {
		w.Header().Set("Content-Disposition", `attachment; filename="`+download+`"`)
	}
	_, _ = w.Write(b)
}

func (a *App) appPage(w http.ResponseWriter, _ *http.Request) {
	a.serveFile(w, "index.html", "text/html; charset=utf-8", "")
}

// apk is always at the same address, which the installed apps know; the file it
// saves says its version.
func (a *App) apk(w http.ResponseWriter, _ *http.Request) {
	a.serveFile(w, apkName, "application/vnd.android.package-archive", "simulatore-sale-"+a.Version+".apk")
}
