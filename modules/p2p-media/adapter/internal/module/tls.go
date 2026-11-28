package module

import (
	"crypto/tls"
	"crypto/x509"
	"errors"
	"net"
	"net/http"
	"net/url"
	"time"
)

// teacherTrustClient accepts certificate material only from the caller's trusted
// admission channel. uuu-class never downloads a certificate to establish trust.
func teacherTrustClient(certificatePEM string) (*http.Client, error) {
	if certificatePEM == "" {
		return nil, errors.New("authenticated teacher certificate material is required")
	}
	roots := x509.NewCertPool()
	if !roots.AppendCertsFromPEM([]byte(certificatePEM)) {
		return nil, errors.New("invalid teacher certificate material")
	}
	return &http.Client{Transport: &http.Transport{TLSClientConfig: &tls.Config{MinVersion: tls.VersionTLS12, RootCAs: roots}}, Timeout: 8 * time.Second}, nil
}

func viewerTrustClient(endpoint, certificatePEM string, testOnlyLoopback bool) (*http.Client, error) {
	parsed, err := url.Parse(endpoint)
	if err != nil {
		return nil, err
	}
	if parsed.Scheme == "https" {
		return teacherTrustClient(certificatePEM)
	}
	if testOnlyLoopback && parsed.Scheme == "http" && net.ParseIP(parsed.Hostname()).IsLoopback() {
		return &http.Client{Timeout: 8 * time.Second}, nil
	}
	return nil, errors.New("HTTPS and authenticated teacher certificate material are required; plaintext is test-only loopback")
}
