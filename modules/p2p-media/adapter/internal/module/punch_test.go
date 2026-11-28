package module

import "testing"

func TestPunchStartIsOrderIndependent(t *testing.T) {
	if punchStartReady(false, true, true, false) {
		t.Fatal("remote prediction started before local survey completed")
	}
	if punchStartReady(true, true, false, false) {
		t.Fatal("local survey started without a remote prediction")
	}
	if punchStartReady(true, false, true, false) {
		t.Fatal("remote prediction started without a local prediction")
	}
	if punchStartReady(true, true, true, true) {
		t.Fatal("handshake started more than once")
	}
	if !punchStartReady(true, true, true, false) {
		t.Fatal("both preparations did not advance the handshake")
	}
}
