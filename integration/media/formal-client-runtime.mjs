import {TeacherServerLink} from './server-link.mjs';
import {GrantedReceiver} from './live-receiver.mjs';

// D1 desktop-side formal host/receiver lifecycle. These are real production
// adapters; readiness is fail-closed until a full operator profile and an
// authenticated host/grant transport are present. No provider code lives here.
export function formalReadiness(profile, {transportReady = false, grantPortReady = false, sdkReady = false} = {}) {
  const missing = [];
  if (profile?.mode !== 'volcengine-vps') missing.push('formal profile');
  if (!Array.isArray(profile?.appIdPool) || profile.appIdPool.length !== 15) missing.push('15 operator AppIds');
  if (!profile?.endpoint) missing.push('endpoint');
  if (!profile?.route) missing.push('route');
  if (typeof profile?.hostCapability !== 'string' || profile.hostCapability.length < 43) missing.push('protected host capability');
  if (!profile?.liveIngress || typeof profile.liveIngress !== 'object') missing.push('live ingress');
  if (!transportReady) missing.push('authenticated teacher transport');
  if (!grantPortReady) missing.push('authenticated grant port');
  if (!sdkReady) missing.push('pinned receiver SDK');
  return {ready: missing.length === 0, missing};
}

export function createFormalTeacherLink({transport, profile}) {
  if (!profile?.hostCapability || !profile?.liveIngress) throw Error('Formal host capability/ingress missing');
  return new TeacherServerLink({transport, hostCapability: profile.hostCapability, ingressConfig: profile.liveIngress});
}

export function createFormalReceiver({port, bridgeFactory, sdkDirectory, approved = false, fixture = false, now = Date.now} = {}) {
  return new GrantedReceiver({port, bridgeFactory, sdkDirectory, approved: approved === true, fixture, now});
}
