package module

import "testing"

func TestCandidateDispatchOwnership(t *testing.T) {
	viewer := &Viewer{
		upstreamID: "route_upstream_1", upstreamConn: "route_upstream_2",
		edges: map[string]*viewerEdge{
			"route_down_1": {connectionID: "route_down_1", childPeerID: "child_12345678"},
		},
	}
	cases := []struct {
		connectionID string
		want         string
	}{
		{"presentation_1", "presentation"},
		{"route_down_1", "downstream"},
		{"route_upstream_2", "upstream-active"},
		{"route_upstream_1", "upstream-pending"},
		{"route_unknown_1", "unknown"},
	}
	for _, test := range cases {
		if got := viewer.candidateDispatchKind(test.connectionID); got != test.want {
			t.Fatalf("%s: kind=%s, want %s", test.connectionID, got, test.want)
		}
	}
}
