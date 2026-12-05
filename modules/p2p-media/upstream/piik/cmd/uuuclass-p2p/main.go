package main

import (
	"bufio"
	"context"
	"encoding/json"
	"flag"
	"fmt"
	"github.com/TNTcraftHIM/Piik/internal/uuuclass"
	"os"
	"os/signal"
	"sync"
	"time"
)

func main() {
	capture := flag.String("capture-process", "", "Piik native capture executable")
	flag.Parse()
	ctx, cancel := signal.NotifyContext(context.Background(), os.Interrupt)
	defer cancel()
	var output sync.Mutex
	emit := func(value any) {
		output.Lock()
		defer output.Unlock()
		if err := json.NewEncoder(os.Stdout).Encode(value); err != nil {
			cancel()
		}
	}
	runtime := uuuclass.New(*capture, emit)
	defer runtime.Close()
	requests := make(chan []byte)
	go func() {
		defer close(requests)
		scanner := bufio.NewScanner(os.Stdin)
		scanner.Buffer(make([]byte, 4096), 64*1024)
		for scanner.Scan() {
			line := append([]byte(nil), scanner.Bytes()...)
			select {
			case requests <- line:
			case <-ctx.Done():
				return
			}
		}
		if err := scanner.Err(); err != nil {
			fmt.Fprintln(os.Stderr, err)
		}
	}()
	ticker := time.NewTicker(100 * time.Millisecond)
	defer ticker.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			for _, event := range runtime.DrainEvents() {
				emit(map[string]any{"version": uuuclass.Version, "event": event.Name, "data": event})
			}
		case line, ok := <-requests:
			if !ok {
				return
			}
			var request uuuclass.Request
			if err := json.Unmarshal(line, &request); err != nil {
				emit(uuuclass.Response{Version: uuuclass.Version, Error: &uuuclass.RPCError{Code: "INVALID_REQUEST", Message: "Invalid JSON request"}})
				continue
			}
			operation, finish := context.WithTimeout(ctx, 30*time.Second)
			response := runtime.Call(operation, request)
			finish()
			emit(response)
			if request.Method == "module.shutdown" && response.OK {
				return
			}
		}
	}
}
