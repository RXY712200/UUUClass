
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const engine = require('./app/packaging/windows/components.cjs');

const sha = b =>
  crypto.createHash('sha256').update(b).digest('hex');

function safe(root, name) {
  engine.relative(name);
  const out = path.join(root, name);
  engine.noLinks(out);
  return out;
}

function clientConfig(raw, dataDir) {
  const value = JSON.parse(raw.replace(/^\uFEFF/, ''));

  if (value.schema !== 'uuuclass.server-profile/1' ||
      !Array.isArray(value.profiles) ||
      value.profiles.length > 50)
    throw Error('配置文件格式无效');

  const { validateProfile } = require('./app/server-profiles.cjs');

  const signed = value.clientFilesSignature &&
    crypto.verify(
      null,
      Buffer.from(JSON.stringify(value.clientFiles)),
      require('./update-defaults.json').publicKeyPem,
      Buffer.from(value.clientFilesSignature, 'base64')
    );

  const fields = [
    'tlsCertPath',
    'tlsKeyPath',
    'relayConfigPath',
    'frpcPath'
  ];

  const requiredFiles = new Set();

  for (const profile of value.profiles) {
    for (const field of fields) {
      const ref = profile[field];

      if (typeof ref === 'string' && ref.startsWith('embedded:')) {
        const name = ref.slice(9);
        requiredFiles.add(name);

        if (field === 'tlsCertPath') {
          const ca = /^business-\d+-client\.crt$/.test(name)
            ? name.replace('client.crt', 'ca.crt')
            : 'ca.crt';

          if (value.clientFiles?.[ca])
            requiredFiles.add(ca);
        }
      }
    }
  }

  if (value.clientFiles) {
    const folder = path.join(
      dataDir,
      'deployment-files',
      sha(Buffer.from(JSON.stringify(value.clientFiles)))
    );

    engine.noLinks(folder);
    fs.mkdirSync(folder, { recursive: true });

    for (const name of requiredFiles) {
      const entry = value.clientFiles[name];

      if (!/^[A-Za-z0-9_.-]+$/.test(name) ||
          !entry ||
          typeof entry.base64 !== 'string')
        throw Error('配置附件无效');

      const b = Buffer.from(entry.base64, 'base64');

      if (b.length > 32 * 1024 * 1024 || sha(b) !== entry.sha256)
        throw Error('配置附件损坏');

      if (/\.(exe|dll)$/i.test(name) && !signed)
        throw Error('程序附件需要发行者签名');

      fs.writeFileSync(safe(folder, name), b, { mode: 0o600 });
    }
  }

  const profiles = value.profiles.map(p => {
    const result = {};

    for (const k of [
      'id', 'name', 'mode', 'endpoint', 'port', 'route',
      'trust', ...fields
    ]) {
      if (p[k] !== undefined)
        result[k] = p[k];
    }

    for (const field of fields) {
      const ref = result[field];
      if (!ref) continue;

      if (ref.startsWith('embedded:')) {
        const name = ref.slice(9);

        if (!value.clientFiles?.[name])
          throw Error('配置缺少所引用的本地文件');

        if (field === 'frpcPath' && !signed)
          throw Error('frpc 程序附件需要发行者签名');

        const folder = path.join(
          dataDir,
          'deployment-files',
          sha(Buffer.from(JSON.stringify(value.clientFiles)))
        );

        result[field] = safe(folder, name);
      } else if (!path.isAbsolute(ref) || !fs.existsSync(ref)) {
        throw Error('配置引用的本地文件不可用，请使用可移植配置');
      }
    }

    return validateProfile(result);
  });

  return JSON.stringify({
    schema: value.schema,
    selectedId: value.selectedId,
    profiles
  });
}

async function importFile(file, { role, dataDir, importConfig } = {}) {
  if (role !== 'teacher')
    throw Error('学生端不能导入所有者部署配置');

  if (path.extname(file).toLowerCase() !== '.uuuconfig')
    throw Error('请选择 .uuuconfig 教师部署配置');

  if (fs.statSync(file).size > 64 * 1024 * 1024)
    throw Error('配置文件过大');

  const config = clientConfig(
    fs.readFileSync(file, 'utf8'),
    dataDir
  );

  const result = await importConfig(config);

  return {
    configuration: true,
    restartRequired: result?.restartRequired === true,
    message: '导入成功，部署配置已保存。'
  };
}

module.exports = { clientConfig, importFile, sha };
