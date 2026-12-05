package module

import (
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"io"
	"sync"
	"time"

	"github.com/TNTcraftHIM/Piik/internal/app/nativecapture"
	"github.com/TNTcraftHIM/Piik/internal/app/nativehost"
)

//go:embed synthetic/testpattern.vp8
var syntheticTestPattern []byte

// syntheticCaptureProvider is a verification-only capture provider used when
// the automated Windows session denies Windows Graphics Capture access. It
// exercises the real nativehost Source, Edge, route, and viewer pipeline with
// the upstream 8x8 VP8 key frame fixture. It is never selected by default and
// cannot produce a real desktop capture claim.
type syntheticCaptureProvider struct{}

func (syntheticCaptureProvider) Video(ctx context.Context, _ nativecapture.VideoOptions) (nativehost.CaptureStream, error) {
	return newSyntheticStream(ctx), nil
}

func (syntheticCaptureProvider) Audio(context.Context, nativecapture.CaptureTarget, *nativecapture.CaptureTarget) (nativehost.CaptureStream, error) {
	return nil, errors.New("synthetic capture has no audio")
}

func (syntheticCaptureProvider) Microphone(context.Context, string) (nativehost.CaptureStream, error) {
	return nil, errors.New("synthetic capture has no microphone")
}

type syntheticStream struct {
	ctx     context.Context
	cancel  context.CancelFunc
	once    sync.Once
	outputs []nativecapture.OutputProfile
	phase   int
	pts     time.Duration
}

func newSyntheticStream(parent context.Context) *syntheticStream {
	ctx, cancel := context.WithCancel(parent)
	return &syntheticStream{
		ctx: ctx, cancel: cancel,
		outputs: []nativecapture.OutputProfile{
			{Width: 640, Height: 360, Framerate: 10, Bitrate: 500_000},
			{Width: 640, Height: 360, Framerate: 10, Bitrate: 500_000},
		},
	}
}

func (s *syntheticStream) Outputs() []nativecapture.OutputProfile {
	return append([]nativecapture.OutputProfile{}, s.outputs...)
}

func (s *syntheticStream) RequestKeyFrame(int) error          { return nil }
func (s *syntheticStream) SetOutputActive(int, bool) error    { return nil }
func (s *syntheticStream) SetOutputBitrate(int, uint32) error { return nil }

func (s *syntheticStream) Close() error {
	s.once.Do(func() { s.cancel() })
	return nil
}

func (s *syntheticStream) Read() (nativecapture.Frame, error) {
	if err := s.ctx.Err(); err != nil {
		return nativecapture.Frame{}, io.EOF
	}
	switch s.phase {
	case 0:
		s.phase = 1
		status := map[string]any{
			"state": "active", "hardwareOnly": false, "codec": "vp8",
			"adapterName": "Synthetic verification", "adapterIdentity": "synthetic",
			"encoderName": "Upstream VP8 key frame fixture", "encoderIdentity": "synthetic-vp8",
			"width": 640, "height": 360, "fps": 10,
			"outputs": s.outputs,
		}
		payload, _ := json.Marshal(status)
		return nativecapture.Frame{Kind: nativecapture.FrameStatus, Data: payload}, nil
	case 1:
		s.pts += 100 * time.Millisecond
		s.phase = 2
		return nativecapture.Frame{
			Kind: nativecapture.FrameBegin, Timestamp: s.pts,
			Duration: 100 * time.Millisecond,
		}, nil
	default:
		s.phase = 1
		return nativecapture.Frame{
			Kind: nativecapture.FrameVP8, KeyFrame: true, Layer: 1,
			Width: 640, Height: 360, Timestamp: s.pts, Duration: 100 * time.Millisecond,
			Data: append([]byte(nil), syntheticTestPattern...),
		}, nil
	}
}
