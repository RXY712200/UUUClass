"""Single S5 scheduler. The native supervisor alone owns media worker processes."""
import concurrent.futures, time, uuid
from s5_runtime import MemoryPolicy, Presence, MiB

class Scheduler:
    def __init__(self,config,ledger,control,emit,lease_seconds=60,period='owner-allocation',clock=time.monotonic,wall=time.time,live=False,resolver=None,break_before_make=False):
        if not 10<=lease_seconds<=3600: raise ValueError('bounded host lease required')
        self.break_before_make=break_before_make;self.migrations={};self.provider_blocked=set()
        self.config,self.ledger,self.control,self.emit=config,ledger,control,emit
        self.clock,self.wall,self.period=clock,wall,period
        self.lease,self.live,self.resolver=lease_seconds,live,resolver
        self.deadline=clock()+lease_seconds
        self.workers,self.viewers,self.demands,self.generations={},{},{},{}
        self.viewer_fences={}
        self.presence=Presence(); self.policy=None; self.sample=None
        self.executor=concurrent.futures.ThreadPoolExecutor(max_workers=1)
        self.pending=None; self.stopping=False; self.failed=False
        self.startup_peak=40*MiB
        self.last_idle=clock(); self.events=0
        ledger.recover() # Any previous process interval remains fully charged, never silently reopened.
    def event(self,name,**data):
        self.events+=1; self.emit(dict(event=name,at=self.clock(),sequence=self.events,**data))
    def _rpc(self,op,w,reason=''):
        if self.pending: return False
        cfg='-'
        if op=='ADD' and self.live:
            if not self.resolver: raise ValueError('trusted credential resolver required')
            cfg=self.resolver.resolve(w['app'])
        future=self.executor.submit(self.control.request,op,w['id'],w['generation'],cfg,int(self.lease),0)
        self.pending=(future,op,w,reason)
        self.event('workerOperation',op=op,worker=w['id'],generation=w['generation'],reason=reason)
        return True
    def remaining(self,a): return self.ledger.remaining(a['app_id'],a['budget_minutes'],self.period)/a['budget_minutes']
    def _eligible(self,a):
        current=self.config.apps.get(a['app_id'])
        return current and current['status']=='provisioned' and current==a and a['app_id'] not in self.provider_blocked
    def request(self,q):
        # Caller is the inherited authenticated host capability, not an arbitrary viewer.
        # IDs here are opaque media bindings, never student names/attendance identifiers.
        op=q.get('op'); now=self.clock()
        if op=='demand':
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
            self.demands[v]={k:q[k] for k in required}; self.event('mediaDemand',viewer=v); return True
        if op in ('release','occupancyUnknown'):
            v=self.viewers.get(q.get('viewer'))
            if not v or any(q.get(k)!=v[k] for k in ('classroom','session','generation','worker')): return False
            if op=='occupancyUnknown': v['state']='unknown'; return True
            self._release(v,'confirmed-release'); return True
        if op=='usageObservation':
            app_id=q.get('app_id');a=self.config.apps.get(app_id)
            if not a:return False
            if q.get('status')=='verified':
                if not self.ledger.reconcile(app_id,q.get('watermark'),q.get('seconds'),self.period,q.get('observed'),q.get('covered',())):return False
                if not q.get('hardExhausted') and not self.ledger.overdrawn(app_id,a['budget_minutes'],self.period):return True
            return self.request({'op':'quotaStop','app_id':app_id})
        if op=='quotaStop':
            app_id=q.get('app_id')
            if app_id and app_id not in self.config.apps:return False
            if app_id:self.provider_blocked.add(app_id)
            for w in self.workers.values():
                if not app_id or w['id']==app_id:
                    w['draining']=True;w['state']='rollback'
                    for v in self._occupants(w):self.event('mediaStopRequired',viewer=v['viewer'],worker=w['id'],generation=v['generation'],reason='allowance-cutoff')
            safe=any(a['app_id'] not in self.provider_blocked and a['status']=='provisioned' and not self.ledger.overdrawn(a['app_id'],a['budget_minutes'],self.period) and (a['app_id'] in self.workers or self.ledger.remaining(a['app_id'],a['budget_minutes'],self.period)*60>=2*(max(1,self.deadline-now)+40)) for a in self.config.apps.values())
            if not app_id or not safe:
                self.stopping=True;self.event('broadcastAllowanceStopped',reason='allowance-cutoff')
            return True
        if op in ('promptDelivered','promptResponse'):
            v=self.viewers.get(q.get('viewer')) or self.migrations.get(q.get('viewer'))
            if not v: return False
            binding=(v['classroom'],v['worker'],v['viewer'],v['session'],v['generation'])
            if any(q.get(k)!=v[k] for k in ('classroom','worker','viewer','session','generation')): return False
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
        if op=='stop': self.stopping=True; return True
        if op=='reload':
            self.config.load(); return True
        return False
    def _release(self,v,reason):
        self.ledger.commit(v['app'],v['reservation'],uncertain=v.get('leave_uncertain',False))
        del self.viewers[v['viewer']]
        w=self.workers.get(v['worker'])
        if w: w['empty_since']=self.clock()
        self.event('mediaReleased',viewer=v['viewer'],reason=reason,easyRejoin=True)
    def _occupants(self,w): return [v for v in self.viewers.values() if v['worker']==w['id']]
    def _assign(self,v,w):
        a=w['app']; duration=max(1,self.deadline-self.clock())+40
        op=uuid.uuid4().hex
        if not self.ledger.reserve(a['app_id'],op,duration,a['budget_minutes'],'viewer',self.period,self.wall()):
            self.event('allowanceRefused',app=a['app_id'],kind='viewer'); return False
        data=dict(v,worker=w['id'],app=a['app_id'],reservation=op,state='assigned',protected=False)
        self.viewers[v['viewer']]=data; self.demands.pop(v['viewer'],None)
        self.event('mediaAssignment',viewer=v['viewer'],worker=w['id'],generation=v['generation'],workerGeneration=w['generation'],leaseEndsAt=self.deadline)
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
            # STOPPED requires exit0; forced/crashed removal still cleaned but is a failure.
            self.ledger.commit(w['id'],w['reservation'],uncertain=not r['ok'])
            if not r['ok']: self.failed=True
            if r.get('exit',-1)<0:
                w.update(state='unresolved',draining=True)
                self.stopping=True # Unknown process outcome -> terminate owner, never reuse.
                return
            for v in list(self._occupants(w)):
                v['leave_uncertain']=not r['ok']
                self._release(v,'interrupted-'+reason)
                if v['viewer'] in self.migrations:self.migrations[v['viewer']]['old_stopped']=r['ok']
            self.workers.pop(w['id'],None)
            self.event('workerRetired',worker=w['id'],reason=reason,graceful=r['ok'])
    def tick(self,sample,now=None):
        now=self.clock() if now is None else now
        if self.policy is None:
            if type(sample.total_bytes) is not int or sample.total_bytes<=1 or now-sample.monotonic_s>2:
                self.event('memory',state='unknown',expand=False,reclaim=False,emergency=False);return
            self.policy=MemoryPolicy(sample.total_bytes,**getattr(self.config,"memory",{}))
        d=self.policy.evaluate(sample,now); self.sample=sample
        self.event('memory',total=sample.total_bytes,available=sample.available_bytes,state=d.state,expand=d.expand,reclaim=d.reclaim,emergency=d.emergency)
        self._finish(); self.presence.tick(now)
        if self.break_before_make:
            for vid,v in list(self.migrations.items()):
                if v.get('confirmed') and v.get('old_stopped') and not self.stopping:
                    newgen=v['generation']+1
                    self.viewer_fences[vid]=newgen
                    self.demands[vid]={k:v[k] for k in ('viewer','classroom','session')}|{'generation':newgen}
                    del self.migrations[vid]
                elif now-v['migration_at']>75:del self.migrations[vid]
        if now>=self.deadline: self.stopping=True
        # Stop/rotation/disabled config and lease gates always precede new admission.
        for w in self.workers.values():
            if not self._eligible(w['app']):
                w['draining']=True
                if self.break_before_make:w['state']='rollback'
            if w['state']=='observing':
                observed=max(0,w['before_available']-sample.available_bytes)+10*MiB
                if self.policy.post_ready_safe(sample): self.startup_peak=max(self.startup_peak,observed)
                if not self.policy.post_ready_safe(sample):
                    w['draining']=True; w['state']='rollback'
                elif now-w['ready_at']>=5: w['state']='ready'; w['empty_since']=now
        for c in list(self.presence.items.values()):
            if self.break_before_make:continue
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
                        v['state']='stopping'
                        self.migrations[v['viewer']]=dict(v,migration_at=now,confirmed=False,old_stopped=False)
                        self.event('mediaStopRequired',viewer=v['viewer'],worker=w['id'],generation=v['generation'],reason='automatic-migration')
                    self._rpc('DRAIN',w,'automatic-migration')
                    for v in affected:
                        cid=self.presence.issue(v['classroom'],w['id'],v['viewer'],v['generation'],now,v['session'])
                        if cid:self.event('viewerPrompt',challenge=cid,viewer=v['viewer'],worker=w['id'],classroom=v['classroom'],session=v['session'],generation=v['generation'],seconds=10,text='随机抽查：是否继续观看教师屏幕',action='继续观看')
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
        for v in list(self.demands.values()):
            running=sorted((w for w in self.workers.values() if w['state']=='ready' and not w['draining'] and self._eligible(w['app']) and len(self._occupants(w))<w['app']['capacity']),key=lambda w:(-self.remaining(w['app']),w['id']))
            if running and self._assign(v,running[0]): continue
            if not self.policy.can_start(sample,max(self.startup_peak,self.policy.startup_reserve_bytes),now): return
            unused=sorted((a for a in self.config.eligible() if a['app_id'] not in self.workers and a['app_id'] not in self.provider_blocked),key=lambda a:(-self.remaining(a),a['app_id']))
            for a in unused:
                if self.break_before_make and self.ledger.remaining(a['app_id'],a['budget_minutes'],self.period)*60 < 2*(max(1,self.deadline-now)+40):continue
                rid=uuid.uuid4().hex
                if not self.ledger.reserve(a['app_id'],rid,max(1,self.deadline-now)+40,a['budget_minutes'],'publisher',self.period,self.wall()): continue
                gen=self.generations.get(a['app_id'],0)+1; self.generations[a['app_id']]=gen
                w=dict(id=a['app_id'],app=a,generation=gen,state='starting',reservation=rid,empty_since=now,draining=False,before_available=sample.available_bytes)
                self.workers[w['id']]=w
                self._rpc('ADD',w,'demand'); return
            self.event('demandBlocked',reason='no-eligible-allowance')
            if self.break_before_make:
                self.demands.pop(v['viewer'],None)
                self.event('mediaDemandRefused',viewer=v['viewer'],reason='insufficient-allowance')
                if not self.workers:
                    self.stopping=True;self.event('broadcastAllowanceStopped',reason='no-eligible-allowance')
            return
    def close(self):
        self.stopping=True
        self.executor.shutdown(wait=True,cancel_futures=False)
