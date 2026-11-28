package module

import (
	"context"
	"fmt"
	"io"
	"log"
	"log/slog"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// LogFile is a dedicated diagnostic sink. A nil path keeps logs on stderr.
type LogFile struct {
	file *os.File
}

func OpenLogFile(path string) (*LogFile, error) {
	if path == "" {
		return &LogFile{}, nil
	}
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return nil, fmt.Errorf("create log directory: %w", err)
	}
	file, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return nil, err
	}
	return &LogFile{file: file}, nil
}

func (l *LogFile) Writer() io.Writer {
	if l == nil || l.file == nil {
		return os.Stderr
	}
	return io.MultiWriter(os.Stderr, l.file)
}

func (l *LogFile) Close() error {
	if l == nil || l.file == nil {
		return nil
	}
	return l.file.Close()
}

// Logger writes one line per record to the dedicated sink. It never writes to
// stdout because stdout is the module's protocol channel.
type Logger struct {
	logger *slog.Logger
	ring   *ringBuffer
}

func NewLogger(writer io.Writer) *Logger {
	ring := &ringBuffer{limit: 256}
	handler := slog.NewTextHandler(io.MultiWriter(writer, ring), &slog.HandlerOptions{Level: slog.LevelInfo})
	logger := slog.New(handler)
	slog.SetDefault(logger)
	log.SetOutput(writer)
	log.SetFlags(log.LstdFlags | log.LUTC)
	return &Logger{logger: logger, ring: ring}
}

func (l *Logger) Slog() *slog.Logger { return l.logger }

func (l *Logger) Snapshot() []string {
	if l == nil || l.ring == nil {
		return []string{}
	}
	return l.ring.Snapshot()
}

// ringBuffer keeps bounded diagnostic messages. It is intentionally not a
// protocol log and never receives SDP, candidates, screen pixels or tokens.
type ringBuffer struct {
	mu     sync.Mutex
	limit  int
	values []string
}

func (r *ringBuffer) Write(payload []byte) (int, error) {
	value := string(payload)
	r.mu.Lock()
	defer r.mu.Unlock()
	if len(r.values) == r.limit {
		copy(r.values, r.values[1:])
		r.values[len(r.values)-1] = value
	} else {
		r.values = append(r.values, value)
	}
	return len(payload), nil
}

func (r *ringBuffer) Snapshot() []string {
	r.mu.Lock()
	defer r.mu.Unlock()
	out := make([]string, len(r.values))
	copy(out, r.values)
	return out
}

func logContext(parent context.Context) context.Context {
	if parent == nil {
		return context.Background()
	}
	return parent
}

func utcNow() time.Time { return time.Now().UTC() }
