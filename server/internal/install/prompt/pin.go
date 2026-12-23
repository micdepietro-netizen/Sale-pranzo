// Package prompt chiede all'operatore il codice di accesso di 6 cifre.
package prompt

import (
	"bufio"
	"errors"
	"io"
	"strings"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/access"
)

// Attempts è quante volte si può sbagliare prima di interrompere.
const Attempts = 3

// ErrTooManyAttempts indica che il codice non è stato inserito correttamente.
var ErrTooManyAttempts = errors.New("codice di accesso non inserito correttamente")

// Echo nasconde i caratteri digitati mentre si inserisce il codice.
type Echo interface {
	Off()
	On()
}

// NoEcho non nasconde nulla: per input che non viene da un terminale.
type NoEcho struct{}

func (NoEcho) Off() {}
func (NoEcho) On()  {}

// Pin chiede il codice due volte e lo restituisce solo se è di 6 cifre e
// le due volte coincidono.
func Pin(in io.Reader, out io.Writer, echo Echo) (string, error) {
	r := bufio.NewReader(in)
	ask := func(label string) (string, error) {
		say(out, "     %s: ", label)
		echo.Off()
		line, err := r.ReadString('\n')
		echo.On()
		say(out, "\n")
		if err != nil && line == "" {
			return "", err
		}
		return strings.TrimSpace(line), nil
	}
	for i := 0; i < Attempts; i++ {
		first, err := ask("Codice di 6 cifre")
		if err != nil {
			return "", err
		}
		if !access.ValidPin(first) {
			say(out, "     Servono esattamente 6 cifre.\n")
			continue
		}
		second, err := ask("Ripeti il codice")
		if err != nil {
			return "", err
		}
		if first != second {
			say(out, "     I due codici non coincidono.\n")
			continue
		}
		return first, nil
	}
	return "", ErrTooManyAttempts
}
