package service

// Automatic updates: the installed installer and its systemd units. Paths are
// relative to the root of the system.
const (
	UpdateName  = "sale-pranzo-update"
	RequestName = UpdateName + "-request"

	// ProgramPath is the copy of the installer that does the updates.
	ProgramPath = "usr/local/lib/sale-pranzo/installer"
	// VersionPath states the installed version.
	VersionPath = "usr/local/lib/sale-pranzo/version"
	// LinkPath runs an update by hand.
	LinkPath = "usr/local/bin/" + UpdateName

	unitDir            = "etc/systemd/system/"
	UpdateServicePath  = unitDir + UpdateName + ".service"
	TimerPath          = unitDir + UpdateName + ".timer"
	WatchPath          = unitDir + UpdateName + ".path"
	RequestServicePath = unitDir + RequestName + ".service"
	// WatchEnabledPath exists while the requests of the app are watched.
	WatchEnabledPath = unitDir + "multi-user.target.wants/" + UpdateName + ".path"
)

// Installed lists every file an installation of a version writes.
func Installed() []string {
	return []string{BinaryPath, EnvPath, UnitPath, ProgramPath, VersionPath,
		UpdateServicePath, TimerPath, WatchPath, RequestServicePath}
}
