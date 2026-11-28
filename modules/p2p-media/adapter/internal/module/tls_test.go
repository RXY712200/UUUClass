package module

import (
	"context"
	"crypto/tls"
	"encoding/json"
	"encoding/pem"
	"github.com/TNTcraftHIM/Piik/internal/tlsconfig"
	"net/http"
	"net/http/httptest"
	"testing"
)

func TestTeacherTrustTransport(t *testing.T) {
	config, err := tlsconfig.SelfSigned("127.0.0.1")
	if err != nil {
		t.Fatal(err)
	}
	fixture := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.WriteHeader(204) }))
	fixture.TLS = config
	fixture.StartTLS()
	defer fixture.Close()
	certificate := string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: config.Certificates[0].Certificate[0]}))
	client, err := viewerTrustClient(fixture.URL, certificate, false)
	if err != nil {
		t.Fatal(err)
	}
	response, err := client.Get(fixture.URL)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.TLS.Version < tls.VersionTLS12 {
		t.Fatal("obsolete TLS")
	}
	wrong, _ := tlsconfig.SelfSigned("127.0.0.1")
	wrongCert := string(pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: wrong.Certificates[0].Certificate[0]}))
	rejected, _ := teacherTrustClient(wrongCert)
	if r, e := rejected.Get(fixture.URL); e == nil {
		r.Body.Close()
		t.Fatal("wrong certificate trusted")
	}
	client, _ = teacherTrustClient(certificate)
	client.Transport.(*http.Transport).TLSClientConfig.ServerName = "wrong.uuu-class.invalid"
	if r, e := client.Get(fixture.URL); e == nil {
		r.Body.Close()
		t.Fatal("wrong hostname trusted")
	}
	for _, endpoint := range []string{"https://127.0.0.1:443", "http://192.168.1.1:80", "http://127.0.0.1:80"} {
		if _, e := viewerTrustClient(endpoint, "", false); e == nil {
			t.Fatalf("missing trust accepted: %s", endpoint)
		}
	}
	if _, e := viewerTrustClient("http://192.168.1.1:80", "", true); e == nil {
		t.Fatal("nonloopback plaintext accepted")
	}
	if _, e := viewerTrustClient("http://127.0.0.1:80", "", true); e != nil {
		t.Fatal(e)
	}
}

func TestTeacherRestartRotatesTrust(t *testing.T) {
	start := func() *teacherServer {
		server, err := startTeacherServer(context.Background(), serverStartConfig{Bind: BindParams{Address: "127.0.0.1"}, ClassroomID: "tls-classroom", MaxViewers: 120, Relay: RelayPolicy{Enabled: true, Capacity: 3}, NAT: NATParams{LocalSTUN: boolPointer(false)}})
		if err != nil {
			t.Fatal(err)
		}
		return server
	}
	first := start()
	old := first.certificatePEM
	first.close(context.Background())
	second := start()
	defer second.close(context.Background())
	if second.certificatePEM == old {
		t.Fatal("restart reused certificate")
	}
	oldClient, _ := teacherTrustClient(old)
	if r, e := oldClient.Get(second.endpoint); e == nil {
		r.Body.Close()
		t.Fatal("old trust accepted new server")
	}
	client, _ := teacherTrustClient(second.certificatePEM)
	if r, e := client.Get(second.endpoint); e != nil {
		t.Fatal(e)
	} else {
		r.Body.Close()
	}
	response, err := client.Post(second.endpoint+"/api/rooms", "application/json", nil)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != http.StatusForbidden {
		t.Fatal("public room creation exposed")
	}
	response, err = client.Get(second.endpoint + "/api/capabilities")
	if err != nil {
		t.Fatal(err)
	}
	var capabilities map[string]any
	if err = json.NewDecoder(response.Body).Decode(&capabilities); err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	for _, key := range []string{"roomVoice", "remoteInput", "audioPresence", "coPlayPresence", "roomInteractions"} {
		if capabilities[key] == true {
			t.Fatalf("capability exposed: %s", key)
		}
	}

}
