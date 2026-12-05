package module

import (
	"errors"
	"sync"
	"testing"
	"time"

	"github.com/TNTcraftHIM/Piik/internal/app/mediaedge"
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
)

func TestCapabilityReportIncludesPolicyFields(t *testing.T) {
	base := capabilityReport{Enabled: true, Capacity: 2, Class: CapabilityPreferred, Reason: "healthy", Preferred: []string{"peer_12345678"}}
	changedCapacity := base
	changedCapacity.Capacity = 3
	changedPreference := base
	changedPreference.Preferred = []string{"peer_87654321"}
	changedReason := base
	changedReason.Reason = "fps-below-policy"
	if base.equal(changedCapacity) || base.equal(changedPreference) || base.equal(changedReason) {
		t.Fatal("complete capability state was not compared")
	}
	if !base.acknowledgedBy(capabilityReport{Enabled: true, Capacity: 2, Class: CapabilityPreferred, Preferred: []string{"peer_12345678"}}) {
		t.Fatal("matching acknowledgement was rejected")
	}
}

func TestCapabilityFailedTransmissionRetries(t *testing.T) {
	viewer := &Viewer{}
	attempts := 0
	viewer.capabilitySend = func(protocol.SetRelayVolunteerMessage) error {
		attempts++
		if attempts == 1 {
			return errors.New("temporary signaling failure")
		}
		return nil
	}
	policy := DefaultCapabilityPolicy()
	decision := CapabilityDecision{Class: CapabilityPreferred, Reason: "healthy", Capacity: 2}
	changed, err := viewer.sendCapability(policy, decision)
	if !changed || err == nil {
		t.Fatalf("failed transmission: changed=%v err=%v", changed, err)
	}
	if viewer.capabilitySent || viewer.capabilityTry != 1 || viewer.capabilityNext.IsZero() {
		t.Fatal("failed transmission was recorded as successful or not scheduled")
	}
	viewer.capabilityNext = time.Time{}
	changed, err = viewer.sendCapability(policy, decision)
	if !changed || err != nil {
		t.Fatalf("retry: changed=%v err=%v", changed, err)
	}
	if !viewer.capabilitySent || viewer.capabilityTry != 0 {
		t.Fatal("successful retry did not record transmitted state")
	}
	changed, err = viewer.sendCapability(policy, decision)
	if changed || err != nil {
		t.Fatalf("duplicate transmission: changed=%v err=%v", changed, err)
	}
	if attempts != 2 {
		t.Fatalf("attempts=%d, want 2", attempts)
	}
}

func TestCapabilitySendsCapacityAndPreferenceChanges(t *testing.T) {
	viewer := &Viewer{}
	messages := 0
	viewer.capabilitySend = func(protocol.SetRelayVolunteerMessage) error {
		messages++
		return nil
	}
	policy := DefaultCapabilityPolicy()
	policy.Capacity = 2
	decision := CapabilityDecision{Class: CapabilityPreferred, Reason: "healthy", Capacity: 2}
	if _, err := viewer.sendCapability(policy, decision); err != nil {
		t.Fatal(err)
	}
	policy.Capacity = 3
	decision.Capacity = 3
	if _, err := viewer.sendCapability(policy, decision); err != nil {
		t.Fatal(err)
	}
	policy.PreferredParentIDs = []string{"peer_12345678"}
	if _, err := viewer.sendCapability(policy, decision); err != nil {
		t.Fatal(err)
	}
	if messages != 3 {
		t.Fatalf("messages=%d, want 3", messages)
	}
}

func TestCapabilityAcknowledgementTracksTransmittedState(t *testing.T) {
	viewer := &Viewer{}
	viewer.capabilitySend = func(protocol.SetRelayVolunteerMessage) error { return nil }
	policy := DefaultCapabilityPolicy()
	policy.Capacity = 2
	decision := CapabilityDecision{Class: CapabilityFallback, Reason: "quality-unknown", Capacity: 2}
	if _, err := viewer.sendCapability(policy, decision); err != nil {
		t.Fatal(err)
	}
	viewer.handleSignal(protocol.RelayVolunteerMessage{
		Type: "relay-volunteer", Enabled: true, Capacity: 2,
		Class: protocol.RelayCapabilityFallback,
	})
	if !viewer.capabilityAck {
		t.Fatal("matching acknowledgement was not recorded")
	}
	policy.PreferredParentIDs = []string{"peer_12345678"}
	if _, err := viewer.sendCapability(policy, decision); err != nil {
		t.Fatal(err)
	}
	if viewer.capabilityAck {
		t.Fatal("new transmission retained a stale acknowledgement")
	}
}

func TestCapabilityQualityUpdatesAreSerialized(t *testing.T) {
	viewer := &Viewer{
		policy: DefaultCapabilityPolicy(),
		edges:  make(map[string]*viewerEdge),
	}
	viewer.capabilitySend = func(protocol.SetRelayVolunteerMessage) error { return nil }
	var wait sync.WaitGroup
	for index := 0; index < 32; index++ {
		wait.Add(1)
		go func() {
			defer wait.Done()
			viewer.recordQuality(&mediaedge.QualitySample{State: "healthy", FramesPerSecond: 10})
		}()
	}
	wait.Wait()
	viewer.mu.Lock()
	decision := viewer.decision
	viewer.mu.Unlock()
	if decision.Class == "" {
		t.Fatal("quality updates left no capability decision")
	}
}
