// Package ui disegna l'avanzamento dell'installazione nel terminale: fasi
// separate a blocchi e un pallino colorato per ogni passaggio.
//
//	grigio  da fare
//	giallo  in corso, oppure completato con un avviso
//	verde   completato
//	rosso   non riuscito
package ui

import (
	"fmt"
	"io"
	"strings"
	"sync"
)

// Colori ANSI.
const (
	reset  = "\033[0m"
	bold   = "\033[1m"
	grey   = "\033[90m"
	red    = "\033[31m"
	green  = "\033[32m"
	yellow = "\033[33m"
	cyan   = "\033[36m"
	wine   = "\033[38;5;125m"
)

const dot = "●"

// UI scrive l'avanzamento su un terminale o su un file di log.
type UI struct {
	mu    sync.Mutex
	w     io.Writer
	color bool // usa i colori
	live  bool // terminale interattivo: il passaggio in corso viene riscritto sul posto
	open  *Step
}

// printf scrive sul terminale. Un errore di scrittura sul terminale non
// può essere segnalato altrove, quindi viene ignorato di proposito.
func (u *UI) printf(format string, a ...any) { _, _ = fmt.Fprintf(u.w, format, a...) }

// New crea l'interfaccia. Con live=true il passaggio in corso viene
// aggiornato sulla stessa riga; altrimenti ogni stato va su una riga nuova.
func New(w io.Writer, color, live bool) *UI { return &UI{w: w, color: color, live: live} }

func (u *UI) paint(code, s string) string {
	if !u.color {
		return s
	}
	return code + s + reset
}

// closeOpenLine va chiamata con il lock preso: chiude la riga del passaggio
// in corso prima di scrivere altro.
func (u *UI) closeOpenLine() {
	if u.open != nil && u.live && !u.open.broken {
		u.printf("\n")
		u.open.broken = true
	}
}

// Title stampa l'intestazione con il nome e la versione.
func (u *UI) Title(name, version string) {
	u.mu.Lock()
	defer u.mu.Unlock()
	head := " " + name + "  " + version
	u.printf("\n")
	u.printf("%s\n", u.paint(bold+wine, head))
	u.printf("%s\n", u.paint(wine, " "+strings.Repeat("━", max(len([]rune(head)), 40))))
}

// Plan elenca le fasi che verranno eseguite, ancora da fare.
func (u *UI) Plan(phases []string) {
	u.mu.Lock()
	defer u.mu.Unlock()
	for i, p := range phases {
		u.printf("  %s %d. %s\n", u.paint(grey, dot), i+1, p)
	}
}

// Phase apre il blocco di una fase.
func (u *UI) Phase(n, total int, title string) {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.closeOpenLine()
	u.printf("\n")
	u.printf(" %s %s  %s\n", u.paint(cyan, "▌"), u.paint(grey, fmt.Sprintf("%d/%d", n, total)), u.paint(bold, title))
}

// Step è un passaggio di una fase.
type Step struct {
	u      *UI
	label  string
	broken bool // la riga in corso è stata interrotta da altro testo
}

// Start mostra un passaggio in corso.
func (u *UI) Start(label string) *Step {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.closeOpenLine()
	s := &Step{u: u, label: label}
	u.open = s
	line := fmt.Sprintf("   %s %s%s", u.paint(yellow, dot), label, u.paint(grey, " …"))
	if u.live {
		u.printf("%s", line)
	} else {
		u.printf("%s\n", line)
	}
	return s
}

func (s *Step) finish(code, detail string) {
	u := s.u
	u.mu.Lock()
	defer u.mu.Unlock()
	line := fmt.Sprintf("   %s %s", u.paint(code, dot), s.label)
	if detail != "" {
		line += u.paint(grey, " · "+detail)
	}
	if u.live && !s.broken && u.open == s {
		u.printf("\r\033[2K")
	}
	u.printf("%s\n", line)
	if u.open == s {
		u.open = nil
	}
}

// Done segna il passaggio come completato.
func (s *Step) Done(detail string) { s.finish(green, detail) }

// Warn segna il passaggio come completato con un avviso.
func (s *Step) Warn(detail string) { s.finish(yellow, detail) }

// Fail segna il passaggio come non riuscito.
func (s *Step) Fail(detail string) { s.finish(red, detail) }

// Bullets stampa un elenco puntato, rientrato sotto la fase. Un testo su
// più righe diventa un punto per riga.
func (u *UI) Bullets(items ...string) {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.closeOpenLine()
	for _, it := range items {
		for _, line := range strings.Split(strings.TrimRight(it, "\n"), "\n") {
			u.printf("     %s %s\n", u.paint(grey, "·"), line)
		}
	}
}

// Box stampa un riquadro in evidenza, con un titolo e un elenco puntato.
// I link sono evidenziati.
func (u *UI) Box(title string, items ...string) {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.closeOpenLine()
	width := len([]rune(title))
	for _, it := range items {
		width = max(width, len([]rune(it))+2)
	}
	bar := strings.Repeat("─", width+2)
	u.printf("\n")
	u.printf("%s\n", "   "+u.paint(wine, "┌"+bar+"┐"))
	u.printf("%s\n", "   "+u.paint(wine, "│ ")+u.paint(bold, pad(title, width))+u.paint(wine, " │"))
	for _, it := range items {
		text := pad("• "+it, width)
		if strings.HasPrefix(it, "http://") || strings.HasPrefix(it, "https://") {
			text = u.paint(bold+cyan, text)
		}
		u.printf("%s\n", "   "+u.paint(wine, "│ ")+text+u.paint(wine, " │"))
	}
	u.printf("%s\n", "   "+u.paint(wine, "└"+bar+"┘"))
}

// Error stampa un messaggio di errore finale.
func (u *UI) Error(msg string) {
	u.mu.Lock()
	defer u.mu.Unlock()
	u.closeOpenLine()
	u.printf("\n")
	u.printf(" %s %s\n", u.paint(red, dot), u.paint(bold+red, msg))
}

func pad(s string, width int) string {
	if n := len([]rune(s)); n < width {
		return s + strings.Repeat(" ", width-n)
	}
	return s
}
