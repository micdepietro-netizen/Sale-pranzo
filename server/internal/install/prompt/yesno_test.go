package prompt

import (
	"bytes"
	"io"
	"strings"
	"testing"
)

func TestYesNoAnswers(t *testing.T) {
	cases := []struct {
		in   string
		def  bool
		want bool
	}{
		{"s\n", false, true}, {"Sì\n", false, true}, {"yes\n", false, true},
		{"n\n", true, false}, {"NO\n", true, false},
		{"\n", true, true}, {"\n", false, false},
		{"", true, true}, // end of input
	}
	for _, c := range cases {
		if got := YesNo(strings.NewReader(c.in), io.Discard, "Ok?", c.def); got != c.want {
			t.Errorf("YesNo(%q, def=%v) = %v, want %v", c.in, c.def, got, c.want)
		}
	}
}

func TestYesNoAsksAgainOnNonsense(t *testing.T) {
	var out bytes.Buffer
	if !YesNo(strings.NewReader("forse\ns\n"), &out, "Tenere?", false) {
		t.Fatal("expected yes after the second answer")
	}
	if !strings.Contains(out.String(), "Rispondi s oppure n.") || strings.Count(out.String(), "Tenere? [s/N]") != 2 {
		t.Fatalf("output:\n%s", out.String())
	}
}

func TestYesNoNonsenseThenEndOfInput(t *testing.T) {
	if YesNo(strings.NewReader("forse"), io.Discard, "x", false) {
		t.Fatal("end of input after nonsense must return the default")
	}
}
