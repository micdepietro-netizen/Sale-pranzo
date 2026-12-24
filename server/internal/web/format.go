package web

import (
	"net/http"
	"strconv"
)

// DataFormat is the format of the data that the page and the server exchange.
// The page names its own in every request (DATA_FORMAT in web/src/sync/api.js):
// raise both together when an older page would damage the data.
const DataFormat = 2

// formatFrom reads the format of the page from the header or, for the live
// updates, from the address. Naming none means 1, the versions up to 3.0.1.
func formatFrom(r *http.Request) int {
	s := r.Header.Get("X-Format")
	if s == "" {
		s = r.URL.Query().Get("format")
	}
	n, err := strconv.Atoi(s)
	if err != nil {
		return 1
	}
	return n
}

// checkFormat answers 426 and returns false to a page that is too old. The
// text is all that such a page shows, so it says what to do.
func checkFormat(w http.ResponseWriter, r *http.Request) bool {
	if formatFrom(r) >= DataFormat {
		return true
	}
	writeError(w, http.StatusUpgradeRequired, "Questa versione è vecchia e il server non la accetta più. "+
		"Nell'app: apri "+r.Host+" nel browser e scarica l'app nuova. Nel browser: ricarica la pagina.")
	return false
}

// requireCurrent lets through the right code from a page that is not too old.
// The code comes first, so that a wrong one still counts as an attempt.
func (a *App) requireCurrent(next http.HandlerFunc) http.HandlerFunc {
	return a.requirePin(func(w http.ResponseWriter, r *http.Request) {
		if checkFormat(w, r) {
			next(w, r)
		}
	})
}
