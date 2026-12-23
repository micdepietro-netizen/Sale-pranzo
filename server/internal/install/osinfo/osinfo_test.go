package osinfo

import (
	"errors"
	"io/fs"
	"strings"
	"testing"
	"testing/fstest"
)

const debian13 = `PRETTY_NAME="Debian GNU/Linux 13 (trixie)"
NAME="Debian GNU/Linux"
VERSION_ID="13"
VERSION="13 (trixie)"
VERSION_CODENAME=trixie
ID=debian
# comment
garbage line
HOME_URL="https://www.debian.org/"
`

func TestParseDebian(t *testing.T) {
	r, err := ParseRelease(strings.NewReader(debian13))
	if err != nil {
		t.Fatal(err)
	}
	if r.ID != "debian" || r.Version != "13" || r.Codename != "trixie" || r.Pretty != "Debian GNU/Linux 13 (trixie)" || !r.IsDebian() {
		t.Fatalf("got %+v", r)
	}
}

func TestParseUsesDebianCodenameFallback(t *testing.T) {
	r, err := ParseRelease(strings.NewReader("ID=debian\nDEBIAN_CODENAME=bookworm\n"))
	if err != nil || r.Codename != "bookworm" {
		t.Fatalf("got %+v %v", r, err)
	}
}

func TestParseWithoutCodename(t *testing.T) {
	r, err := ParseRelease(strings.NewReader("ID=debian\n"))
	if !errors.Is(err, ErrNoCodename) || r.ID != "debian" {
		t.Fatalf("got %+v %v", r, err)
	}
}

func TestUbuntuIsNotDebian(t *testing.T) {
	r, _ := ParseRelease(strings.NewReader("ID=ubuntu\nID_LIKE=debian\nVERSION_CODENAME=noble\n"))
	if r.IsDebian() || r.IDLike != "debian" {
		t.Fatalf("got %+v", r)
	}
}

type errReader struct{}

func (errReader) Read([]byte) (int, error) { return 0, errors.New("boom") }

func TestParseReadError(t *testing.T) {
	if _, err := ParseRelease(errReader{}); err == nil {
		t.Fatal("expected the read error")
	}
}

func TestReadRelease(t *testing.T) {
	fsys := fstest.MapFS{"etc/os-release": {Data: []byte(debian13)}}
	if r, err := ReadRelease(fsys); err != nil || r.Codename != "trixie" {
		t.Fatalf("got %+v %v", r, err)
	}
	if _, err := ReadRelease(fstest.MapFS{}); err == nil {
		t.Fatal("expected an error without os-release")
	}
}

func TestHasTun(t *testing.T) {
	if HasTun(fstest.MapFS{}) {
		t.Fatal("no device")
	}
	if HasTun(fstest.MapFS{"dev/net/tun": {Data: nil}}) {
		t.Fatal("a regular file is not the tun device")
	}
	if !HasTun(fstest.MapFS{"dev/net/tun": {Mode: fs.ModeDevice | fs.ModeCharDevice}}) {
		t.Fatal("character device not detected")
	}
}

func TestRoot(t *testing.T) {
	if _, err := fs.Stat(Root(), "."); err != nil {
		t.Fatal(err)
	}
}
