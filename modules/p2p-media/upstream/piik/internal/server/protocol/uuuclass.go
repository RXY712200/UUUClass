package protocol

import "errors"

type SetRelayPolicyMessage struct {
	Type                   string   `json:"type"`
	Classification         string   `json:"classification"`
	PreferredParentPeerIDs []string `json:"preferredParentPeerIds"`
}

func (SetRelayPolicyMessage) isClientMessage() {}
func decodeSetRelayPolicy(data []byte) (ClientMessage, error) {
	var m SetRelayPolicyMessage
	present, err := decodeObject(data, &m)
	if err != nil {
		return nil, err
	}
	if err = present.require("type", "classification", "preferredParentPeerIds"); err != nil {
		return nil, err
	}
	if m.Classification != "PREFERRED" && m.Classification != "FALLBACK" && m.Classification != "UNAVAILABLE" {
		return nil, errors.New("invalid relay classification")
	}
	if len(m.PreferredParentPeerIDs) > MaxViewersPerRoomLimit {
		return nil, errors.New("too many parent preferences")
	}
	seen := map[string]bool{}
	for _, id := range m.PreferredParentPeerIDs {
		if !ValidOpaqueID(id) || seen[id] {
			return nil, errors.New("invalid parent preference")
		}
		seen[id] = true
	}
	return m, nil
}
