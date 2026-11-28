package route

import "slices"

// Policy is session-scoped. It changes eligibility/rank inside the existing
// planner; reservations, cycle checks, opportunities and retries keep their owner.
func (c *Controller) SetRelayPolicy(peerID, sessionID, classification string, preferred []string, nowMs *int64) bool {
	current, _ := c.participants.Get(peerID)
	if current == nil || !current.sessionIs(sessionID) {
		return false
	}
	if classification != "PREFERRED" && classification != "FALLBACK" && classification != "UNAVAILABLE" {
		return false
	}
	if current.relayClassification == classification && slices.Equal(current.preferredParents, preferred) {
		return true
	}
	current.relayClassification = classification
	current.preferredParents = slices.Clone(preferred)
	current.effectiveDownstreamCapacity = c.policyCapacity(current, current.reportedDownstreamCapacity, current.relayVolunteer)
	c.recordCapacityReduction(peerID, nowMs)
	c.touchFacts()
	return true
}
func (c *Controller) policyCapacity(p *participant, reported int, volunteer bool) int {
	capacity := c.effectiveCapacity(reported, volunteer)
	if p.relayClassification == "UNAVAILABLE" {
		return 0
	}
	return capacity
}
func relayPriority(p *participant) int {
	if p.role == "host" {
		return 2
	}
	if p.relayClassification == "PREFERRED" {
		return 0
	}
	return 1
}
func (c *Controller) parentPreference(child, parent string) int {
	p, _ := c.participants.Get(child)
	if p == nil {
		return 1
	}
	if slices.Contains(p.preferredParents, parent) {
		return 0
	}
	return 1
}
func (c *Controller) moduleRelayPriority(child string, parent *participant) int {
	p, _ := c.participants.Get(child)
	if p == nil || p.relayClassification == "" {
		return 0
	}
	return relayPriority(parent)
}
