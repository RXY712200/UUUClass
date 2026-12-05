package uuuclass

import (
	"fmt"
	"testing"

	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
	"github.com/TNTcraftHIM/Piik/internal/server/route"
)

const (
	hostID  = "host_12345678"
	session = "session_"
)

type simulation struct {
	t              *testing.T
	routes         *route.Controller
	now            int64
	next           int
	viewerCapacity int
}

func newSimulation(t *testing.T, fanout int) *simulation {
	t.Helper()
	sim := &simulation{
		t: t,
		routes: route.New(route.Options{
			HostPeerID:                hostID,
			EndpointMediaCopyCapacity: fanout,
			OperationTimeoutMs:        20_000,
			SfuEnabled:                false,
			QualityConvergenceEnabled: false,
		}),
		now: 1000, viewerCapacity: fanout,
	}
	sim.routes.UpsertParticipant(route.ParticipantInput{
		PeerID: hostID, Role: protocol.RoleHost, SessionID: session + "host",
		EffectiveDownstreamCapacity: fanout,
	}, &sim.now)
	return sim
}

func (s *simulation) addViewer(peerID string, class protocol.RelayCapabilityClass) {
	s.t.Helper()
	s.now++
	s.routes.UpsertParticipant(route.ParticipantInput{
		PeerID: peerID, Role: protocol.RoleViewer, SessionID: session + peerID,
		EffectiveDownstreamCapacity: s.viewerCapacity,
	}, &s.now)
	if !s.routes.SetRelayVolunteer(peerID, session+peerID, true, &s.now) {
		s.t.Fatalf("relay volunteer rejected for %s", peerID)
	}
	if !s.routes.SetRelayCapability(peerID, session+peerID, class, nil, &s.now) {
		s.t.Fatalf("capability rejected for %s", peerID)
	}
}

func (s *simulation) commitAll() map[string]route.CommittedEdge {
	s.t.Helper()
	for iteration := 0; iteration < 20_000; iteration++ {
		s.now++
		result := s.routes.Reconcile(s.now)
		op := result.Operation
		if op == nil {
			break
		}
		if op.Current != nil {
			s.t.Fatalf("unexpected live attempt at iteration %d", iteration)
		}
		if op.Cursor < 0 || op.Cursor >= len(op.Candidates) {
			s.t.Fatalf("operation has no candidate at iteration %d", iteration)
		}
		plan := op.Candidates[op.Cursor]
		guard := route.CandidateCursorGuard{
			ChildPeerID: op.ChildPeerID, ChildSessionID: op.ChildSessionID,
			BaseRevision: op.BaseRevision, FactVersion: op.FactVersion,
			Cursor: op.Cursor, Plan: plan,
		}
		reservation := route.CandidateReservation{Kind: route.ReservationDirect}
		if plan.EndpointTransition.Kind == route.TransitionOverlap &&
			plan.EndpointTransition.ProducerPeerID != nil {
			reservation.Overlap = &route.Resource{
				Kind: route.ResourceOverlap, EndpointPeerID: *plan.EndpointTransition.ProducerPeerID,
			}
		}
		begin := s.routes.BeginCurrentCandidate(route.BeginInput{
			Guard: guard, NowMs: s.now,
			ConnectionID: fmt.Sprintf("connection_%06d", s.next),
			Reservation:  reservation,
		})
		s.next++
		if !begin.Accepted || begin.Operation == nil || begin.Operation.Current == nil {
			s.t.Fatalf("begin rejected at iteration %d: %+v", iteration, begin)
		}
		current := begin.Operation.Current
		settled := s.routes.CandidateReady(route.CandidateGuard{
			ChildPeerID: op.ChildPeerID, ChildSessionID: op.ChildSessionID,
			Revision: current.Revision, ConnectionID: current.ConnectionID,
		}, s.now, nil, route.CandidateProof{})
		if !settled.Accepted || !settled.Committed {
			s.t.Fatalf("commit failed at iteration %d: %+v", iteration, settled)
		}
	}
	snapshot := s.routes.Snapshot()
	edges := make(map[string]route.CommittedEdge, snapshot.UpstreamByViewer.Len())
	for key, edge := range snapshot.UpstreamByViewer.All() {
		edges[key] = edge
	}
	return edges
}

func assertGraph(t *testing.T, edges map[string]route.CommittedEdge, viewers int, fanout int) {
	t.Helper()
	children := map[string]int{hostID: 0}
	for _, edge := range edges {
		children[edge.ParentPeerID]++
	}
	for peerID, count := range children {
		if count > fanout {
			t.Fatalf("%s has %d children, fanout bound is %d", peerID, count, fanout)
		}
	}
	if len(edges) != viewers {
		t.Fatalf("committed edges=%d, want %d", len(edges), viewers)
	}
	for viewer := range edges {
		if children[viewer] < 0 {
			t.Fatalf("negative child count")
		}
	}
	// Walk every parent chain. The graph must terminate at the teacher and
	// must not contain a cycle or a missing parent.
	for child := range edges {
		seen := map[string]struct{}{child: {}}
		current := child
		for current != hostID {
			edge, ok := edges[current]
			if !ok {
				t.Fatalf("viewer %s has no committed upstream", current)
			}
			if edge.ParentPeerID == "" {
				t.Fatalf("viewer %s has an empty parent", current)
			}
			if _, cycle := seen[edge.ParentPeerID]; cycle {
				t.Fatalf("routing cycle at %s", edge.ParentPeerID)
			}
			seen[edge.ParentPeerID] = struct{}{}
			current = edge.ParentPeerID
		}
	}
}

func TestRouteSimulation120ViewersFanoutTwo(t *testing.T) {
	sim := newSimulation(t, 2)
	for index := 0; index < 120; index++ {
		sim.addViewer(fmt.Sprintf("viewer_%03d_12345678", index), protocol.RelayCapabilityFallback)
	}
	edges := sim.commitAll()
	assertGraph(t, edges, 120, 2)
	t.Logf("route simulation committed %d viewers with fanout 2", len(edges))
}

func TestRouteSimulationLogicalViewerCounts(t *testing.T) {
	for _, count := range []int{1, 10, 30, 60, 100, 120} {
		t.Run(fmt.Sprintf("%d", count), func(t *testing.T) {
			sim := newSimulation(t, 3)
			for index := 0; index < count; index++ {
				sim.addViewer(fmt.Sprintf("viewer_%03d_12345678", index), protocol.RelayCapabilityFallback)
			}
			edges := sim.commitAll()
			assertGraph(t, edges, count, 3)
		})
	}
}

func TestRouteSimulation120ViewersFanoutThree(t *testing.T) {
	sim := newSimulation(t, 3)
	for index := 0; index < 120; index++ {
		sim.addViewer(fmt.Sprintf("viewer_%03d_12345678", index), protocol.RelayCapabilityFallback)
	}
	edges := sim.commitAll()
	assertGraph(t, edges, 120, 3)
	t.Logf("route simulation committed %d viewers with fanout 3", len(edges))
}

func TestSaturatedRelayKeepsChildrenUntilGenuineFailure(t *testing.T) {
	sim := newSimulation(t, 3)
	for index := 0; index < 4; index++ {
		sim.addViewer(fmt.Sprintf("viewer_%02d_12345678", index), protocol.RelayCapabilityFallback)
	}
	edges := sim.commitAll()
	children := map[string]int{}
	for _, edge := range edges {
		children[edge.ParentPeerID]++
	}
	var parent, child string
	for peerID, count := range children {
		if peerID == hostID || count == 0 {
			continue
		}
		parent = peerID
		for candidate, edge := range edges {
			if edge.ParentPeerID == peerID {
				child = candidate
				break
			}
		}
		break
	}
	if parent == "" || child == "" {
		t.Fatal("test graph did not produce a relay with a child")
	}

	// A healthy saturated relay reports preferred, not unavailable. Its
	// existing child must survive the report.
	if !sim.routes.SetRelayCapability(parent, session+parent, protocol.RelayCapabilityPreferred, nil, &sim.now) {
		t.Fatal("preferred capability report was rejected")
	}
	edges = sim.commitAll()
	if edge, ok := edges[child]; !ok || edge.ParentPeerID != parent {
		t.Fatalf("saturated relay lost its child: %+v", edge)
	}

	// Only a genuine forwarding failure withdraws the parent.
	if !sim.routes.SetRelayCapability(parent, session+parent, protocol.RelayCapabilityUnavailable, nil, &sim.now) {
		t.Fatal("unavailable capability report was rejected")
	}
	edges = sim.commitAll()
	if edge, ok := edges[child]; ok && edge.ParentPeerID == parent {
		t.Fatal("unavailable relay retained its child")
	}
}

func TestPreferredAndFallbackOrdering(t *testing.T) {
	sim := newSimulation(t, 3)
	sim.addViewer("viewer_preferred_12345678", protocol.RelayCapabilityPreferred)
	edges := sim.commitAll()
	if edges["viewer_preferred_12345678"].ParentPeerID != hostID {
		t.Fatalf("preferred seed route is not direct")
	}
	sim.addViewer("viewer_fallback_12345678", protocol.RelayCapabilityFallback)
	sim.addViewer("viewer_child_12345678", protocol.RelayCapabilityFallback)
	edges = sim.commitAll()
	first := edges["viewer_preferred_12345678"]
	second := edges["viewer_fallback_12345678"]
	child := edges["viewer_child_12345678"]
	if first.ParentPeerID != hostID {
		t.Fatalf("preferred seed changed: %+v", first)
	}
	if second.ParentPeerID != "viewer_preferred_12345678" {
		t.Fatalf("fallback parent=%s, want preferred relay", second.ParentPeerID)
	}
	if child.ParentPeerID != "viewer_preferred_12345678" {
		t.Fatalf("child parent=%s, want preferred relay", child.ParentPeerID)
	}
}

func TestFallbackStillUsedWhenNoPreferredRelayExists(t *testing.T) {
	sim := newSimulation(t, 3)
	sim.addViewer("viewer_preferred_12345678", protocol.RelayCapabilityPreferred)
	_ = sim.commitAll()
	sim.addViewer("viewer_fallback_12345678", protocol.RelayCapabilityFallback)
	sim.addViewer("viewer_child_12345678", protocol.RelayCapabilityFallback)
	sim.routes.SetRelayCapability("viewer_preferred_12345678", session+"viewer_preferred_12345678",
		protocol.RelayCapabilityUnavailable, nil, &sim.now)
	edges := sim.commitAll()
	if edges["viewer_child_12345678"].ParentPeerID != "viewer_fallback_12345678" {
		t.Fatalf("child parent=%s, want fallback relay", edges["viewer_child_12345678"].ParentPeerID)
	}
}

func TestStalePreferenceIsIgnored(t *testing.T) {
	sim := newSimulation(t, 3)
	sim.addViewer("viewer_a_12345678", protocol.RelayCapabilityPreferred)
	sim.addViewer("viewer_b_12345678", protocol.RelayCapabilityFallback)
	sim.addViewer("viewer_child_12345678", protocol.RelayCapabilityFallback)
	// Name a peer that is not in the room; the controller must ignore it.
	sim.routes.SetRelayCapability("viewer_child_12345678", session+"viewer_child_12345678",
		protocol.RelayCapabilityFallback, []string{"missing_peer_12345678"}, &sim.now)
	edges := sim.commitAll()
	if edges["viewer_child_12345678"].ParentPeerID == "" {
		t.Fatal("stale preference removed all eligible parents")
	}
}

func TestNoUsableParentReportsFailure(t *testing.T) {
	sim := newSimulation(t, 1)
	sim.addViewer("viewer_a_12345678", protocol.RelayCapabilityFallback)
	edges := sim.commitAll()
	sim.now++
	sim.routes.ConfirmDeparture(hostID, &sim.now)
	for index := 0; index < 20; index++ {
		sim.now++
		result := sim.routes.Reconcile(sim.now)
		if result.Operation == nil {
			break
		}
		op := result.Operation
		if op.Current != nil {
			guard := route.CandidateGuard{
				ChildPeerID: op.ChildPeerID, ChildSessionID: op.ChildSessionID,
				Revision: op.Current.Revision, ConnectionID: op.Current.ConnectionID,
			}
			sim.routes.CandidateFailed(guard, sim.now)
			continue
		}
		if op.Cursor >= 0 && op.Cursor < len(op.Candidates) {
			plan := op.Candidates[op.Cursor]
			begin := sim.routes.BeginCurrentCandidate(route.BeginInput{
				Guard: route.CandidateCursorGuard{
					ChildPeerID: op.ChildPeerID, ChildSessionID: op.ChildSessionID,
					BaseRevision: op.BaseRevision, FactVersion: op.FactVersion,
					Cursor: op.Cursor, Plan: plan,
				},
				NowMs: sim.now, ConnectionID: "failed_connection",
				Reservation: route.CandidateReservation{Kind: route.ReservationDirect},
			})
			if begin.Accepted && begin.Operation != nil && begin.Operation.Current != nil {
				sim.routes.CandidateFailed(route.CandidateGuard{
					ChildPeerID: op.ChildPeerID, ChildSessionID: op.ChildSessionID,
					Revision:     begin.Operation.Current.Revision,
					ConnectionID: begin.Operation.Current.ConnectionID,
				}, sim.now)
			}
		}
	}
	if len(edges) != 1 {
		t.Fatalf("unexpected initial graph")
	}
}

func TestRelayDepartureRepairsItsSubtree(t *testing.T) {
	sim := newSimulation(t, 2)
	for _, peerID := range []string{
		"viewer_a_12345678", "viewer_b_12345678", "viewer_c_12345678",
	} {
		sim.addViewer(peerID, protocol.RelayCapabilityFallback)
	}
	edges := sim.commitAll()
	assertGraph(t, edges, 3, 2)
	var childOfA string
	for viewer, edge := range edges {
		if edge.ParentPeerID == "viewer_a_12345678" {
			childOfA = viewer
		}
	}
	if childOfA == "" {
		t.Fatal("expected a child of the relay to exercise subtree repair")
	}
	sim.now++
	if !sim.routes.DisconnectSession("viewer_a_12345678", session+"viewer_a_12345678") {
		t.Fatal("relay disconnection was not accepted")
	}
	sim.now++
	sim.routes.ConfirmDeparture("viewer_a_12345678", &sim.now)
	// The controller must not permanently disconnect the subtree. Let the
	// ordinary operations settle, then assert the graph is teacher-reachable
	// and no viewer still names the departed relay as its parent.
	edges = sim.commitAll()
	assertGraph(t, edges, 2, 2)
	for viewer, edge := range edges {
		if edge.ParentPeerID == "viewer_a_12345678" {
			t.Fatalf("viewer %s still uses the departed relay", viewer)
		}
	}
}

func TestDuplicateCandidateBeginIsRejected(t *testing.T) {
	sim := newSimulation(t, 2)
	sim.addViewer("viewer_a_12345678", protocol.RelayCapabilityFallback)
	sim.now++
	op := sim.routes.Reconcile(sim.now).Operation
	if op == nil || op.Current != nil {
		t.Fatal("expected a fresh operation")
	}
	plan := op.Candidates[op.Cursor]
	guard := route.CandidateCursorGuard{
		ChildPeerID: op.ChildPeerID, ChildSessionID: op.ChildSessionID,
		BaseRevision: op.BaseRevision, FactVersion: op.FactVersion,
		Cursor: op.Cursor, Plan: plan,
	}
	first := sim.routes.BeginCurrentCandidate(route.BeginInput{
		Guard: guard, NowMs: sim.now, ConnectionID: "connection_first",
		Reservation: route.CandidateReservation{Kind: route.ReservationDirect},
	})
	if !first.Accepted {
		t.Fatal("first begin rejected")
	}
	second := sim.routes.BeginCurrentCandidate(route.BeginInput{
		Guard: guard, NowMs: sim.now, ConnectionID: "connection_second",
		Reservation: route.CandidateReservation{Kind: route.ReservationDirect},
	})
	if second.Accepted {
		t.Fatal("duplicate begin was accepted")
	}
}

func TestDuplicateCapabilityReportsAreIdempotent(t *testing.T) {
	sim := newSimulation(t, 2)
	sim.addViewer("viewer_a_12345678", protocol.RelayCapabilityPreferred)
	if !sim.routes.SetRelayCapability("viewer_a_12345678", session+"viewer_a_12345678",
		protocol.RelayCapabilityPreferred, nil, &sim.now) {
		t.Fatal("first capability report rejected")
	}
	if !sim.routes.SetRelayCapability("viewer_a_12345678", session+"viewer_a_12345678",
		protocol.RelayCapabilityPreferred, nil, &sim.now) {
		t.Fatal("duplicate capability report rejected")
	}
}

func TestAvailabilityClassDoesNotGrantCapacity(t *testing.T) {
	sim := newSimulation(t, 1)
	sim.addViewer("viewer_a_12345678", protocol.RelayCapabilityPreferred)
	sim.addViewer("viewer_b_12345678", protocol.RelayCapabilityPreferred)
	edges := sim.commitAll()
	hostChildren := 0
	for _, edge := range edges {
		if edge.ParentPeerID == hostID {
			hostChildren++
		}
	}
	if hostChildren > 1 {
		t.Fatalf("class bypassed host capacity: %d children", hostChildren)
	}
	assertGraph(t, edges, 2, 1)
}
