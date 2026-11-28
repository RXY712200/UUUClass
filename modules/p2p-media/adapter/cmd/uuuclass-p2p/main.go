// Command uuuclass-p2p is the UUUCLASS P2P media module.
//
// It is a long-lived child process of the Electron main process. The only
// stdout is UTF-8 newline-delimited JSON from the versioned module contract.
// Diagnostics go to stderr and, when requested, a dedicated log file.
package main

import (
	"context"
	"flag"
	"fmt"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"

	"github.com/TNTcraftHIM/Piik/adapters/uuuclass/internal/module"
)

func main() {
	var (
		captureProcess = flag.String("capture-process", "", "path to piik-capture.exe; defaults to runtime/native/piik-capture.exe beside the module")
		logPath        = flag.String("log-file", "", "optional diagnostic log file; stdout is never used for logs")
		showVersion    = flag.Bool("version", false, "print the module version and exit")
	)
	flag.Parse()
	if *showVersion {
		fmt.Fprintln(os.Stderr, module.VersionString())
		return
	}
	capture := *captureProcess
	if capture == "" {
		capture = module.DefaultCaptureProcess()
	}
	logFile, err := module.OpenLogFile(*logPath)
	if err != nil {
		fmt.Fprintln(os.Stderr, "uuuclass-p2p: cannot open log file:", err)
		os.Exit(2)
	}
	defer logFile.Close()

	logger := module.NewLogger(logFile.Writer())
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	exitCode := module.Run(ctx, os.Stdin, os.Stdout, module.Options{
		CaptureProcess: capture,
		Logger:         logger,
		LogPath:        filepath.Clean(*logPath),
	})
	os.Exit(exitCode)
}
