package protocol

import (
	"encoding/json"
	"errors"
)

// RelayCapabilityClass is the UUUCLASS capability-policy extension. It is an
// ordering and eligibility hint from the endpoint, never an authorization to
// create an edge. The teacher-hosted route controller still validates every
// hard route, capacity and session constraint.
type RelayCapabilityClass string

const (
	RelayCapabilityPreferred   RelayCapabilityClass = "preferred"
	RelayCapabilityFallback    RelayCapabilityClass = "fallback"
	RelayCapabilityUnavailable RelayCapabilityClass = "unavailable"
)

func (v *RelayCapabilityClass) UnmarshalJSON(data []byte) error {
	var value string
	if err := json.Unmarshal(data, &value); err != nil {
		return err
	}
	switch RelayCapabilityClass(value) {
	case RelayCapabilityPreferred, RelayCapabilityFallback, RelayCapabilityUnavailable:
		*v = RelayCapabilityClass(value)
		return nil
	default:
		return errors.New("invalid relay capability class")
	}
}

type RelayVolunteerMessage struct {
	Type                   string               `json:"type"`
	Enabled                bool                 `json:"enabled"`
	Capacity               Int                  `json:"capacity"`
	RoomCapacity           *Int                 `json:"roomCapacity,omitempty"`
	Class                  RelayCapabilityClass `json:"class,omitempty"`
	PreferredParentPeerIDs []string             `json:"preferredParentPeerIds,omitempty"`
}

func (RelayVolunteerMessage) isServerMessage() {}

type SetRelayVolunteerMessage struct {
	Type                   string               `json:"type"`
	Enabled                bool                 `json:"enabled"`
	Capacity               Int                  `json:"capacity"`
	Settings               bool                 `json:"settings,omitempty"`
	PhysicalCapacity       *Int                 `json:"physicalCapacity,omitempty"`
	Class                  RelayCapabilityClass `json:"class,omitempty"`
	PreferredParentPeerIDs []string             `json:"preferredParentPeerIds,omitempty"`
}

func (SetRelayVolunteerMessage) isClientMessage() {}

func decodeRelayVolunteerFields(data []byte) (RelayVolunteerMessage, error) {
	var value RelayVolunteerMessage
	f, err := decodeObject(data, &value)
	if err != nil {
		return value, err
	}
	if err = f.require("type", "enabled", "capacity"); err != nil {
		return value, err
	}
	if err = f.optional("roomCapacity", "class", "preferredParentPeerIds"); err != nil {
		return value, err
	}
	if !inRangeInt(value.Capacity, 0, MaxRelayCapacity) {
		return value, errors.New("invalid relay capacity")
	}
	if value.RoomCapacity != nil && !inRangeInt(*value.RoomCapacity, 1, MaxRelayCapacity) {
		return value, errors.New("invalid room relay capacity")
	}
	if err = validateRelayCapabilityFields(value.Class, value.PreferredParentPeerIDs); err != nil {
		return value, err
	}
	return value, nil
}
func decodeRelayVolunteer(data []byte) (ServerMessage, error) {
	return decodeRelayVolunteerFields(data)
}
func decodeSetRelayVolunteer(data []byte) (ClientMessage, error) {
	var value SetRelayVolunteerMessage
	f, err := decodeObject(data, &value)
	if err != nil {
		return nil, err
	}
	if err = f.require("type", "enabled", "capacity"); err != nil {
		return nil, err
	}
	if err = f.optional("settings", "physicalCapacity", "class", "preferredParentPeerIds"); err != nil {
		return nil, err
	}
	if !inRangeInt(value.Capacity, 0, MaxRelayCapacity) {
		return nil, errors.New("invalid relay capacity")
	}
	if value.Settings != (value.PhysicalCapacity != nil) {
		return nil, errors.New("relay settings require physical capacity")
	}
	if value.PhysicalCapacity != nil && !inRangeInt(*value.PhysicalCapacity, 0, MaxRelayCapacity) {
		return nil, errors.New("invalid physical relay capacity")
	}
	if err = validateRelayCapabilityFields(value.Class, value.PreferredParentPeerIDs); err != nil {
		return nil, err
	}
	return value, nil
}

func validateRelayCapabilityFields(class RelayCapabilityClass, preferred []string) error {
	if class != "" {
		switch class {
		case RelayCapabilityPreferred, RelayCapabilityFallback, RelayCapabilityUnavailable:
		default:
			return errors.New("invalid relay capability class")
		}
	}
	if len(preferred) > 8 {
		return errors.New("too many preferred parent candidates")
	}
	seen := make(map[string]struct{}, len(preferred))
	for _, peerID := range preferred {
		if !ValidOpaqueID(peerID) {
			return errors.New("invalid preferred parent identity")
		}
		if _, duplicate := seen[peerID]; duplicate {
			return errors.New("duplicate preferred parent identity")
		}
		seen[peerID] = struct{}{}
	}
	return nil
}
