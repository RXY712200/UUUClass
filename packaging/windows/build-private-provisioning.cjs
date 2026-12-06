
'use strict';
// Local-only: never include this output in an upload set.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const sha = b => crypto.createHash('sha256').update(b).digest('hex');

async function build({owner, out, privateKey}) {
  fs.mkdirSync(out, {recursive: true});

  const config = JSON.parse(fs.readFileSync(owner, 'utf8'));
  config.clientFiles = {};
  delete config.ownerOperations;

  for (const [index, p] of config.profiles.entries()) {
    delete p.liveIngress;
    delete p.appIdPool;
    delete p.hostCapability;

    for (const f of ['tlsCertPath', 'tlsKeyPath', 'relayConfigPath', 'frpcPath']) {
      if (!p[f]) continue;

      const full = p[f];
      if (!fs.existsSync(full))
        throw Error('Missing owner reference category: ' + f);

      const name = 'business-' + index + '-' + (
        f === 'tlsCertPath' ? 'client.crt' :
        f === 'tlsKeyPath' ? 'client.key' :
        f === 'relayConfigPath' ? 'frpc.toml' :
        'frpc.exe'
      );

      const b = fs.readFileSync(full);
      config.clientFiles[name] = {
        base64: b.toString('base64'),
        sha256: sha(b)
      };
      p[f] = 'embedded:' + name;

      if (f === 'tlsCertPath') {
        const ca = path.join(path.dirname(full), 'ca.crt');
        if (fs.existsSync(ca)) {
          const b = fs.readFileSync(ca);
          config.clientFiles['business-' + index + '-ca.crt'] = {
            base64: b.toString('base64'),
            sha256: sha(b)
          };
        }
      }
    }
  }

  config.clientFilesSignature = crypto.sign(
    null,
    Buffer.from(JSON.stringify(config.clientFiles)),
    privateKey
  ).toString('base64');

  fs.writeFileSync(
    path.join(out, 'owner.uuuconfig'),
    JSON.stringify(config),
    {mode: 0o600}
  );

  return {configProfiles: config.profiles.length};
}

module.exports = {build};

if (require.main === module) {
  const [owner, out, key] = process.argv.slice(2);
  build({owner, out, privateKey: fs.readFileSync(key)})
    .then(r => console.log(JSON.stringify(r)))
    .catch(e => {
      console.error(e.message);
      process.exitCode = 1;
    });
}
