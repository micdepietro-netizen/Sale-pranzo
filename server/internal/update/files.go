package update

import (
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"syscall"

	"github.com/micdepietro-netizen/sale-pranzo/server/internal/install/service"
)

// maxData is the largest file read from the data folder.
const maxData = 256 << 20

// openUntrusted opens a file of the data folder. That folder belongs to the
// service user, who is not trusted: symbolic links are not followed, a pipe
// does not block, and only a regular file with a single name is accepted.
func openUntrusted(path string) (*os.File, error) {
	f, err := os.OpenFile(path, os.O_RDONLY|syscall.O_NOFOLLOW|syscall.O_NONBLOCK, 0)
	if err != nil {
		return nil, err
	}
	st, err := f.Stat()
	if err == nil {
		sys, ok := st.Sys().(*syscall.Stat_t)
		if !st.Mode().IsRegular() || !ok || sys.Nlink != 1 {
			err = fmt.Errorf("%s: not a plain file", path)
		}
	}
	if err != nil {
		_ = f.Close()
		return nil, err
	}
	return f, nil
}

// TakeRequest reads and removes the request left by the server. Its content is
// only a hint of one of two words; ok is false when there is no request.
func TakeRequest(root string) (mode Mode, ok bool, err error) {
	path := filepath.Join(root, service.DataDir, RequestName)
	if _, err := os.Lstat(path); errors.Is(err, os.ErrNotExist) {
		return "", false, nil
	} else if err != nil {
		return "", false, err
	}
	mode = Check
	if f, err := openUntrusted(path); err == nil {
		b, _ := io.ReadAll(io.LimitReader(f, 64))
		_ = f.Close()
		if strings.TrimSpace(string(b)) == string(Install) && len(b) < 16 {
			mode = Install
		}
	}
	// RemoveAll removes links, not their targets. Whatever stays there would
	// start the path unit again and again.
	return mode, true, os.RemoveAll(path)
}

// saved is a file as it was before an update.
type saved struct {
	rel     string
	existed bool
	mode    os.FileMode
}

const serateRel = service.DataDir + "/serate.json"

// backup copies aside every file of the installed version and the evenings.
// The server must be stopped, so the evenings include the last changes.
func (u *Updater) backup() ([]saved, error) {
	dir := filepath.Join(u.Root, workDir, "backup")
	if err := os.RemoveAll(dir); err != nil {
		return nil, err
	}
	var all []saved
	for _, rel := range append(service.Installed(), serateRel) {
		src := filepath.Join(u.Root, rel)
		var f *os.File
		var err error
		if rel == serateRel {
			f, err = openUntrusted(src)
		} else {
			f, err = os.Open(src)
		}
		if errors.Is(err, os.ErrNotExist) {
			all = append(all, saved{rel: rel})
			continue
		}
		if err != nil {
			return nil, err
		}
		mode, err := copyFile(filepath.Join(dir, rel), f)
		_ = f.Close()
		if err != nil {
			return nil, fmt.Errorf("copy of %s: %w", rel, err)
		}
		all = append(all, saved{rel, true, mode})
	}
	return all, nil
}

func copyFile(dst string, src *os.File) (os.FileMode, error) {
	st, err := src.Stat()
	if err != nil {
		return 0, err
	}
	if err := os.MkdirAll(filepath.Dir(dst), 0o700); err != nil {
		return 0, err
	}
	out, err := os.OpenFile(dst, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0o600)
	if err != nil {
		return 0, err
	}
	n, err := io.Copy(out, io.LimitReader(src, maxData+1))
	if err == nil && n > maxData {
		err = errors.New("too large")
	}
	return st.Mode().Perm(), errors.Join(err, out.Close())
}

// restore puts back what backup copied, and removes the files that were not
// there. It goes on after a failure, to put back as much as it can.
func (u *Updater) restore(all []saved) error {
	var errs []error
	for _, s := range all {
		dst := filepath.Join(u.Root, s.rel)
		if !s.existed {
			if err := os.Remove(dst); err != nil && !errors.Is(err, os.ErrNotExist) {
				errs = append(errs, err)
			}
			continue
		}
		b, err := os.ReadFile(filepath.Join(u.Root, workDir, "backup", s.rel))
		if err == nil {
			if s.rel == serateRel {
				err = u.restoreEvenings(dst, b)
			} else {
				err = replace(dst, b, s.mode)
			}
		}
		if err != nil {
			errs = append(errs, err)
		}
	}
	return errors.Join(errs...)
}

// restoreEvenings writes the evenings back and gives them to the owner of the
// data folder, so the service user can use them.
func (u *Updater) restoreEvenings(dst string, b []byte) error {
	dir, err := os.Stat(filepath.Dir(dst))
	if err != nil {
		return err
	}
	owner, ok := dir.Sys().(*syscall.Stat_t)
	if !ok {
		return errors.New("owner of the data folder unknown")
	}
	// CreateTemp never opens an existing file or link.
	f, err := os.CreateTemp(filepath.Dir(dst), ".restore-*")
	if err != nil {
		return err
	}
	defer func() {
		_ = f.Close()
		_ = os.Remove(f.Name()) // nothing left to remove after the rename
	}()
	chown := u.chown
	if chown == nil {
		chown = (*os.File).Chown
	}
	if _, err := f.Write(b); err != nil {
		return err
	}
	if err := f.Chmod(0o644); err != nil {
		return err
	}
	if err := chown(f, int(owner.Uid), int(owner.Gid)); err != nil {
		return err
	}
	// Rename replaces a link with the file, it does not follow it.
	return os.Rename(f.Name(), dst)
}
