package module

import "testing"

func TestParticipantAuthorizerRevokesAndReissues(t *testing.T) {
	authorizer := newParticipantAuthorizer()
	const participant = "student_12345678"
	token, err := authorizer.issue(participant)
	if err != nil {
		t.Fatal(err)
	}
	if !authorizer.authorize(participant, token) {
		t.Fatal("issued credential was rejected")
	}
	if authorizer.authorize(participant, token+"x") {
		t.Fatal("wrong credential was accepted")
	}
	authorizer.revoke(participant)
	if authorizer.authorize(participant, token) {
		t.Fatal("revoked credential was accepted")
	}
	renewed, err := authorizer.issue(participant)
	if err != nil {
		t.Fatal(err)
	}
	if renewed == token {
		t.Fatal("re-issued credential reused the revoked secret")
	}
	if !authorizer.authorize(participant, renewed) {
		t.Fatal("legitimate renewed credential was rejected")
	}
}
