# Formal native ingress over the existing frp relay

The formal media host's TLS ingress binds loopback on the server and accepts only
mutual TLS with the teacher client certificate. A production installation must not
require the teacher to run an ad hoc SSH forward, so the same frp connection that
already publishes the teacher transport also carries the ingress with a `stcp`
proxy/visitor pair.

## Topology

```text
teacher frpc visitor 127.0.0.1:<ingressPort>
        |  (existing frp control connection, port 7000)
        v
frps -> server frpc stcp proxy -> 127.0.0.1:<ingressPort> (native mTLS ingress)
```

No new public port or firewall change is required: the visitor reaches the server
through the existing frp control connection and the proxy targets the server's
loopback ingress.

## Server side (frpc next to the media host)

```toml
serverAddr = "127.0.0.1"
serverPort = 7000
auth.method = "token"
auth.token = "<frps token>"

[[proxies]]
name = "uuuclass-ingress"
type = "stcp"
secretKey = "<private stcp secret>"
localIP = "127.0.0.1"
localPort = 19500
```

Run it with the same bounded service mechanism as the media host, for example:

```sh
systemd-run --unit=uuuclass-ingress-relay --collect /opt/uuuclass/private/start-ingress-relay.sh
```

where the script only execs `frpc -c .../frpc-ingress.toml`. The ingress port is
the operator-fixed port configured for the formal host (`ingressPort` in the host
configuration); it is not a public listener.

## Teacher side (existing frpc configuration)

```toml
[[visitors]]
name = "uuuclass-ingress-visitor"
type = "stcp"
serverName = "uuuclass-ingress"
secretKey = "<private stcp secret>"
bindAddr = "127.0.0.1"
bindPort = 19500
```

The teacher profile's `liveIngress` then points at `127.0.0.1:19500` with the
teacher client certificate, key and CA. The existing relay lifecycle starts this
frpc on demand before a join bundle or broadcast is prepared, so no second daemon
or manual tunnel is needed.

## Rules

- The `secretKey` is a private deployment secret: never commit it, never place it
  in a student join bundle, and rotate it with the frps token.
- Keep the proxy `localPort` identical to the formal host `ingressPort`, and the
  visitor `bindPort` identical to the teacher `liveIngress.port`.
- Attribution: the ingress remains mTLS-only and loopback-only; the stcp route
  does not widen the trust boundary or add a public listener.
