package module

import (
	"math"
	"sync"
	"time"
)

// CapabilityPolicy is the locally configurable UUUCLASS extension. It never
// replaces Piik's hard route-eligibility checks; it only orders eligible
// parents and tells the teacher-side controller whether this endpoint is
// willing and healthy enough to be preferred.
type CapabilityPolicy struct {
	Enabled                bool     `json:"enabled"`
	Capacity               int      `json:"capacity"`
	PreferredParentIDs     []string `json:"preferredParentPeerIds"`
	MinHealthyFPS          float64  `json:"minHealthyFps"`
	MaxEvidenceAgeMS       int      `json:"maxEvidenceAgeMs"`
	MinAvailableKbps       float64  `json:"minAvailableKbps"`
	AllowUnknownAsFallback bool     `json:"allowUnknownAsFallback"`
}

func DefaultCapabilityPolicy() CapabilityPolicy {
	return CapabilityPolicy{
		Enabled: true, Capacity: DefaultRelayFanout,
		MinHealthyFPS: 6, MaxEvidenceAgeMS: 6000,
		MinAvailableKbps: 0, AllowUnknownAsFallback: true,
	}
}

func (p *CapabilityPolicy) applyDefaults() {
	if p.Capacity == 0 {
		p.Capacity = DefaultRelayFanout
	}
	if p.MinHealthyFPS <= 0 {
		p.MinHealthyFPS = 6
	}
	if p.MaxEvidenceAgeMS <= 0 {
		p.MaxEvidenceAgeMS = 6000
	}
}

func (p CapabilityPolicy) validate() error {
	if p.Capacity < 0 || p.Capacity > 3 {
		return moduleError("INVALID_POLICY", "relay capacity must be between 0 and 3")
	}
	if p.MinHealthyFPS < 0 || p.MinHealthyFPS > 240 {
		return moduleError("INVALID_POLICY", "minHealthyFps must be between 0 and 240")
	}
	if p.MaxEvidenceAgeMS < 1000 || p.MaxEvidenceAgeMS > 60000 {
		return moduleError("INVALID_POLICY", "maxEvidenceAgeMs must be between 1000 and 60000")
	}
	if p.MinAvailableKbps < 0 || p.MinAvailableKbps > 1_000_000 {
		return moduleError("INVALID_POLICY", "minAvailableKbps is out of range")
	}
	if len(p.PreferredParentIDs) > 8 {
		return moduleError("INVALID_POLICY", "preferredParentPeerIds accepts at most eight entries")
	}
	return nil
}

type QualityHealth string

const (
	QualityUnknown  QualityHealth = "unknown"
	QualityHealthy  QualityHealth = "healthy"
	QualityDegraded QualityHealth = "degraded"
)

// ForwardingSnapshot is measured local state. Fields that are not available
// remain unknown; the classifier must never turn an unknown into a positive
// bandwidth or quality fact.
type ForwardingSnapshot struct {
	Connected         bool
	MediaReady        bool
	Health            QualityHealth
	FPS               float64
	AvailableOutgoing float64
	EvidenceAt        time.Time
	DownstreamCount   int
	Capacity          int
	SourceUsable      bool
	HardConstraintOK  bool
}

type CapabilityDecision struct {
	Class    CapabilityClass `json:"class"`
	Reason   string          `json:"reason"`
	Capacity int             `json:"capacity"`
	Used     int             `json:"used"`
	// AcceptingNewChildren is admission state, not forwarding health. A
	// saturated relay remains preferred/fallback for its existing children;
	// the route controller's targetFits/remaining checks reject new ones.
	AcceptingNewChildren bool `json:"acceptingNewChildren"`
}

// classifyForwarding is deterministic and independent from network I/O.
func classifyForwarding(policy CapabilityPolicy, snapshot ForwardingSnapshot, now time.Time) CapabilityDecision {
	capacity := snapshot.Capacity
	decision := CapabilityDecision{Capacity: capacity, Used: snapshot.DownstreamCount}
	unavailable := func(reason string) CapabilityDecision {
		decision.Class, decision.Reason = CapabilityUnavailable, reason
		return decision
	}
	if !policy.Enabled {
		return unavailable("policy-disabled")
	}
	if capacity <= 0 {
		return unavailable("no-forwarding-capacity")
	}
	if !snapshot.HardConstraintOK || !snapshot.SourceUsable {
		return unavailable("hard-constraint")
	}
	if !snapshot.Connected || !snapshot.MediaReady {
		return unavailable("media-not-ready")
	}
	decision.AcceptingNewChildren = snapshot.DownstreamCount < capacity
	fresh := !snapshot.EvidenceAt.IsZero() && now.Sub(snapshot.EvidenceAt) <= time.Duration(policy.MaxEvidenceAgeMS)*time.Millisecond
	if snapshot.Health == QualityDegraded {
		decision.Class, decision.Reason = CapabilityFallback, "quality-degraded"
		return decision
	}
	if snapshot.Health == QualityUnknown || !fresh {
		if !policy.AllowUnknownAsFallback {
			return unavailable("quality-unknown")
		}
		decision.Class, decision.Reason = CapabilityFallback, "quality-unknown"
		return decision
	}
	if math.IsNaN(snapshot.FPS) || snapshot.FPS <= 0 {
		decision.Class, decision.Reason = CapabilityFallback, "fps-unavailable"
		return decision
	}
	if snapshot.FPS < policy.MinHealthyFPS {
		decision.Class, decision.Reason = CapabilityFallback, "fps-below-policy"
		return decision
	}
	if policy.MinAvailableKbps > 0 && snapshot.AvailableOutgoing > 0 &&
		snapshot.AvailableOutgoing < policy.MinAvailableKbps {
		decision.Class, decision.Reason = CapabilityFallback, "bandwidth-below-policy"
		return decision
	}
	decision.Class, decision.Reason = CapabilityPreferred, "healthy"
	return decision
}

type qualityState struct {
	mu        sync.Mutex
	health    QualityHealth
	fps       float64
	available float64
	at        time.Time
}

func (q *qualityState) observe(health QualityHealth, fps, available float64, at time.Time) {
	q.mu.Lock()
	defer q.mu.Unlock()
	q.health, q.fps, q.available, q.at = health, fps, available, at
}

func (q *qualityState) snapshot() (QualityHealth, float64, float64, time.Time) {
	q.mu.Lock()
	defer q.mu.Unlock()
	return q.health, q.fps, q.available, q.at
}
