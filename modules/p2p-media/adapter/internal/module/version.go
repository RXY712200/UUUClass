package module

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
)

// Version may be replaced at link time; the source default is the reviewed
// adapter version.
var Version = "0.1.0"

const (
	// ProtocolVersion is the NDJSON module control protocol version.
	ProtocolVersion = 1
	// UpstreamRepository and UpstreamRevision identify the preserved foundation.
	UpstreamRepository = "https://github.com/TNTcraftHIM/Piik"
	UpstreamRevision   = "c9dc5b8aa3ad3922a24a8fbbb96f2ec42ef5bb32"
)

// DefaultCaptureProcess locates the upstream native capture sidecar in the
// packaged module layout. It deliberately does not search PATH.
func DefaultCaptureProcess() string {
	executable, err := os.Executable()
	if err != nil {
		return ""
	}
	name := "piik-capture.exe"
	if runtime.GOOS != "windows" {
		name = "piik-capture"
	}
	return filepath.Join(filepath.Dir(executable), "runtime", "native", name)
}

// VersionString is printed only to stderr for --version.
func VersionString() string {
	return fmt.Sprintf("uuuclass-p2p %s protocol=%d upstream=%s@%s",
		Version, ProtocolVersion, UpstreamRepository, UpstreamRevision)
}
