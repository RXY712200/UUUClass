package module

import "testing"

func currentPresentationViewer() *Viewer {
	return &Viewer{
		presentationConn: "presentation_2", presentationUpstream: "route_new",
		presentationRevision: 7, upstreamConn: "route_new", upstreamRev: 7,
		upstreamReady: true,
	}
}

func TestPresentationCallbacksRejectRetiredConnection(t *testing.T) {
	viewer := currentPresentationViewer()
	viewer.PresentationFirstFrame("presentation_1", 640, 360)
	if viewer.firstFramePresented {
		t.Fatal("retired presentation connection produced a first frame")
	}
	viewer.PresentationState("presentation_1", "decoder-ready")
	if viewer.decoderReady {
		t.Fatal("retired presentation connection produced decoder state")
	}
	viewer.PresentationFirstFrame("presentation_2", 640, 360)
	if !viewer.firstFramePresented || !viewer.decoderReady {
		t.Fatal("current presentation connection was rejected")
	}
}

func TestPresentationCallbacksRejectOldMediaGeneration(t *testing.T) {
	viewer := currentPresentationViewer()
	viewer.presentationUpstream = "route_old"
	viewer.PresentationState("presentation_2", "decoder-ready")
	if viewer.decoderReady {
		t.Fatal("old upstream generation produced decoder state")
	}
	viewer.PresentationFirstFrame("presentation_2", 640, 360)
	if viewer.firstFramePresented {
		t.Fatal("old upstream generation produced a first frame")
	}
	viewer.presentationUpstream = "route_new"
	viewer.presentationRevision = 6
	viewer.PresentationState("presentation_2", "decoder-ready")
	if viewer.decoderReady {
		t.Fatal("stale route revision produced decoder state")
	}
	viewer.presentationRevision = 7
	viewer.PresentationState("presentation_2", "decoder-ready")
	if !viewer.decoderReady {
		t.Fatal("current route revision was rejected")
	}
}
