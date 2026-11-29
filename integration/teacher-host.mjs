// Teacher-process transport host: a loopback HTTP(S) server owned by the
// teaching application. Production non-loopback operation requires TLS; this
// integration only enables the loopback HTTP test path explicitly.
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { createClassroomTransportServer } from "../modules/classroom-transport/src/transport.mjs";

function notFound(request, response) {
  response.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
  response.end("uuu-class classroom transport");
}

export async function startTeacherTransport({
  authority,
  host = "127.0.0.1",
  port = 0,
  tls = null,
  limits = {},
}) {
  const server = tls
    ? createHttpsServer(tls, notFound)
    : createHttpServer(notFound);
  const transport = createClassroomTransportServer({
    server,
    authority,
    limits,
    allowLoopbackHttp: !tls,
  });
  authority.setTransport(transport);
  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, host, () => {
      server.removeListener("error", reject);
      resolve();
    });
  });
  const address = server.address();
  const endpoint = `${tls ? "https" : "http"}://${host === "::1" ? "[::1]" : host}:${address.port}`;
  return {
    endpoint,
    port: address.port,
    transport,
    async close() {
      await transport.close().catch(() => {});
      if (server.listening)
        await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}
