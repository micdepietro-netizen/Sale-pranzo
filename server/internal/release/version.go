// Package release reads the published releases from GitHub and accepts only
// files signed with the restaurant key.
package release

import (
	"fmt"
	"regexp"
	"strconv"
)

// Version is a release version, vX.Y.Z.
type Version struct{ Major, Minor, Patch int }

var versionForm = regexp.MustCompile(`^v([0-9]+)\.([0-9]+)\.([0-9]+)$`)

// ParseVersion reads a version of the form vX.Y.Z, and no other form.
func ParseVersion(s string) (Version, error) {
	m := versionForm.FindStringSubmatch(s)
	if m == nil {
		return Version{}, fmt.Errorf("not a version of the form vX.Y.Z: %q", s)
	}
	var n [3]int
	for i := range n {
		v, err := strconv.Atoi(m[i+1])
		if err != nil {
			return Version{}, fmt.Errorf("version %q: %w", s, err)
		}
		n[i] = v
	}
	return Version{n[0], n[1], n[2]}, nil
}

// Newer says whether v is higher than other.
func (v Version) Newer(other Version) bool {
	if v.Major != other.Major {
		return v.Major > other.Major
	}
	if v.Minor != other.Minor {
		return v.Minor > other.Minor
	}
	return v.Patch > other.Patch
}
