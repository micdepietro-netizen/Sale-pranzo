package prompt

import (
	"fmt"
	"io"
)

// say scrive all'operatore. Se il terminale non accetta la scrittura non
// c'è altro posto dove segnalarlo, quindi l'errore viene ignorato di proposito.
func say(out io.Writer, format string, a ...any) { _, _ = fmt.Fprintf(out, format, a...) }
