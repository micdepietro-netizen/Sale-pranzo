// Command sale-pranzo-check-release checks the files of a release before they
// are published, with the code the server in the LXC uses to accept them. It is
// run by the release workflow and is not part of the release.
//
// Usage: sale-pranzo-check-release [-cert file] <version> <folder>
package main

import (
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"strings"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/release"
)

// latest is the address of the "latest release" call answered from the folder.
// It is never contacted.
const latest = "https://release.invalid/latest"

func main() { os.Exit(run(os.Args[1:], os.Stderr)) }

func run(args []string, out io.Writer) int {
	flags := flag.NewFlagSet("sale-pranzo-check-release", flag.ContinueOnError)
	flags.SetOutput(out)
	certFile := flags.String("cert", "", "certificate to check against, instead of the built-in one (tests only)")
	usage := func() int {
		_, _ = fmt.Fprintln(out, "usage: sale-pranzo-check-release [-cert file] <version> <folder>")
		return 2
	}
	if flags.Parse(args) != nil || flags.NArg() != 2 {
		return usage()
	}
	cert := release.EmbeddedCert
	if *certFile != "" {
		b, err := os.ReadFile(*certFile)
		if err != nil {
			_, _ = fmt.Fprintln(out, err)
			return 1
		}
		cert = b
	}
	version, folder := flags.Arg(0), flags.Arg(1)
	if err := check(context.Background(), cert, version, os.DirFS(folder)); err != nil {
		_, _ = fmt.Fprintf(out, "%s: refused: %v\n", version, err)
		return 1
	}
	_, _ = fmt.Fprintf(out, "%s: accepted\n", version)
	return 0
}

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// check reads the release of the folder as the server does from GitHub, and
// downloads the installer of each architecture.
func check(ctx context.Context, cert []byte, version string, dir fs.FS) error {
	entries, err := fs.ReadDir(dir, ".")
	if err != nil {
		return err
	}
	type asset struct {
		Name string `json:"name"`
		URL  string `json:"browser_download_url"`
	}
	var assets []asset
	for _, e := range entries {
		assets = append(assets, asset{e.Name(), "https://release.invalid/" + e.Name()})
	}
	description, err := json.Marshal(map[string]any{"tag_name": version, "assets": assets})
	if err != nil {
		return err
	}
	files := http.NewFileTransportFS(dir)
	client := &release.Client{API: latest, Cert: cert, HTTP: &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.URL.String() == latest {
			return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(string(description)))}, nil
		}
		return files.RoundTrip(r)
	})}}
	rel, err := client.Latest(ctx)
	if err != nil {
		return err
	}
	tmp, err := os.MkdirTemp("", "check-release-*")
	if err != nil {
		return err
	}
	defer func() { _ = os.RemoveAll(tmp) }()
	for _, arch := range []string{"amd64", "arm64"} {
		if _, err := client.Download(ctx, rel, arch, tmp); err != nil {
			return err
		}
	}
	return nil
}
