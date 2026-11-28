package module

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"net"
	"net/url"
	"strings"

	"github.com/TNTcraftHIM/Piik/internal/app/nativecapture"
	"github.com/TNTcraftHIM/Piik/internal/server/protocol"
)

const (
	DefaultVideoWidth    = 1920
	DefaultVideoHeight   = 1080
	DefaultVideoFPS      = 10
	DefaultVideoBitrate  = 1_000_000
	DefaultRelayFanout   = 3
	DefaultLocalSTUNPort = 3478
	MaxRequestBytes      = 1 << 20
)

type BindParams struct {
	Address           string `json:"address"`
	Port              int    `json:"port"`
	AdvertisedAddress string `json:"advertisedAddress"`
}

type VideoParams struct {
	Width                 int    `json:"width"`
	Height                int    `json:"height"`
	Framerate             int    `json:"framerate"`
	Bitrate               int    `json:"bitrate"`
	Codec                 string `json:"codec"`
	DegradationPreference string `json:"degradationPreference"`
}

type RelayPolicy struct {
	Enabled                bool     `json:"enabled"`
	Capacity               int      `json:"capacity"`
	Class                  string   `json:"class"`
	PreferredParentPeerIDs []string `json:"preferredParentPeerIds"`
}

type NATParams struct {
	LocalSTUN      *bool    `json:"localStun"`
	LocalSTUNPort  int      `json:"localStunPort"`
	STUNSurveyURLs []string `json:"stunSurveyUrls"`
	PortMapping    bool     `json:"portMapping"`
}

type HostStartParams struct {
	TestOnlyLoopback bool                        `json:"testOnlyLoopback"`
	ClassroomID      string                      `json:"classroomId"`
	Source           nativecapture.CaptureTarget `json:"source"`
	Bind             BindParams                  `json:"bind"`
	Video            VideoParams                 `json:"video"`
	Relay            RelayPolicy                 `json:"relay"`
	NAT              NATParams                   `json:"nat"`
	Presentation     *bool                       `json:"presentation"`
	DisplayName      string                      `json:"displayName"`
	// RequireParticipantAuthorization enables the per-participant admission
	// credential in addition to the shared room grant.
	RequireParticipantAuthorization bool `json:"requireParticipantAuthorization"`
	// Synthetic selects the verification-only 640x360 VP8 capture provider. It
	// is never a production fallback and must be requested explicitly.
	Synthetic bool `json:"synthetic"`
}

type ViewerJoinParams struct {
	TeacherCertificatePEM string      `json:"teacherCertificatePem"`
	TestOnlyLoopback      bool        `json:"testOnlyLoopback"`
	ClassroomID           string      `json:"classroomId"`
	Endpoint              string      `json:"endpoint"`
	RoomID                string      `json:"roomId"`
	ViewerGrant           string      `json:"viewerGrant"`
	InviteURL             string      `json:"inviteUrl"`
	DisplayName           string      `json:"displayName"`
	ParticipantID         string      `json:"participantId"`
	ParticipantToken      string      `json:"participantToken"`
	Relay                 RelayPolicy `json:"relay"`
	Presentation          *bool       `json:"presentation"`
}

type CapabilityClass string

const (
	CapabilityPreferred   CapabilityClass = "preferred"
	CapabilityFallback    CapabilityClass = "fallback"
	CapabilityUnavailable CapabilityClass = "unavailable"
)

func parseCapabilityClass(value string) (CapabilityClass, error) {
	switch CapabilityClass(strings.ToLower(strings.TrimSpace(value))) {
	case "", "auto":
		return CapabilityFallback, nil
	case CapabilityPreferred:
		return CapabilityPreferred, nil
	case CapabilityFallback:
		return CapabilityFallback, nil
	case CapabilityUnavailable:
		return CapabilityUnavailable, nil
	default:
		return "", fmt.Errorf("unknown capability class %q", value)
	}
}

func defaultVideoParams() VideoParams {
	return VideoParams{
		Width: DefaultVideoWidth, Height: DefaultVideoHeight,
		Framerate: DefaultVideoFPS, Bitrate: DefaultVideoBitrate,
		Codec: "auto", DegradationPreference: "maintain-resolution",
	}
}

func (v *VideoParams) applyDefaults() {
	if v.Width == 0 {
		v.Width = DefaultVideoWidth
	}
	if v.Height == 0 {
		v.Height = DefaultVideoHeight
	}
	if v.Framerate == 0 {
		v.Framerate = DefaultVideoFPS
	}
	if v.Bitrate == 0 {
		v.Bitrate = DefaultVideoBitrate
	}
	if strings.TrimSpace(v.Codec) == "" {
		v.Codec = "auto"
	}
	if strings.TrimSpace(v.DegradationPreference) == "" {
		v.DegradationPreference = "maintain-resolution"
	}
	v.Codec = strings.ToLower(strings.TrimSpace(v.Codec))
}

func (v VideoParams) validate() error {
	if !nativecapture.ValidVideoFormat(uint32(v.Width), uint32(v.Height), uint32(v.Framerate)) {
		return errors.New("video dimensions or frame rate are outside the capture contract")
	}
	if v.Bitrate < 100_000 || v.Bitrate > nativecapture.MaxVideoBitrate {
		return errors.New("video bitrate is outside the capture contract")
	}
	switch v.Codec {
	case "auto", "h264", "vp8":
	default:
		return errors.New("video codec must be auto, h264 or vp8")
	}
	switch v.DegradationPreference {
	case "maintain-resolution", "balanced", "maintain-framerate":
	default:
		return errors.New("degradationPreference is unsupported")
	}
	return nil
}

func (v VideoParams) nativeProfile() nativecapture.VideoProfile {
	return nativecapture.VideoProfile{
		Width: uint32(v.Width), Height: uint32(v.Height),
		Framerate: uint32(v.Framerate), Bitrate: uint32(v.Bitrate),
		Preference: v.DegradationPreference,
	}
}

func defaultRelayPolicy() RelayPolicy {
	return RelayPolicy{Enabled: true, Capacity: DefaultRelayFanout, Class: string(CapabilityFallback)}
}

func (r *RelayPolicy) applyDefaults() {
	if r.Capacity == 0 {
		r.Capacity = DefaultRelayFanout
	}
	if strings.TrimSpace(r.Class) == "" {
		r.Class = string(CapabilityFallback)
	}
}

func (r RelayPolicy) validateHost() error {
	if r.Capacity < 2 || r.Capacity > 3 {
		// The upstream native Source reserves one physical slot for the single
		// route transition. A one-child host cannot prepare that transition and
		// reports "native media source capacity is exhausted".
		return errors.New("relay capacity must be between 2 and 3 for the native single-representation host path")
	}
	if _, err := parseCapabilityClass(r.Class); err != nil {
		return err
	}
	if len(r.PreferredParentPeerIDs) > 8 {
		return errors.New("preferredParentPeerIds accepts at most eight entries")
	}
	return nil
}

func (r RelayPolicy) validateViewer() error {
	if r.Capacity < 0 || r.Capacity > 3 {
		return errors.New("relay capacity must be between 0 and 3 for the native single-representation path")
	}
	if _, err := parseCapabilityClass(r.Class); err != nil {
		return err
	}
	if len(r.PreferredParentPeerIDs) > 8 {
		return errors.New("preferredParentPeerIds accepts at most eight entries")
	}
	for _, peerID := range r.PreferredParentPeerIDs {
		if len(peerID) < 8 || len(peerID) > 128 {
			return errors.New("preferred parent identity is malformed")
		}
	}
	return nil
}

func (n *NATParams) applyDefaults() {
	if n.LocalSTUN == nil {
		enabled := true
		n.LocalSTUN = &enabled
	}
	if n.LocalSTUNPort == 0 {
		n.LocalSTUNPort = DefaultLocalSTUNPort
	}
}

func (n NATParams) validate() error {
	if n.LocalSTUNPort < 0 || n.LocalSTUNPort > 65535 {
		return errors.New("localStunPort is out of range")
	}
	if len(n.STUNSurveyURLs) != 0 && len(n.STUNSurveyURLs) != 3 {
		return errors.New("stunSurveyUrls must contain exactly three STUN URLs when supplied")
	}
	for _, raw := range n.STUNSurveyURLs {
		if !validSTUNURL(raw) {
			return fmt.Errorf("invalid STUN URL %q", raw)
		}
	}
	return nil
}

// punchServerURLs builds the exact three-destination Piik survey from the
// ordinary ICE base plus the two auxiliary URLs. It never invents a destination
// and never turns two observations into a prediction claim.
func punchServerURLs(servers []protocol.IceServer, auxiliary []string) []string {
	if len(auxiliary) != 2 {
		return nil
	}
	var base string
	for _, server := range servers {
		urls := append([]string{}, server.URLs.List...)
		if len(urls) == 0 && server.URLs.Single != "" {
			urls = []string{server.URLs.Single}
		}
		for _, raw := range urls {
			if strings.HasPrefix(strings.ToLower(raw), "stun:") {
				base = raw
				break
			}
		}
		if base != "" {
			break
		}
	}
	if base == "" {
		return nil
	}
	values := []string{base}
	seen := map[string]struct{}{base: {}}
	for _, raw := range auxiliary {
		if _, duplicate := seen[raw]; duplicate {
			continue
		}
		seen[raw] = struct{}{}
		values = append(values, raw)
	}
	if len(values) != 3 {
		return nil
	}
	return values
}

func validSTUNURL(raw string) bool {
	if !strings.HasPrefix(strings.ToLower(raw), "stun:") {
		return false
	}
	authority := raw[strings.IndexByte(raw, ':')+1:]
	if authority == "" || strings.ContainsAny(authority, "/\\?# \t\r\n") {
		return false
	}
	parsed, err := url.Parse("http://" + authority)
	if err != nil || parsed.Hostname() == "" || parsed.User != nil ||
		parsed.Port() == "" || parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" {
		return false
	}
	port, err := net.LookupPort("udp", parsed.Port())
	return err == nil && port > 0
}

func decodeParams(raw json.RawMessage, target any) error {
	if len(bytes.TrimSpace(raw)) == 0 {
		raw = []byte("{}")
	}
	decoder := json.NewDecoder(bytes.NewReader(raw))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		return fmt.Errorf("invalid params: %w", err)
	}
	var trailing any
	if err := decoder.Decode(&trailing); err == nil {
		return errors.New("invalid params: trailing data")
	}
	return nil
}

// ProfileStatus is the public, serializable video profile.
type ProfileStatus struct {
	Width                 int    `json:"width"`
	Height                int    `json:"height"`
	Framerate             int    `json:"framerate"`
	Bitrate               int    `json:"bitrate"`
	Codec                 string `json:"codec"`
	DegradationPreference string `json:"degradationPreference"`
}

func (v VideoParams) status(codec string) ProfileStatus {
	if codec == "" {
		codec = v.Codec
	}
	return ProfileStatus{
		Width: v.Width, Height: v.Height, Framerate: v.Framerate,
		Bitrate: v.Bitrate, Codec: codec, DegradationPreference: v.DegradationPreference,
	}
}
