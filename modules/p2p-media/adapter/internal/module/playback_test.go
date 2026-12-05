package module

import "testing"

func TestPlaybackStateSeparatesReceiptFromPresentation(t *testing.T) {
	cases := []struct {
		name   string
		mutate func(*Viewer)
		want   string
	}{
		{"waiting", func(*Viewer) {}, "waiting"},
		{"signaling", func(v *Viewer) { v.signalingConnected = true }, "signaling-connected"},
		{"transport", func(v *Viewer) { v.signalingConnected = true; v.transportConnected = true }, "transport-connected"},
		{"encoded", func(v *Viewer) { v.transportConnected = true; v.upstreamReady = true }, "media-received"},
		{"decoder", func(v *Viewer) { v.upstreamReady = true; v.decoderReady = true }, "decoder-ready"},
		{"presented", func(v *Viewer) { v.upstreamReady = true; v.decoderReady = true; v.firstFramePresented = true }, "playing"},
		{"interrupted", func(v *Viewer) { v.firstFramePresented = true; v.playbackInterrupted = true }, "interrupted"},
		{"recovered", func(v *Viewer) { v.firstFramePresented = true; v.playbackInterrupted = false }, "playing"},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			viewer := &Viewer{}
			test.mutate(viewer)
			if got := viewer.playbackState(); got != test.want {
				t.Fatalf("state=%s, want %s", got, test.want)
			}
		})
	}
}

func TestHeadlessReceiverIsNotReportedAsPlaying(t *testing.T) {
	viewer := &Viewer{upstreamReady: true, transportConnected: true, signalingConnected: true}
	if got := viewer.playbackState(); got != "media-received" {
		t.Fatalf("headless state=%s, want media-received", got)
	}
	viewer.decoderReady = true
	if got := viewer.playbackState(); got != "decoder-ready" {
		t.Fatalf("decoder state=%s, want decoder-ready", got)
	}
	viewer.firstFramePresented = true
	if got := viewer.playbackState(); got != "playing" {
		t.Fatalf("presentation state=%s, want playing", got)
	}
}
