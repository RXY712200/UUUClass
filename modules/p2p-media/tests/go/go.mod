module github.com/TNTcraftHIM/Piik/tests/uuuclass

go 1.27.4

require github.com/TNTcraftHIM/Piik v0.0.0

require golang.org/x/text v0.43.0 // indirect

replace github.com/TNTcraftHIM/Piik => ../../upstream/piik

replace github.com/netbirdio/go-nat => ../../upstream/piik/internal/thirdparty/go-nat

replace github.com/jackpal/go-nat-pmp => ../../upstream/piik/internal/thirdparty/go-nat-pmp

replace github.com/livekit/livekit-server => github.com/TNTcraftHIM/livekit v1.13.11-0.20261018043008-c7f56b389713

replace github.com/pion/webrtc/v4 => github.com/TNTcraftHIM/pion-webrtc/v4 v4.0.0-20261029063205-6ed9e55c5935
