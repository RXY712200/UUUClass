package module

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"sync"
)

// Request is the only request envelope accepted by protocol version 1.
type Request struct {
	Version int             `json:"version"`
	ID      string          `json:"id"`
	Method  string          `json:"method"`
	Params  json.RawMessage `json:"params"`
}

// Response is the success or failure envelope for one request.
type Response struct {
	Version int          `json:"version"`
	ID      string       `json:"id"`
	OK      bool         `json:"ok"`
	Result  any          `json:"result,omitempty"`
	Error   *ModuleError `json:"error,omitempty"`
}

// Event is an asynchronous module event.
type Event struct {
	Version int    `json:"version"`
	Event   string `json:"event"`
	Data    any    `json:"data"`
}

// ModuleError is the stable structured error payload.
type ModuleError struct {
	Code    string         `json:"code"`
	Message string         `json:"message"`
	Details map[string]any `json:"details,omitempty"`
}

func (e *ModuleError) Error() string {
	if e == nil {
		return ""
	}
	return e.Code + ": " + e.Message
}

func moduleError(code, message string) *ModuleError {
	return &ModuleError{Code: code, Message: message}
}

func moduleErrorDetails(code, message string, details map[string]any) *ModuleError {
	return &ModuleError{Code: code, Message: message, Details: details}
}

// Writer serializes every stdout frame. Calls are safe from event goroutines
// and the request loop; a frame is flushed atomically before the next writer
// obtains the lock.
type Writer struct {
	mu     sync.Mutex
	buffer *bufio.Writer
}

func NewWriter(output io.Writer) *Writer {
	return &Writer{buffer: bufio.NewWriterSize(output, 32*1024)}
}

func (w *Writer) write(value any) error {
	encoded, err := json.Marshal(value)
	if err != nil {
		return err
	}
	w.mu.Lock()
	defer w.mu.Unlock()
	if _, err = w.buffer.Write(encoded); err != nil {
		return err
	}
	if err = w.buffer.WriteByte('\n'); err != nil {
		return err
	}
	return w.buffer.Flush()
}

func (w *Writer) Respond(response Response) error { return w.write(response) }

func (w *Writer) Emit(event string, data any) error {
	return w.write(Event{Version: ProtocolVersion, Event: event, Data: data})
}

// readRequest reads one bounded UTF-8 line. The module contract intentionally
// keeps requests small; oversized or non-JSON lines fail only their own line.
func readRequest(reader *bufio.Reader, maximum int) ([]byte, error) {
	line, err := reader.ReadBytes('\n')
	if err != nil && len(line) == 0 {
		return nil, err
	}
	if len(line) > maximum {
		return nil, fmt.Errorf("request line exceeds %d bytes", maximum)
	}
	// A final line without a newline is accepted when the stream closes.
	return line, nil
}
