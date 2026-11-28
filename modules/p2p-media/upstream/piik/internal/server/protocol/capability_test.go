package protocol

import "testing"

func TestRelayCapabilityFieldsAreBoundedAndCanonical(t *testing.T) {
	valid := []byte(`{"type":"set-relay-volunteer","enabled":true,"capacity":2,` +
		`"class":"preferred","preferredParentPeerIds":["parent_12345678"]}`)
	message, err := DecodeClientMessage(valid)
	if err != nil {
		t.Fatal(err)
	}
	value, ok := message.(SetRelayVolunteerMessage)
	if !ok || value.Class != RelayCapabilityPreferred ||
		len(value.PreferredParentPeerIDs) != 1 {
		t.Fatalf("decoded=%#v", message)
	}

	invalid := []string{
		`{"type":"set-relay-volunteer","enabled":true,"capacity":2,"class":"trusted"}`,
		`{"type":"set-relay-volunteer","enabled":true,"capacity":2,"preferredParentPeerIds":["parent_12345678","parent_12345678"]}`,
		`{"type":"set-relay-volunteer","enabled":true,"capacity":2,"preferredParentPeerIds":["a","b","c","d","e","f","g","h","i"]}`,
		`{"type":"set-relay-volunteer","enabled":true,"capacity":21}`,
	}
	for _, payload := range invalid {
		if _, err := DecodeClientMessage([]byte(payload)); err == nil {
			t.Fatalf("invalid capability payload accepted: %s", payload)
		}
	}
}

func TestRoomAndEndpointLimitsAreIndependent(t *testing.T) {
	if MaxViewersPerRoomLimit != 106 || MaxParticipantsPerRoomLimit != 107 {
		t.Fatalf("room limits = %d/%d", MaxViewersPerRoomLimit, MaxParticipantsPerRoomLimit)
	}
	if MaxRelayCapacity >= MaxViewersPerRoomLimit {
		t.Fatalf("relay capacity %d followed room population", MaxRelayCapacity)
	}
}
