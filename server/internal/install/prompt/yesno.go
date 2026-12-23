package prompt

import (
	"bufio"
	"io"
	"strings"
)

// YesNo fa una domanda sì/no. Invio senza risposta, o fine dell'input,
// restituisce la risposta predefinita.
func YesNo(in io.Reader, out io.Writer, question string, def bool) bool {
	hint := "[s/N]"
	if def {
		hint = "[S/n]"
	}
	r := bufio.NewReader(in)
	for {
		say(out, "     %s %s ", question, hint)
		line, err := r.ReadString('\n')
		switch strings.ToLower(strings.TrimSpace(line)) {
		case "s", "si", "sì", "y", "yes":
			return true
		case "n", "no":
			return false
		case "":
			return def
		}
		if err != nil {
			return def
		}
		say(out, "     Rispondi s oppure n.\n")
	}
}
