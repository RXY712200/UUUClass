# D2 server deployment

1. Build one private bundle on Windows from the flat layout:
   `tar -cf C:\Users\rxy71\.uuuclass\deployment\private-bundle.tar -C C:\Users\rxy71\.uuuclass operator.uuuconfig owner.uuuconfig secrets/appkeys secrets/publisher-credentials secrets/provider secrets/linux-reference-map.json provider.uuuconfig.template host.uuuconfig.template ROUND3-D2-OWNER-INPUTS.md`
   The bundle contains secrets; never commit, print or publish it. Paths are stored under `secrets/`; install-server.sh flattens them into the protected `/opt/uuuclass/private/appkeys`, `publisher-credentials` and `provider` layout.
2. On the authorized Linux host:
   `sudo bash deployment/server/install-server.sh /path/private-bundle.tar /opt/uuuclass/app /opt/volcengine-rtc/SDK`
   It installs all 15 AppKeys, protected refs, host template, builds native supervisor/worker, installs optional frp/token tool, and never prints secrets.
3. Build the project JSON adapter from the official AccessToken source on the Linux host:
   `sudo bash deployment/server/build-token-tool.sh /path/official-TokenGenerator-source /opt/uuuclass/private/bin/token-tool`
   (or install an approved existing tool with `install-token-tool.sh`).
4. Fill the genuine owner/authorization fields listed in `ROUND3-D2-OWNER-INPUTS.md`; approvals stay false until authorized. After operator completion, run `node deployment/server/generate-controller-config.mjs /opt/uuuclass/private/host.uuuconfig /opt/uuuclass/private/linux-reference-map.json` to generate `controllerConfig`, the S5 config and credential map automatically.
5. After explicit authorization: `sudo bash deployment/server/start-server.sh`. It waits for an authenticated media-host connection (ready file) and fails honestly if the process exits or no connection arrives. Stop with `stop-server.sh`. Logs default `/var/log/uuuclass-media.log`.

No deployment/start was performed by this preparation.
