'use strict';
const fs=require('node:fs'),path=require('node:path');
const {loadProvisioning,verifyPassword,createMaintenance}=require('./maintenance.cjs');
function createClassroomAdmin({classroom,gateway,userData,connections=()=>({})}){
 const grants=new Map(),attempts=new Map(),maintenance=createMaintenance({userData});
 const policyFile=path.join(userData,'administrator-authorizations.json');
 function permitted(record){
  let policy;try{policy=JSON.parse(fs.readFileSync(policyFile,'utf8'));}catch{return false;}
  return policy.classroomId===record.classroomId&&Array.isArray(policy.identities)&&policy.identities.includes(record.identityId);
 }
 function current(record){const c=classroom.current();if(c.ended||c.id!==record.classroomId||c.sessions[record.identityId]!==record.domainToken||!record.connected||!record.socketId||!permitted(record))throw Error('Administrator identity is not authorized by the teacher');return c;}
 function authorize(record,password){current(record);const now=Date.now(),times=(attempts.get(record.sessionId)||[]).filter(t=>now-t<60000);if(times.length>=5)throw Error('Too many maintenance attempts');times.push(now);attempts.set(record.sessionId,times);if(!verifyPassword(loadProvisioning(userData),password))throw Error('Maintenance authentication failed');grants.set(record.sessionId,{classroom:record.classroomId,identity:record.identityId});attempts.delete(record.sessionId);return {authorized:true,classroomId:record.classroomId,identityId:record.identityId};}
 function requireGrant(record){const c=current(record),g=grants.get(record.sessionId);if(!g||g.classroom!==record.classroomId||g.identity!==record.identityId)throw Error('Administrator authentication required');return c;}
 function view(record){const c=requireGrant(record);const result=gateway.teacherState(structuredClone(classroom.s));result.classes=result.classes.filter(x=>x.id===c.id);for(const x of result.classes){x.sessions=Object.fromEntries(Object.keys(x.sessions||{}).map(id=>[id,true]));delete x.resumeCredentials;delete x.resume;delete x.challenges;x.liveConnections=connections(c.id);}delete result.receipts;result.library=[];return result;}
 return {authorize,view,correct(record,args,receipt){requireGrant(record);const result=maintenance.correct({classroom,classroomId:record.classroomId,action:args.action,payload:args.payload,receipt});return {ok:true,action:result.action,audit:result.audit};},forget:session=>{grants.delete(session);attempts.delete(session);}};
}
module.exports={createClassroomAdmin};
