package module

import (
	"testing"
	"time"
)

func TestClassifyForwardingHardConstraints(t *testing.T) {
	now := time.Unix(100, 0)
	policy := DefaultCapabilityPolicy()
	cases := []struct {
		name     string
		policy   CapabilityPolicy
		snapshot ForwardingSnapshot
		want     CapabilityClass
	}{
		{"disabled", CapabilityPolicy{Enabled: false, Capacity: 3}, ForwardingSnapshot{HardConstraintOK: true, SourceUsable: true, Connected: true, MediaReady: true, Capacity: 3}, CapabilityUnavailable},
		{"no capacity", policy, ForwardingSnapshot{HardConstraintOK: true, SourceUsable: true, Connected: true, MediaReady: true, Capacity: 0}, CapabilityUnavailable},
		{"not connected", policy, ForwardingSnapshot{HardConstraintOK: true, SourceUsable: true, MediaReady: true, Capacity: 3}, CapabilityUnavailable},
		{"not media ready", policy, ForwardingSnapshot{HardConstraintOK: true, SourceUsable: true, Connected: true, Capacity: 3}, CapabilityUnavailable},
		{"hard constraint", policy, ForwardingSnapshot{Connected: true, MediaReady: true, Capacity: 3}, CapabilityUnavailable},
		{"capacity exhausted is still healthy", policy, ForwardingSnapshot{HardConstraintOK: true, SourceUsable: true, Connected: true, MediaReady: true, Capacity: 3, DownstreamCount: 3, Health: QualityHealthy, EvidenceAt: now, FPS: 10}, CapabilityPreferred},
		{"unknown quality", policy, ForwardingSnapshot{HardConstraintOK: true, SourceUsable: true, Connected: true, MediaReady: true, Capacity: 3, Health: QualityUnknown}, CapabilityFallback},
		{"stale quality", policy, ForwardingSnapshot{HardConstraintOK: true, SourceUsable: true, Connected: true, MediaReady: true, Capacity: 3, Health: QualityHealthy, EvidenceAt: now.Add(-time.Minute)}, CapabilityFallback},
		{"degraded", policy, ForwardingSnapshot{HardConstraintOK: true, SourceUsable: true, Connected: true, MediaReady: true, Capacity: 3, Health: QualityDegraded, EvidenceAt: now}, CapabilityFallback},
		{"low fps", policy, ForwardingSnapshot{HardConstraintOK: true, SourceUsable: true, Connected: true, MediaReady: true, Capacity: 3, Health: QualityHealthy, EvidenceAt: now, FPS: 1}, CapabilityFallback},
		{"healthy", policy, ForwardingSnapshot{HardConstraintOK: true, SourceUsable: true, Connected: true, MediaReady: true, Capacity: 3, Health: QualityHealthy, EvidenceAt: now, FPS: 10}, CapabilityPreferred},
	}
	for _, test := range cases {
		t.Run(test.name, func(t *testing.T) {
			got := classifyForwarding(test.policy, test.snapshot, now)
			if got.Class != test.want {
				t.Fatalf("class=%s reason=%s, want %s", got.Class, got.Reason, test.want)
			}
		})
	}
}

func TestClassifyUnknownCannotBecomePreferred(t *testing.T) {
	now := time.Unix(100, 0)
	policy := DefaultCapabilityPolicy()
	got := classifyForwarding(policy, ForwardingSnapshot{
		HardConstraintOK: true, SourceUsable: true, Connected: true, MediaReady: true,
		Capacity: 3, Health: QualityUnknown,
	}, now)
	if got.Class == CapabilityPreferred {
		t.Fatal("unknown quality was reported as preferred")
	}
}

func TestClassifySaturationDoesNotRemoveExistingChildren(t *testing.T) {
	now := time.Unix(100, 0)
	policy := DefaultCapabilityPolicy()
	got := classifyForwarding(policy, ForwardingSnapshot{
		HardConstraintOK: true, SourceUsable: true, Connected: true, MediaReady: true,
		Capacity: 3, DownstreamCount: 3, Health: QualityHealthy, EvidenceAt: now, FPS: 10,
	}, now)
	if got.Class != CapabilityPreferred {
		t.Fatalf("saturated healthy relay class=%s, want preferred", got.Class)
	}
	if got.AcceptingNewChildren {
		t.Fatal("saturated relay must not accept another child")
	}
	below := classifyForwarding(policy, ForwardingSnapshot{
		HardConstraintOK: true, SourceUsable: true, Connected: true, MediaReady: true,
		Capacity: 3, DownstreamCount: 2, Health: QualityHealthy, EvidenceAt: now, FPS: 10,
	}, now)
	if !below.AcceptingNewChildren {
		t.Fatal("relay with one free slot must accept a child")
	}
}

func TestClassifyUnavailableUnknownPolicy(t *testing.T) {
	policy := DefaultCapabilityPolicy()
	policy.AllowUnknownAsFallback = false
	got := classifyForwarding(policy, ForwardingSnapshot{
		HardConstraintOK: true, SourceUsable: true, Connected: true, MediaReady: true,
		Capacity: 3, Health: QualityUnknown,
	}, time.Now())
	if got.Class != CapabilityUnavailable {
		t.Fatalf("class=%s, want unavailable", got.Class)
	}
}
