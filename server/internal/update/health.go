package update

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"time"
)

// LocalPing is where the server running in this machine answers.
const LocalPing = "http://127.0.0.1/api/ping"

// HealthWait is how long a restarted server has to answer.
var HealthWait = time.Minute

// HTTPHealth waits until the server at url declares the version want.
func HTTPHealth(ctx context.Context, url, want string) error {
	ctx, cancel := context.WithTimeout(ctx, HealthWait)
	defer cancel()
	client := &http.Client{Timeout: 5 * time.Second}
	for {
		err := ping(ctx, client, url, want)
		if err == nil {
			return nil
		}
		select {
		case <-ctx.Done():
			return errors.Join(ctx.Err(), err)
		case <-time.After(200 * time.Millisecond):
		}
	}
}

func ping(ctx context.Context, client *http.Client, url, want string) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer func() { _ = res.Body.Close() }()
	if res.StatusCode != http.StatusOK {
		return errors.New(res.Status)
	}
	var in struct {
		Version string `json:"version"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 4096)).Decode(&in); err != nil {
		return err
	}
	if in.Version != want {
		return fmt.Errorf("the server answers with version %q, not %q", in.Version, want)
	}
	return nil
}
