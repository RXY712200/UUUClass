# D2 server deployment

1. Owner builds one private bundle from Windows:
   `tar -cf C:\Users\rxy71\.uuuclass\deployment\private-bundle.tar -C C:\Users\rxy71\.uuuclass operator.uuuconfig owner.uuuconfig secrets\appkeys secrets\publisher-credentials secrets\provider secrets\linux-reference-map.json provider.uuuconfig.template host.uuuconfig.template ROUND3-D2-OWNER-INPUTS.md`
   No AppKey values are printed.
2. Authorized Linux host:
   `sudo bash deployment/server/install-server.sh /path/private-bundle.tar /opt/uuuclass/app /opt/volcengine-rtc/SDK`
   The script installs all 15 AppKeys, protected refs, host template, builds native supervisor/worker, installs optional frp/token tool, and never prints secrets.
3. Install the official token generator:
   `sudo bash deployment/server/install-token-tool.sh /path/official-token-tool`
4. Fill the missing host/provider/operator fields listed in `ROUND3-D2-OWNER-INPUTS.md`; approvals remain false until authorization.
5. After explicit authorization: `sudo bash deployment/server/start-server.sh`; stop with `stop-server.sh`. Logs default `/var/log/uuuclass-media.log`.

No deployment/start was performed by this preparation.
