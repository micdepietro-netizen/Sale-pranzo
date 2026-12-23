package release

import "testing"

func TestParseVersion(t *testing.T) {
	v, err := ParseVersion("v3.10.2")
	if err != nil || v != (Version{3, 10, 2}) {
		t.Fatalf("got %+v %v", v, err)
	}
	for _, bad := range []string{"", "dev", "3.0.1", "v3.0", "v3.0.1-rc1", "v3.0.1\n", "v3.0.1.4", "v-1.0.0", "v99999999999999999999.0.0"} {
		if _, err := ParseVersion(bad); err == nil {
			t.Errorf("%q must be rejected", bad)
		}
	}
}

func TestNewer(t *testing.T) {
	for _, c := range []struct {
		a, b  string
		newer bool
	}{
		{"v3.0.1", "v3.0.0", true}, {"v3.10.0", "v3.9.0", true}, {"v4.0.0", "v3.99.99", true},
		{"v3.0.0", "v3.0.0", false}, {"v3.0.0", "v3.0.1", false}, {"v2.9.9", "v3.0.0", false}, {"v3.1.0", "v3.2.0", false},
	} {
		a, _ := ParseVersion(c.a)
		b, _ := ParseVersion(c.b)
		if a.Newer(b) != c.newer {
			t.Errorf("%s newer than %s: want %v", c.a, c.b, c.newer)
		}
	}
}
