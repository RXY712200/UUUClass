"""Single S5 scheduler. The native supervisor alone owns media worker processes."""
import concurrent.futures, time, uuid, math, random
from s5_runtime import MemoryPolicy, Presence, MiB

class Scheduler:
    def __init__(self,config,ledger,control,emit,lease_seconds=60,period='owner-allocation',clock=time.monotonic,wall=time.time,live=False,resolver=None,break_before_make=True,scope=None,formal=False,formal_max_budget=None):
        if not 10<=lease_seconds<=3600: raise ValueError('bounded host lease required')
        if live and not formal and (lease_seconds>60 or any(a['status']=='provisioned' and a['budget_minutes']>8 for a in config.apps.values())):raise ValueError('live experiment cap')
        if formal and (not live or len([a for a in config.apps.values() if a['status']=='provisioned'])!=15):raise ValueError('formal 15-slot pool required')
        self.formal=formal
        if formal and formal_max_budget is None: formal_max_budget=int(__import__('os').environ.get('UUUCLASS_FORMAL_TOTAL_BUDGET','100000'))
        self.formal_max_budget=formal_max_budget
        self.formal_max_per_app=int(__import__('os').environ.get('UUUCLASS_FORMAL_MAX_BUDGET_PER_APP','100000'))
        if formal:
            provisioned=[a for a in config.apps.values() if a['status']=='provisioned']
            if any(a['budget_minutes']>self.formal_max_per_app for a in provisioned):raise ValueError('formal per-app budget above policy')
            if sum(a['budget_minutes'] for a in provisioned)>int(formal_max_budget):raise ValueError('formal total budget above policy')
        ledger.recover() # Charge and fence every unresolved previous process interval.
        self.break_before_make=break_before_make;self.migrations={};self.provider_blocked=ledger.blocked()
        self.scope=scope
        if scope:ledger.open_scope(scope)
        self.config,self.ledger,self.control,self.emit=config,ledger,control,emit
        self.clock,self.wall,self.period=clock,wall,period
        self.lease,self.live,self.resolver=lease_seconds,live,resolver
        self.formal=formal
        self.deadline=clock()+lease_seconds
        self.workers,self.viewers,self.demands,self.generations={},{},{},{}
        self.viewer_fences={};self.departures={}
        self.presence=Presence(); self.policy=None; self.sample=None
        self.executor=concurrent.futures.ThreadPoolExecutor(max_workers=1)
        self.pending=None; self.stopping=False; self.failed=False
        self.startup_peak=40*MiB
        self.last_idle=clock(); self.events=0
    def event(self,name,**data):
        self.events+=1; self.emit(dict(event=name,at=self.clock(),sequence=self.events,**data))
    def _rpc(self,op,w,reason=''):
        if self.pending: return False
        if op=='DRAIN':self._fence_worker(w,reason)
        cfg='-'
        if op=='ADD' and self.live:
            try:
                if not self.resolver:raise ValueError('trusted credential resolver required')
                cfg=self.resolver.resolve(w['app'])
            except Exception:
                self.provider_blocked.add(w['id']);self.ledger.block(w['id'],'credential-unavailable')
                self.ledger.commit(w['id'],w['reservation'],uncertain=True);self.workers.pop(w['id'],None)
                self.event('workerStartFailed',worker=w['id'],outcome='CREDENTIALS_UNAVAILABLE');return False
        future=self.executor.submit(self.control.request,op,w['id'],w['generation'],cfg,int(self.lease),0)
        self.pending=(future,op,w,reason)
        self.event('workerOperation',op=op,worker=w['id'],generation=w['generation'],reason=reason)
        return True
    def remaining(self,a): return self.ledger.remaining(a['app_id'],a['budget_minutes'],self.period)/a['budget_minutes']
    def _fence_worker(self,w,reason):
        w['draining']=True
        for v in self._occupants(w):
            if v['state']!='stopping':
                v['state']='stopping';self.event('mediaStopRequired',viewer=v['viewer'],worker=w['id'],generation=v['generation'],reason=reason)
    def _eligible(self,a):
        current=self.config.apps.get(a['app_id'])
        return current and current['status']=='provisioned' and current==a and a['app_id'] not in self.provider_blocked and (self.formal or not self.live or a['budget_minutes']<=8)
    def request(self,q):
        # Caller is the inherited authenticated host capability, not an arbitrary viewer.
        # IDs here are opaque media bindings, never student names/attendance identifiers.
        op=q.get('op'); now=self.clock()
        if op=='demand':
            if self.stopping or now>=self.deadline:return False
            if self.scope and q.get('classroom')!=self.scope['classroom']:return False
            required=('viewer','classroom','session','generation')
            if any(k not in q for k in required) or type(q['generation']) is not int or q['generation']<1: return False
            if any(type(q[k]) is not str or not 0<len(q[k])<=128 for k in required[:-1]): return False
            v=q['viewer']; old=self.viewers.get(v) or self.demands.get(v)
            if old:
                return all(old[k]==q[k] for k in required) # Identical intent, no implicit takeover.
            fence=self.viewer_fences.get(v)
            if fence and q['generation']<=fence: return False
            if v not in self.viewer_fences and len(self.viewer_fences)>=4096: return False
            if self.stopping or len(self.viewers)+len(self.demands)>=120: return False
            self.viewer_fences[v]=q['generation']
            self.demands[v]={k:q[k] for k in required}|{'requested_at':now,'join_order':q.get('joinOrder',now)}; self.event('mediaDemand',viewer=v); return True
        if op in ('release','occupancyUnknown','cancelSession'):
            waiting=self.demands.get(q.get('viewer'))
            if waiting and all(q.get(k)==waiting[k] for k in ('classroom','session','generation')):
                self.departures[q['viewer']]=tuple(waiting.get(k) for k in ('classroom','session','generation','worker'))
                self.demands.pop(q['viewer'],None);return True
            migration=self.migrations.get(q.get('viewer'))
            if op=='cancelSession' and migration and all(q.get(k)==migration[k] for k in ('classroom','session','generation')):
                del self.migrations[q['viewer']]
            departed=self.departures.get(q.get('viewer'))
            if op in ('release','cancelSession') and departed and all(q.get(k)==departed[i] for i,k in enumerate(('classroom','session','generation','worker')) if op=='release' or k!='worker'):return True
            v=self.viewers.get(q.get('viewer'))
            required=('classroom','session','generation') if op=='cancelSession' else ('classroom','session','generation','worker')
            if not v or any(q.get(k)!=v[k] for k in required): return False
            if op=='cancelSession' and self.ledger.grant_state(v['reservation']) in (None,'retired'):
                self._release(v,'retired-session-no-live-grant');return True
            if op in ('occupancyUnknown','cancelSession'):
                v['state']='unknown';v['leave_uncertain']=True;v['session_cancelled']=op=='cancelSession';return True
            if not v.get('access_revoked') and (self.ledger.grant_state(v['reservation']) not in (None,'retired') or self.live and self.ledger.grant_state(v['reservation'])!='retired'):return False
            self._release(v,'confirmed-release'); return True
        if op=='grantAccessRevoked':
            if q.get('accessRevoked') is not True or q.get('operationId')!=q.get('id'):return False
            charge=self.ledger.grant_charge(q.get('id'))
            if not charge:return False
            # Only the authenticated grant authority sends this after exact provider
            # ban + departure verification. Financial liability is left untouched.
            self.ledger.grant_finish(q['id'],q['id'],confirmed=q.get('confirmedRetirement') is True)
            for v in list(self.viewers.values()):
                if v['reservation']==charge:
                    v['access_revoked']=True
                    if v.get('session_cancelled') or v['state']=='releasing':self._release(v,'provider-access-revoked')
            return True
        if op in ('grantReserve','grantUncertain','grantSettle'):
            return self.grant_request(q)
        if op=='usageObservation':
            app_id=q.get('app_id');a=self.config.apps.get(app_id)
            if not a:return False
            if q.get('status')=='verified':
                if not self.ledger.reconcile(app_id,q.get('watermark'),q.get('seconds'),self.period,q.get('observed'),q.get('covered',())):return self.request({'op':'quotaStop','app_id':app_id})
                if q.get('hardExhausted') is False and self.ledger.remaining(app_id,a['budget_minutes'],self.period)*60>=2*(max(1,self.deadline-now)+40):
                    if self.ledger.unblock_verified(app_id):self.provider_blocked.discard(app_id)
                    return True # Never clears stopping or resumes a retired broadcast.
            return self.request({'op':'quotaStop','app_id':app_id})
        if op=='resourceVerified':
            # The agent confirms no owned worker process remains for this app. Only
            # resource-proven grants are retired (the stopped publisher, or viewers
            # whose coverage already expired); a remote viewer's live right is never
            # discarded from a VPS process scan. Unsettled charges stay in the ledger.
            app_id=q.get('app_id')
            if app_id not in self.config.apps or q.get('workerProcessGone') is not True or q.get('previousControllerExited') is not True:return False
            previous=q.get('previousScope')
            if self.scope and (previous==self.scope or not self.ledger.scope_retired(previous)):return False
            if app_id in self.workers:return False
            self.ledger.retire_resource_grants(app_id,int(self.wall()*1000),previous)
            if self.ledger.unblock_resource(app_id):
                self.provider_blocked.discard(app_id);self.event('resourceReclaimed',app=app_id);return {'reusable':True}
            return {'reusable':False}
        if op=='quotaStop':
            app_id=q.get('app_id')
            if app_id and app_id not in self.config.apps:return False
            for blocked in ([app_id] if app_id else list(self.config.apps)):
                self.provider_blocked.add(blocked);self.ledger.block(blocked,'allowance-cutoff')
            for w in self.workers.values():
                if not app_id or w['id']==app_id:
                    w['draining']=True;w['state']='rollback'
                    for v in self._occupants(w):
                        v['state']='stopping'
                        self.event('mediaStopRequired',viewer=v['viewer'],worker=w['id'],generation=v['generation'],reason='allowance-cutoff')
            safe=any(a['app_id'] not in self.provider_blocked and a['status']=='provisioned' and not self.ledger.overdrawn(a['app_id'],a['budget_minutes'],self.period) and ((a['app_id'] in self.workers and not self.workers[a['app_id']]['draining'] and self.workers[a['app_id']]['state']=='ready') or self.ledger.remaining(a['app_id'],a['budget_minutes'],self.period)*60>=2*(max(1,self.deadline-now)+40)) for a in self.config.apps.values())
            if not app_id or not safe:
                self.stop_all('allowance-cutoff');self.event('broadcastAllowanceStopped',reason='allowance-cutoff')
            return True
        if op in ('promptStarted','promptDelivered','promptResponse'):
            v=self.viewers.get(q.get('viewer')) or self.migrations.get(q.get('viewer'))
            if not v: return False
            binding=(v['classroom'],v['worker'],v['viewer'],v['session'],v['generation'])
            if any(q.get(k)!=v[k] for k in ('classroom','worker','viewer','session','generation')): return False
            if op=='promptStarted':
                c=self.presence._match(q.get('challenge'),binding);until=q.get('until')
                if not c or c.response!='pending' or type(until) is not int or not 0<until-int(self.wall()*1000)<=300000:return False
                c.deadline=now+(until-self.wall()*1000)/1000;return True
            if op=='promptDelivered': return self.presence.delivered(q.get('challenge'),binding,now)
            result=self.presence.respond(q.get('challenge'),binding,q.get('answer'),now)
            self.event('promptOutcome',viewer=v['viewer'],outcome=result)
            if result=='yes':
                if self.break_before_make and v['viewer'] in self.migrations:
                    v['confirmed']=True
                else:v['protected']=True
            return result in ('yes','no','timeout')
        if op=='drain':
            w=self.workers.get(q.get('worker'))
            if not w: return False
            w['draining']=True; self.event('workerDraining',worker=w['id']); return True
        if op=='stop': self.stop_all('host-stop'); return True
        if op=='reload':
            self.config.load(); return True
        return False
    def stop_all(self,reason):
        if not self.stopping:
            for v in self.viewers.values():
                v['state']='stopping';self.event('mediaStopRequired',viewer=v['viewer'],worker=v['worker'],generation=v['generation'],reason=reason)
        self.stopping=True;self.demands.clear();self.ledger.stop_scope(self.scope)
    def grant_request(self,q):
        self.last_grant_refusal=''
        if q.get('op') in ('grantUncertain','grantSettle'):
            if q['op']=='grantSettle' and q.get('confirmedRetirement') is not True:return False
            result=self.ledger.grant_finish(q.get('id'),q.get('operationId'),confirmed=q['op']=='grantSettle' and q.get('confirmedRetirement') is True)
            if result and q['op']=='grantSettle':
                for v in self.migrations.values():
                    if v.get('local_stopped') and self.ledger.grant_state(v['reservation'])=='retired':v['old_stopped']=True
                # A confirmed retirement completes the resource proof for this slot;
                # the charge itself stays in the ledger exactly as settled above.
                app_id=self.ledger.grant_app(q.get('id'))
                if app_id and self.ledger.unblock_resource(app_id):self.provider_blocked.discard(app_id)
            return result
        if self.stopping or self.clock()>=self.deadline or not self.scope:self.last_grant_refusal="stopping-clock-scope";return False
        b=q.get('binding',{});w=self.workers.get(q.get('workerId'))
        if not isinstance(b,dict) or not w or w['state']!='ready' or w['draining'] or not self._eligible(w['app']):self.last_grant_refusal="worker";return False
        if b.get('classroomId')!=self.scope['classroom'] or b.get('broadcastId')!=self.scope['broadcast'] or b.get('broadcastGeneration')!=self.scope['broadcastGeneration'] or b.get('workerGeneration')!=w['generation']:self.last_grant_refusal="scope";return False
        if any(type(b.get(k)) is not str or not 1<=len(b[k])<=256 for k in ('classroomId','sessionId','participantId','broadcastId')) or any(type(b.get(k)) is not int or b[k]<1 for k in ('broadcastGeneration','subscriptionGeneration','workerGeneration')):self.last_grant_refusal="binding-types";return False
        role=q.get('role')
        if role=='viewer':
            v=self.viewers.get(b['participantId'])
            if not v or v['state']!='assigned' or v['worker']!=w['id'] or v['classroom']!=b['classroomId'] or v['session']!=b['sessionId'] or v['generation']!=b['subscriptionGeneration']:self.last_grant_refusal="viewer";return False
            charge=v['reservation']
        elif role=='publisher':charge=w['reservation']
        now=int(self.wall()*1000)
        coverage_max = int(__import__('os').environ.get('UUUCLASS_FORMAL_GRANT_COVERAGE_MS','3600000')) if self.formal else 100000
        if type(q.get('fromMs')) is not int or not now-10000<=q['fromMs']<=now or type(q.get('coverageUntilMs')) is not int or not now+40000<q['coverageUntilMs']<=now+coverage_max:self.last_grant_refusal="time";return False
        if type(q.get('participantSeconds')) is not int or q['participantSeconds']<(q['coverageUntilMs']-q['fromMs']+999)//1000:self.last_grant_refusal="participant";return False
        existing_charge=self.ledger.grant_charge(q.get('operationId'))
        if existing_charge:
            # Replay/retry must not repoint the current assignment. Only the
            # already-current operation for this viewer is idempotent.
            if role=='viewer' and existing_charge != v['reservation']:
                return False
            charge=existing_charge
        elif role=='viewer' and (q.get('renewal') is True or self.ledger.grant_state(charge)=='retired' or v.get('access_revoked') or self.ledger.grant_expired(charge,now)):
            self.last_grant_refusal=''
            if self.ledger.grant_state(charge)!='retired' and not v.get('access_revoked') and not self.ledger.grant_expired(charge,now):
                self.last_grant_refusal='old_grant_'+str(self.ledger.grant_state(charge));return False
            newop=uuid.uuid4().hex
            if not self.ledger.reserve(w['app']['app_id'],newop,int(q['participantSeconds']),w['app']['budget_minutes'],'viewer',self.period,q['fromMs']/1000.0):
                self.last_grant_refusal='new_reserve:remaining='+str(self.ledger.remaining(w['app']['app_id'],w['app']['budget_minutes']))+':budget='+str(w['app']['budget_minutes'])+':seconds='+str(q['participantSeconds']);return False
            bound=self.ledger.grant_bind(q,newop,w['app']['app_id'],role,w['id'],b)
            if not bound:
                self.last_grant_refusal='new_bind'
                self.ledger.commit(w['app']['app_id'],newop,uncertain=True)
                self.provider_blocked.add(w['app']['app_id'])
                return False
            v['reservation']=newop
            v['access_revoked']=False
            return bound
        return self.ledger.grant_bind(q,charge,w['app']['app_id'],role,w['id'],b) or False
    def _release(self,v,reason):
        self.departures[v['viewer']]=tuple(v.get(k) for k in ('classroom','session','generation','worker'))
        self.ledger.commit(v['app'],v['reservation'],uncertain=v.get('leave_uncertain',False))
        del self.viewers[v['viewer']]
        w=self.workers.get(v['worker'])
        if w: w['empty_since']=self.clock()
        self.event('mediaReleased',viewer=v['viewer'],reason=reason,easyRejoin=True)
    def _occupants(self,w): return [v for v in self.viewers.values() if v['worker']==w['id']]
    def _assign(self,v,w):
        if self.stopping or w['state']!='ready' or w['draining'] or not self._eligible(w['app']):return False
        a=w['app']; start=math.floor(self.wall()-1); end=math.ceil(self.wall()+max(1,self.deadline-self.clock())+40); duration=end-start
        if self.ledger.remaining(a['app_id'],a['budget_minutes'],self.period)*60<duration:return False
        op=uuid.uuid4().hex
        if not self.ledger.reserve(a['app_id'],op,duration,a['budget_minutes'],'viewer',self.period,start):
            self.event('allowanceRefused',app=a['app_id'],kind='viewer'); return False
        data=dict(v,worker=w['id'],app=a['app_id'],reservation=op,state='assigned',protected=False,reservation_from_ms=start*1000,reservation_until_ms=end*1000)
        self.viewers[v['viewer']]=data; self.demands.pop(v['viewer'],None)
        self.event('mediaAssignment',viewer=v['viewer'],worker=w['id'],appId=a['app_id'],generation=v['generation'],workerGeneration=w['generation'],leaseEndsAt=self.deadline,remainingMs=max(0,int((self.deadline-self.clock())*1000)),deadlineEpochMs=int((self.wall()+max(0,self.deadline-self.clock()))*1000))
        return True
    def _finish(self):
        if not self.pending or not self.pending[0].done(): return
        f,op,w,reason=self.pending; self.pending=None
        try: r=f.result()
        except Exception: r={'ok':False,'status':'OUTCOME_UNKNOWN'}
        self.event('workerReceipt',**r)
        if op=='STATUS':
            w['checked_at']=self.clock()
            if not r['ok']:
                w['state']='fault';w['draining']=True;self.failed=True
                for v in self._occupants(w):
                    v['state']='stopping';self.event('mediaStopRequired',viewer=v['viewer'],worker=w['id'],generation=v['generation'],reason='worker-failed')
            return
        if op=='ADD':
            if not r['ok'] or r['status']!='READY':
                w['state']='fault'; w['draining']=True; self.failed=True
                self.ledger.commit(w['id'],w['reservation'],uncertain=True)
                self.event('workerStartFailed',worker=w['id'],outcome=r['status'])
            else:
                w.update(state='rollback' if w.get('cancel_start') else 'observing',ready_at=self.clock(),pid=r['pid'])
                self.policy.ready_at=self.clock()
        else:
            # A graceful STOPPED receipt proves the owned process exited. Its worker
            # resource and every subscription bound to it are therefore reusable;
            # retire those grant rows before judging uncertainty. The full reserved
            # interval stays charged (commit), so this is never a refund.
            occupants=list(self._occupants(w))
            graceful=r['ok'] and r.get('exit',-1)>=0
            # A graceful exit retires the worker's own publisher resource. Viewer
            # grants stay conservative until their receiver confirms retirement.
            viewer_grants={v['reservation']:self.ledger.grant_state(v['reservation']) for v in occupants}
            if graceful:
                self.ledger.retire_grants([w['reservation']])
            # STOPPED requires exit0; forced/crashed removal still cleaned but is a failure.
            uncertain=not r['ok']
            self.ledger.commit(w['id'],w['reservation'],uncertain=uncertain)
            if uncertain:
                self.provider_blocked.add(w['id']);self.ledger.block(w['id'],'retirement-unconfirmed')
            if not r['ok']: self.failed=True
            if r.get('exit',-1)<0:
                w.update(state='unresolved',draining=True)
                self.stopping=True # Unknown process outcome -> terminate owner, never reuse.
                return
            viewer_uncertain=False
            for v in occupants:
                v['leave_uncertain']=not r['ok'] or viewer_grants.get(v['reservation']) not in (None,'retired')
                viewer_uncertain=viewer_uncertain or v['leave_uncertain']
                self._release(v,'interrupted-'+reason)
                if v['leave_uncertain']:
                    self.provider_blocked.add(w['id']);self.ledger.block(w['id'],'viewer-retirement-unconfirmed')
                if v['viewer'] in self.migrations:
                    self.migrations[v['viewer']].update(local_stopped=r['ok'],old_stopped=r['ok'] and not v['leave_uncertain'])
            if graceful and not uncertain and not viewer_uncertain:
                # Normal stop: the owned worker is gone and every viewer grant is
                # confirmed; the slot is schedulable again under the same ledger.
                if self.ledger.unblock_resource(w['id']):self.provider_blocked.discard(w['id'])
            self.workers.pop(w['id'],None)
            self.event('workerRetired',worker=w['id'],reason=reason,graceful=r['ok'],retirementUncertain=uncertain or viewer_uncertain)
    def tick(self,sample,now=None):
        now=self.clock() if now is None else now
        self._finish()
        if now>=self.deadline:self.stop_all('authority-deadline')
        if self.policy is None:
            if type(sample.total_bytes) is not int or sample.total_bytes<=1 or now-sample.monotonic_s>2:
                self.event('memory',state='unknown',expand=False,reclaim=False,emergency=False)
                if self.stopping and not self.pending:
                    w=next((w for w in self.workers.values() if w['state']!='unresolved'),None)
                    if w:self._rpc('DRAIN',w,'unknown-memory-stop')
                return
            self.policy=MemoryPolicy(sample.total_bytes,**getattr(self.config,"memory",{}))
        d=self.policy.evaluate(sample,now); self.sample=sample
        self.event('memory',total=sample.total_bytes,available=sample.available_bytes,state=d.state,expand=d.expand,reclaim=d.reclaim,emergency=d.emergency)
        self._finish(); self.presence.tick(now)
        for viewer in list(self.viewers.values()):
            if viewer.get('session_cancelled') and self.ledger.grant_expired(viewer['reservation'],int(self.wall()*1000)):
                self.ledger.retire_grants([viewer['reservation']]);self._release(viewer,'retired-session-expired')
        if self.break_before_make:
            for vid,v in list(self.migrations.items()):
                if v.get('confirmed') and v.get('old_stopped') and not self.stopping:
                    newgen=v['generation']+1
                    self.viewer_fences[vid]=newgen
                    self.demands[vid]={k:v[k] for k in ('viewer','classroom','session')}|{'generation':newgen,'join_order':v.get('join_order',now),'requested_at':now}
                    del self.migrations[vid]
                elif now-v['migration_at']>75:del self.migrations[vid]
        if self.stopping:self.ledger.stop_scope(self.scope)
        # Stop/rotation/disabled config and lease gates always precede new admission.
        for w in self.workers.values():
            if not self._eligible(w['app']):
                self._fence_worker(w,'configuration-or-allowance-fence')
                if self.break_before_make:w['state']='rollback'
            if w['state']=='observing':
                observed=max(0,w['before_available']-sample.available_bytes)+10*MiB
                if self.policy.post_ready_safe(sample): self.startup_peak=max(self.startup_peak,observed)
                if not self.policy.post_ready_safe(sample):
                    w['draining']=True; w['state']='rollback'
                elif now-w['ready_at']>=5: w['state']='ready'; w['empty_since']=now; self.event('workerReady',worker=w['id'],generation=w['generation'],app=w['app']['app_id'])
        for c in list(self.presence.items.values()):
            if self.break_before_make and not getattr(c,'before_revoke',False):continue
            if c.response=='unknown':
                v=self.viewers.get(c.viewer_id)
                if v and v['generation']==c.generation and v['session']==c.session: v['state']='unknown'
            if c.response not in ('no','timeout'): continue
            v=self.viewers.get(c.viewer_id)
            if v and (v['classroom'],v['worker'],v['session'],v['generation'])==(c.classroom_id,c.worker_id,c.session,c.generation) and not v['protected'] and v['state']!='releasing':
                v['state']='releasing'
                self.event('mediaReleaseRequested',viewer=v['viewer'],worker=v['worker'],generation=v['generation'],reason=c.response,easyRejoin=True)
                # Wait for authenticated subscription-release confirmation. No false empty.
        if self.pending:
            if (d.reclaim or self.stopping) and self.pending[1]=='ADD':
                self.pending[2]['cancel_start']=True
            return
        rollback=next((w for w in self.workers.values() if w['state'] in ('rollback','fault')),None)
        if rollback: self._rpc('DRAIN',rollback,'rollback'); return
        if self.stopping:
            w=next((w for w in self.workers.values() if w['state']!='unresolved'),None)
            if w: self._rpc('DRAIN',w,'lease-or-host-stop')
            return
        ordered=sorted(self.workers.values(),key=lambda w:(len(self._occupants(w)), - (1-self.remaining(w['app'])),w['id']))
        # Unknown occupancy counts as affected, never confirmed-empty.
        for w in ordered:
            vs=self._occupants(w)
            if not vs and (w['draining'] or now-w['empty_since']>=30): self._rpc('DRAIN',w,'idle'); return
        if d.reclaim:
            candidates=ordered if d.emergency else [w for w in ordered if not self._occupants(w) or any(not v['protected'] and v['state'] not in ('unknown','releasing') for v in self._occupants(w))]
            if candidates:
                w=candidates[0]; w['draining']=True
                if d.emergency:
                    self.event('teacherMediaInterruption',worker=w['id'],affected=len(self._occupants(w)))
                    self._rpc('DRAIN',w,'emergency'); return # Remeasure before next retirement.
                if not self._occupants(w): self._rpc('DRAIN',w,'pressure'); return
                if self.break_before_make:
                    affected=list(self._occupants(w))
                    for v in affected:
                        if not v.get('protected'):self._prompt(v,now,'resource-pressure')
                    w['draining']=False
                    return
                for v in self._occupants(w):
                    if v['protected'] or v['state'] in ('unknown','releasing'): continue
                    cid=self.presence.issue(v['classroom'],w['id'],v['viewer'],v['generation'],now,v['session'])
                    if cid: self.event('viewerPrompt',challenge=cid,viewer=v['viewer'],worker=w['id'],classroom=v['classroom'],session=v['session'],generation=v['generation'],seconds=10,text='服务器内存紧张，请确认是否继续观看教师屏幕',action='继续观看')
            return
        if d.state in ('unknown','pressure','emergency'): return
        due=next((w for w in self.workers.values() if w['state']=='ready' and now-w.get('checked_at',now-30)>=max(2,len(self.workers)+1)),None)
        if due:
            self._rpc('STATUS',due);return
        for v in sorted(self.demands.values(),key=lambda v:v.get('join_order',v.get('requested_at',0))):
            running=sorted((w for w in self.workers.values() if w['state']=='ready' and not w['draining'] and self._eligible(w['app']) and len(self._occupants(w))<w['app']['capacity']),key=lambda w:(-self.remaining(w['app']),w['id']))
            if any(self._assign(v,w) for w in running): continue
            if not self.policy.can_start(sample,max(self.startup_peak,self.policy.startup_reserve_bytes),now):
                self._recover_admission(v,now);return
            unused=sorted((a for a in self.config.eligible() if a['app_id'] not in self.workers and self._eligible(a)),key=lambda a:(-self.remaining(a),a['app_id']))
            for a in unused:
                if self.break_before_make and self.ledger.remaining(a['app_id'],a['budget_minutes'],self.period)*60 < 2*(max(1,self.deadline-now)+40):continue
                rid=uuid.uuid4().hex
                start=math.floor(self.wall()-1);end=math.ceil(self.wall()+max(1,self.deadline-now)+40)
                if not self.ledger.reserve(a['app_id'],rid,end-start,a['budget_minutes'],'publisher',self.period,start): continue
                gen=self.generations.get(a['app_id'],0)+1; self.generations[a['app_id']]=gen
                w=dict(id=a['app_id'],app=a,generation=gen,state='starting',reservation=rid,empty_since=now,draining=False,before_available=sample.available_bytes)
                self.workers[w['id']]=w
                self._rpc('ADD',w,'demand'); return
            self.event('demandBlocked',reason='no-eligible-allowance')
            self._recover_admission(v,now)
            return
        self._periodic_presence(now)
    def _prompt(self,v,now,reason):
        if now-v.get('last_prompt',-100000)<(5 if reason=='admission-recovery' else 60):return None
        cid=self.presence.issue(v['classroom'],v['worker'],v['viewer'],v['generation'],now,v['session'],deferred=True)
        if cid:
            self.presence.items[cid].before_revoke=True
            v['protected']=False;v['next_presence']=now+random.uniform(*((60,300) if v['state']=='unknown' else (1200,2400)))
            v['last_prompt']=now
            self.event('viewerPrompt',challenge=cid,viewer=v['viewer'],worker=v['worker'],classroom=v['classroom'],session=v['session'],generation=v['generation'],reason=reason)
        return cid
    def _recover_admission(self,demand,now):
        candidates=sorted((v for v in self.viewers.values() if not v.get('protected') and v['state']!='releasing' and (v['state']=='unknown' or v.get('join_order',0)>demand.get('join_order',0))),key=lambda v:(v['state']!='unknown',-v.get('join_order',v.get('requested_at',0))))
        recovering=self.pending is not None or any(v['state']=='releasing' for v in self.viewers.values())
        for candidate in candidates:
            if self._prompt(candidate,now,'admission-recovery'):recovering=True;break
        recovering=recovering or any(c.response=='pending' and getattr(c,'before_revoke',False) for c in self.presence.items.values())
        if not recovering and now-demand.get('requested_at',now)>180:
            self.demands.pop(demand['viewer'],None);self.event('mediaDemandRefused',viewer=demand['viewer'],reason='capacity-or-allowance-unavailable')
    def _periodic_presence(self,now):
        due=[]
        for v in self.viewers.values():
            if v['state'] not in ('assigned','unknown'):continue
            interval=(60,300) if v['state']=='unknown' else (1200,2400)
            if v.get('presence_band')!=v['state']:
                v['presence_band']=v['state'];v['next_presence']=now+random.uniform(*interval)
            v.setdefault('next_presence',now+random.uniform(*interval))
            if now>=v['next_presence']:due.append(v)
        if due:
            for v in random.sample(due,random.randint(1,min(3,len(due)))):self._prompt(v,now,'periodic')
    def close(self):
        self.stop_all('controller-close')
        self.executor.shutdown(wait=True,cancel_futures=False)
