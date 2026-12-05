"""S5 single-authority policy and private native process control. No provider calls."""
from __future__ import annotations
import contextlib, json, math, os, re, socket, sqlite3, stat, threading, time, uuid
from dataclasses import dataclass
from pathlib import Path
MiB = 1024 * 1024

def finite(v):
    return type(v) in (int, float) and math.isfinite(v)

def protected(path):
    p = Path(path)
    s = p.lstat()
    if not stat.S_ISREG(s.st_mode) or p.is_symlink(): raise ValueError('regular protected file required')
    if os.name == 'posix' and (s.st_uid != os.getuid() or s.st_mode & 0o077):
        raise ValueError('owner-only file required')
    if s.st_size > 65536: raise ValueError('configuration too large')
    return p

@dataclass(frozen=True)
class MemorySample:
    total_bytes: int
    available_bytes: int
    monotonic_s: float
    source: str = 'proc'

@dataclass(frozen=True)
class MemoryDecision:
    expand: bool
    reclaim: bool
    emergency: bool
    state: str
    reason: str = ''

class MemoryPolicy:
    def __init__(self, total_bytes, floor_bytes=200*MiB, startup_reserve_bytes=40*MiB,
                 start_ratio=.35,block_ratio=.25,emergency_ratio=.15,healthy_s=5.,pressure_s=10.,recovery_s=30.):
        if not all(finite(x) for x in (floor_bytes,startup_reserve_bytes,start_ratio,block_ratio,emergency_ratio,healthy_s,pressure_s,recovery_s)):
            raise ValueError('finite memory policy required')
        if not .15<=emergency_ratio<block_ratio<start_ratio<1 or block_ratio<.25 or start_ratio<.35:
            raise ValueError('memory threshold ordering/minimums')
        if not 5<=healthy_s<=3600 or not 10<=pressure_s<=3600 or not 30<=recovery_s<=3600:
            raise ValueError('memory observation bounds')
        self.start_ratio,self.block_ratio,self.emergency_ratio=start_ratio,block_ratio,emergency_ratio
        self.total_bytes = total_bytes
        self.floor_bytes = max(floor_bytes, 200*MiB)
        self.startup_reserve_bytes = max(startup_reserve_bytes, 40*MiB)
        self.max_age_s = self.max_gap_s = 2.0
        self.healthy_s, self.pressure_s, self.recovery_s = healthy_s, pressure_s, recovery_s
        self.last = None
        self.healthy = self.pressure = self.cleared = None
        self.had_pressure = False
        self.decision = MemoryDecision(False, False, False, 'unknown')
        self.ready_at = None
    def evaluate(self, s, now=None):
        now = time.monotonic() if now is None else now
        # One observation only. can_start consumes this exact decision without evaluation.
        valid = (type(s.total_bytes) is int and type(s.available_bytes) is int and
                 s.total_bytes == self.total_bytes and s.total_bytes > 0 and
                 0 <= s.available_bytes <= s.total_bytes and finite(s.monotonic_s) and
                 finite(now) and 0 <= now-s.monotonic_s <= self.max_age_s)
        if self.last is not None and s.monotonic_s <= self.last.monotonic_s: valid = False
        gap = self.last is not None and s.monotonic_s-self.last.monotonic_s > self.max_gap_s
        if not valid:
            self.healthy = self.pressure = self.cleared = None
            self.had_pressure = True
            self.decision = MemoryDecision(False, False, False, 'unknown', 'invalid-or-stale')
            return self.decision
        if gap:
            self.healthy = self.pressure = self.cleared = None
            self.had_pressure = True
        self.last = s  # Rebase after a gap, so later contiguous observations can recover.
        ratio = s.available_bytes/s.total_bytes
        emergency = s.available_bytes < self.floor_bytes or ratio < self.emergency_ratio
        if emergency or ratio < self.block_ratio:
            self.had_pressure = True
            self.healthy = self.cleared = None
            if self.pressure is None: self.pressure = s.monotonic_s
            self.decision = MemoryDecision(False, emergency or s.monotonic_s-self.pressure >= self.pressure_s,
                                           emergency, 'emergency' if emergency else 'pressure')
        else:
            self.pressure = None
            if self.cleared is None: self.cleared = s.monotonic_s
            if ratio > self.start_ratio:
                if self.healthy is None: self.healthy = s.monotonic_s
            else: self.healthy = None
            expand = (self.healthy is not None and s.monotonic_s-self.healthy >= self.healthy_s
                      and self.can_restart(s.monotonic_s))
            self.decision = MemoryDecision(expand, False, False, 'healthy' if ratio > self.start_ratio else 'maintain')
        return self.decision
    def can_start(self, s, projected_peak_bytes, now=None):
        now = s.monotonic_s if now is None else now
        return bool(self.last is s and self.decision.expand and finite(now) and
                    0 <= now-s.monotonic_s <= self.max_age_s and finite(projected_peak_bytes) and
                    projected_peak_bytes >= self.startup_reserve_bytes and
                    s.available_bytes-projected_peak_bytes >= self.floor_bytes+self.startup_reserve_bytes and
                    (self.ready_at is None or now-self.ready_at >= 5))
    def can_restart(self, now):
        return not self.had_pressure or (self.cleared is not None and now-self.cleared >= self.recovery_s)
    def post_ready_safe(self, s):
        return self.last is s and self.decision.state not in ('unknown','pressure','emergency') and s.available_bytes >= self.floor_bytes+self.startup_reserve_bytes

class ConfigStore:
    FIELDS = {'app_id','room_id','publisher_uid','subscriber_uid','token_ref','status','capacity','budget_minutes'}
    def __init__(self, path): self.path, self.apps, self.memory = Path(path), {}, {}
    def load(self):
        data = json.loads(protected(self.path).read_text(encoding='utf-8-sig'))
        if type(data) is not dict or not {'apps'}<=set(data)<={'apps','memory'} or type(data['apps']) is not list or not 1 <= len(data['apps']) <= 15:
            raise ValueError('strict apps schema, 1..15 slots')
        memory=data.get('memory',{})
        allowed={'floor_bytes','startup_reserve_bytes','start_ratio','block_ratio','emergency_ratio','healthy_s','pressure_s','recovery_s'}
        if type(memory) is not dict or not set(memory)<=allowed: raise ValueError('strict memory configuration')
        MemoryPolicy(1024*MiB,**memory)
        candidate = {}
        for a in data['apps']:
            if type(a) is not dict or set(a) != self.FIELDS: raise ValueError('strict app fields')
            for k in ('app_id','room_id','publisher_uid'):
                if type(a[k]) is not str or not re.fullmatch(r'[A-Za-z0-9_.-]{1,128}', a[k]) or a[k].upper().startswith('REPLACE'):
                    raise ValueError('invalid identifier')
            # subscriber_uid is a legacy placeholder; real receiver identities are
            # issued per authenticated session by the server, never shared here.
            if type(a['subscriber_uid']) is not str or (a['subscriber_uid'] and not re.fullmatch(r'[A-Za-z0-9_.-]{1,128}', a['subscriber_uid'])):
                raise ValueError('invalid subscriber placeholder')
            if a['app_id'] in candidate: raise ValueError('duplicate app')
            if a['status'] not in ('provisioned','disabled','unknown'): raise ValueError('invalid status')
            if type(a['capacity']) is not int or not 0 <= a['capacity'] <= 120: raise ValueError('invalid capacity')
            if not finite(a['budget_minutes']) or not 0 <= a['budget_minutes'] <= 1e9: raise ValueError('invalid budget')
            if type(a['token_ref']) is not str or len(a['token_ref']) > 256: raise ValueError('invalid reference')
            if a['status'] == 'provisioned' and (not re.fullmatch(r'secret://[A-Za-z0-9_./-]{1,220}', a['token_ref']) or a['capacity'] < 1 or a['budget_minutes'] <= 0):
                raise ValueError('provisioned slot requires reference/capacity/budget')
            candidate[a['app_id']] = dict(a)
        self.apps,self.memory = candidate,dict(memory)  # Failed reload never partially mutates the old snapshot.
        return self
    def eligible(self): return [a for a in self.apps.values() if a['status']=='provisioned']
    @staticmethod
    def install(path, data):
        path = Path(path)
        temp = path.with_name(path.name+'.'+uuid.uuid4().hex)
        fd = os.open(temp, os.O_WRONLY|os.O_CREAT|os.O_EXCL, 0o600)
        try:
            with os.fdopen(fd,'w',encoding='utf8') as out:
                json.dump(data,out); out.flush(); os.fsync(out.fileno())
            ConfigStore(temp).load()
            os.replace(temp,path)
            if os.name == 'posix':
                d = os.open(path.parent,os.O_DIRECTORY)
                try: os.fsync(d)
                finally: os.close(d)
        finally:
            if temp.exists(): temp.unlink()

class CredentialResolver:
    """Only host-provisioned references. Never infer/generate a provider token API."""
    def __init__(self, references): self.references = dict(references)
    def resolve(self, app):
        path = protected(self.references[app['token_ref']])
        # Validate selected accounting identity before native code consumes the token.
        fields={}
        for line in path.read_text(encoding='utf-8-sig').splitlines():
            if not line.strip() or line.lstrip().startswith('#'): continue
            k,sep,v=line.partition('=')
            if not sep or k.strip() in fields: raise ValueError('invalid credential configuration')
            fields[k.strip()]=v.strip()
        for k,expected in (('APP_ID',app['app_id']),('ROOM_ID',app['room_id']),('PUBLISHER_USER_ID',app['publisher_uid'])):
            if fields.get(k)!=expected: raise ValueError('credential reference identity mismatch')
        if not fields.get('PUBLISHER_TOKEN') or len(fields['PUBLISHER_TOKEN'])>16384: raise ValueError('invalid token boundary')
        return str(path.resolve())

class UsageLedger:
    """Seconds are participant-seconds. Full lease reserved before any join.
    Legacy tables remain untouched; their aggregate is carried into new periods.
    No uncertain liability is ever automatically expired or pruned.
    """
    def __init__(self, path):
        self.db = sqlite3.connect(path,timeout=10,isolation_level=None,check_same_thread=False)
        if os.name=='posix': os.chmod(path,0o600)
        self.lock = threading.RLock()
        self.db.execute('PRAGMA journal_mode=WAL'); self.db.execute('PRAGMA synchronous=FULL')
        self.db.executescript('''CREATE TABLE IF NOT EXISTS s5_ops(
          op TEXT PRIMARY KEY,app TEXT,kind TEXT,period TEXT,amount REAL,budget REAL,
          state TEXT,start REAL,deadline REAL);
          CREATE TABLE IF NOT EXISTS s5_provider(app TEXT,period TEXT,watermark REAL,
          seconds REAL,observed REAL,PRIMARY KEY(app,period));
          CREATE TABLE IF NOT EXISTS s5_covered(op TEXT PRIMARY KEY,app TEXT,period TEXT);''')
        self.db.executescript('''CREATE TABLE IF NOT EXISTS s5_grants(
          id TEXT PRIMARY KEY, charge TEXT UNIQUE, binding TEXT, role TEXT, worker TEXT,
          from_ms INTEGER, coverage_ms INTEGER, seconds INTEGER, state TEXT);
          CREATE TABLE IF NOT EXISTS s5_blocks(app TEXT,reason TEXT,PRIMARY KEY(app,reason));
          CREATE TABLE IF NOT EXISTS s5_broadcasts(id TEXT PRIMARY KEY,binding TEXT,state TEXT);''')
        # Preserve old single-cause records and explicitly retain unknown overwritten causes.
        columns=self.db.execute('PRAGMA table_info(s5_blocks)').fetchall()
        if sum(1 for row in columns if row[5])==1:
            self.db.executescript("""BEGIN IMMEDIATE;
              ALTER TABLE s5_blocks RENAME TO s5_blocks_legacy;
              CREATE TABLE s5_blocks(app TEXT,reason TEXT,PRIMARY KEY(app,reason));
              INSERT INTO s5_blocks SELECT app,reason FROM s5_blocks_legacy;
              INSERT OR IGNORE INTO s5_blocks SELECT app,'legacy-causes-unverified' FROM s5_blocks_legacy;
              DROP TABLE s5_blocks_legacy; COMMIT;""")
    @contextlib.contextmanager
    def tx(self):
        with self.lock:
            self.db.execute('BEGIN IMMEDIATE')
            try: yield; self.db.execute('COMMIT')
            except BaseException: self.db.execute('ROLLBACK'); raise
    def _liability(self, app, period):
        local = self.db.execute("SELECT COALESCE(SUM(amount),0) FROM s5_ops WHERE app=? AND state!='rejected' AND op NOT IN (SELECT op FROM s5_covered)",(app,)).fetchone()[0]
        row = self.db.execute('SELECT COALESCE(SUM(seconds),0) FROM s5_provider WHERE app=? AND period=?',(app,period)).fetchone()
        # Only explicitly covered full operation intervals are replaced by provider usage.
        # Unattributed/uncertain intervals remain additive; stale observations never free them.
        old = 0
        if self.db.execute("SELECT 1 FROM sqlite_master WHERE name='usage'").fetchone():
            r = self.db.execute('SELECT consumed,uncertain FROM usage WHERE app_id=?',(app,)).fetchone()
            old = sum(r) if r else 0
            old += self.db.execute("SELECT COALESCE(SUM(seconds),0) FROM reservations WHERE app_id=? AND state='reserved'",(app,)).fetchone()[0]
        return local + (row[0] if row else 0) + old
    def remaining(self, app_id, budget_minutes, period='owner-allocation'):
        if not finite(budget_minutes) or budget_minutes <= 0: return 0.
        with self.tx(): return max(0.,budget_minutes-self._liability(app_id,period)/60.)
    def reserve(self, app_id, op_id, seconds, budget_minutes, kind='publisher',period='owner-allocation',now=None):
        if (not all(type(x) is str and 0<len(x)<=128 for x in (app_id,op_id,period)) or
            kind not in ('publisher','viewer','overlap','failed') or
            not finite(seconds) or seconds <= 0 or not finite(budget_minutes) or budget_minutes <= 0): return False
        now = time.time() if now is None else now
        if not finite(now): return False
        with self.tx():
            r = self.db.execute('SELECT app,kind,period,amount,budget,state FROM s5_ops WHERE op=?',(op_id,)).fetchone()
            if r: return r[:5] == (app_id,kind,period,float(seconds),float(budget_minutes)) and r[5] != 'rejected'
            count = self.db.execute('SELECT COUNT(*) FROM s5_ops').fetchone()[0]
            if count >= 100000: return False # Fail closed, retain every outstanding/uncertain liability.
            # The provider, not this historical estimate, enforces paid usage.
            self.db.execute('INSERT INTO s5_ops VALUES(?,?,?,?,?,?,?,?,?)',(op_id,app_id,kind,period,seconds,budget_minutes,'reserved',now,now+seconds))
            return True
    def commit(self, app_id, op_id, uncertain=False):
        with self.tx():
            r = self.db.execute('SELECT app,state FROM s5_ops WHERE op=?',(op_id,)).fetchone()
            if not r or r[0]!=app_id or r[1]=='rejected': return False
            if r[1]=='reserved' or uncertain: self.db.execute('UPDATE s5_ops SET state=? WHERE op=?',('uncertain' if uncertain else 'committed',op_id))
            if uncertain:self.db.execute("UPDATE s5_grants SET state='uncertain' WHERE charge=? AND state!='retired'",(op_id,))
            return True # Charge full reserved interval even for failed/early joins.
    def reconcile(self, app_id, watermark, seconds=None, period='owner-allocation',observed=None,covered=()):
        # A watermark alone is not a provider usage observation.
        if seconds is None or not finite(watermark) or watermark<0 or not finite(seconds) or seconds<0: return False
        observed = time.time() if observed is None else observed
        if not finite(observed) or observed<watermark or observed>time.time()+2: return False
        if type(covered) not in (tuple,list) or len(covered)>10000 or any(type(x) is not str for x in covered): return False
        with self.tx():
            coverage=set(covered) | {x[0] for x in self.db.execute('SELECT op FROM s5_covered WHERE app=? AND period=?',(app_id,period))}
            covered_total=0
            for op in coverage:
                row=self.db.execute('SELECT app,period,amount,state,deadline FROM s5_ops WHERE op=?',(op,)).fetchone()
                if not row or row[0]!=app_id or row[1]!=period or row[3] not in ('committed','uncertain') or row[4]>watermark: return False
                covered_total+=row[2]
            if covered_total>seconds:
                # Actual usage is an observation, not proof that conservative intervals
                # were all covered. Keep existing coverage and all uncovered liability.
                coverage={x[0] for x in self.db.execute('SELECT op FROM s5_covered WHERE app=? AND period=?',(app_id,period))}
            r = self.db.execute('SELECT watermark,seconds,observed FROM s5_provider WHERE app=? AND period=?',(app_id,period)).fetchone()
            if r and (watermark<r[0] or seconds<r[1] or observed<r[2]): return False
            if r and watermark==r[0]:
                existing={x[0] for x in self.db.execute('SELECT op FROM s5_covered WHERE app=? AND period=?',(app_id,period))}
                return seconds==r[1] and coverage==existing
            for op in coverage: self.db.execute('INSERT OR IGNORE INTO s5_covered VALUES(?,?,?)',(op,app_id,period))
            self.db.execute('INSERT OR REPLACE INTO s5_provider VALUES(?,?,?,?,?)',(app_id,period,watermark,seconds,observed)); return True
    def overdrawn(self,app,budget_minutes,period='owner-allocation'):
        if not finite(budget_minutes) or budget_minutes<=0:return True
        with self.tx():return self._liability(app,period)>budget_minutes*60
    def pending(self):
        with self.tx(): return self.db.execute("SELECT op,app,deadline FROM s5_ops WHERE state='reserved'").fetchall()
    def recover(self):
        with self.tx():
            self.db.execute("INSERT OR IGNORE INTO s5_blocks SELECT DISTINCT app,'restart-unconfirmed' FROM s5_ops WHERE state='reserved'")
            self.db.execute("INSERT OR IGNORE INTO s5_blocks SELECT DISTINCT o.app,'grant-restart-unconfirmed' FROM s5_grants g JOIN s5_ops o ON g.charge=o.op WHERE g.state!='retired'")
            self.db.execute("UPDATE s5_ops SET state='uncertain' WHERE state='reserved'")
            self.db.execute("UPDATE s5_grants SET state='uncertain' WHERE state!='retired'")
    def block(self,app,reason):
        with self.tx(): self.db.execute('INSERT OR REPLACE INTO s5_blocks VALUES(?,?)',(app,reason))
    def blocked(self):
        with self.tx(): return {r[0] for r in self.db.execute('SELECT app FROM s5_blocks')}
    def active_grant_apps(self,now_ms):
        with self.tx():
            return {r[0] for r in self.db.execute("SELECT DISTINCT o.app FROM s5_grants g JOIN s5_ops o ON g.charge=o.op WHERE g.state!='retired' AND g.coverage_ms>?",(now_ms,))}
    def last_publisher_app(self):
        with self.tx():
            row=self.db.execute("SELECT app FROM s5_ops WHERE kind='publisher' AND state!='rejected' ORDER BY start DESC LIMIT 1").fetchone()
            return row[0] if row else None
    def unblock_verified(self,app):
        with self.tx():
            if self.db.execute("SELECT 1 FROM s5_ops WHERE app=? AND state IN ('reserved','uncertain') AND op NOT IN (SELECT op FROM s5_covered) LIMIT 1",(app,)).fetchone():return False
            if self.db.execute("SELECT 1 FROM s5_grants g JOIN s5_ops o ON g.charge=o.op WHERE o.app=? AND g.state!='retired' LIMIT 1",(app,)).fetchone():return False
            self.db.execute("DELETE FROM s5_blocks WHERE app=? AND reason IN ('allowance-cutoff','legacy-causes-unverified')",(app,))
            return not self.db.execute('SELECT 1 FROM s5_blocks WHERE app=? LIMIT 1',(app,)).fetchone()
    def open_scope(self,scope):
        with self.tx():
            if self.db.execute('SELECT COUNT(*) FROM s5_broadcasts').fetchone()[0]>=100000:raise ValueError('broadcast retention bound')
            # Restart is not renewed teacher authorization. Never reopen a run ID.
            self.db.execute('INSERT INTO s5_broadcasts VALUES(?,?,?)',(scope['broadcast'],json.dumps(scope,sort_keys=True),'active'))
    def stop_scope(self,scope):
        if scope:
            with self.tx(): self.db.execute("UPDATE s5_broadcasts SET state='retired' WHERE id=?",(scope['broadcast'],))
    def grant_bind(self,q,charge,app,role,worker,binding):
        """Attach a grant to the scheduler's existing charge; never reserve twice."""
        required=('fromMs','coverageUntilMs','participantSeconds')
        if any(type(q.get(k)) is not int or not 0<=q[k]<=9007199254740991 for k in required):return None
        gid=q.get('operationId')
        if type(gid) is not str or not 1<=len(gid)<=128 or q['participantSeconds']<=0:return None
        canonical=json.dumps(binding,sort_keys=True,separators=(',',':'))
        values=(gid,charge,canonical,role,worker,q['fromMs'],q['coverageUntilMs'],q['participantSeconds'])
        with self.tx():
            row=self.db.execute('SELECT app,amount,state,start,deadline FROM s5_ops WHERE op=?',(charge,)).fetchone()
            if not row or row[0]!=app or row[2]!='reserved' or row[1]<q['participantSeconds'] or q['fromMs']<int(row[3]*1000)-2000 or q['coverageUntilMs']>int(row[4]*1000) or q['coverageUntilMs']<=q['fromMs']:return None
            old=self.db.execute('SELECT id,charge,binding,role,worker,from_ms,coverage_ms,seconds,state FROM s5_grants WHERE id=? OR charge=?',(gid,charge)).fetchone()
            if old:
                if old[:8]!=values or old[8]!='reserved':return None
            else:self.db.execute("INSERT INTO s5_grants VALUES(?,?,?,?,?,?,?,?,'reserved')",values)
        return dict(operationId=gid,binding=binding,role=role,workerId=worker,fromMs=q['fromMs'],coverageUntilMs=q['coverageUntilMs'],participantSeconds=q['participantSeconds'],id=gid,appId=app,approved=True,uncertain=False)
    def grant_charge(self,gid):
        with self.tx():
            row=self.db.execute('SELECT charge FROM s5_grants WHERE id=?',(gid,)).fetchone()
            return row[0] if row else None
    def grant_expired(self,charge,now_ms):
        with self.tx():
            row=self.db.execute('SELECT coverage_ms FROM s5_grants WHERE charge=?',(charge,)).fetchone()
            return bool(row and row[0]<=now_ms)
    def grant_state(self,charge):
        with self.tx():
            row=self.db.execute('SELECT state FROM s5_grants WHERE charge=?',(charge,)).fetchone()
            return row[0] if row else None
    def grant_finish(self,gid,operation,confirmed=False):
        if type(gid) is not str or not 1<=len(gid)<=128 or operation!=gid:return False
        with self.tx():
            row=self.db.execute('SELECT charge,state FROM s5_grants WHERE id=?',(gid,)).fetchone()
            if not row or operation!=gid:return False
            charge,state=row
            if state=='retired':return confirmed
            self.db.execute('UPDATE s5_grants SET state=? WHERE id=?',('retired' if confirmed else 'uncertain',gid))
            # Local stop/retirement never refunds the original full interval.
            self.db.execute("UPDATE s5_ops SET state=CASE WHEN ? THEN CASE WHEN state='uncertain' THEN 'uncertain' ELSE 'committed' END ELSE 'uncertain' END WHERE op=?",(confirmed,charge))
            return True
    def retire_grants(self,charges):
        """Resource-reuse proof: retire grant rows of confirmed-stopped workers/viewers.

        This never changes the financial liability of the op: the full reserved
        interval stays committed/uncertain. A missing grant row is not an active
        resource, so callers only need to check for rows that still say otherwise.
        """
        if not charges:return 0
        marks=','.join('?' for _ in charges)
        with self.tx():
            rows=self.db.execute('SELECT id FROM s5_grants WHERE charge IN (%s) AND state!=\'retired\''%marks,tuple(charges)).fetchall()
            for (gid,) in rows:self.db.execute("UPDATE s5_grants SET state='retired' WHERE id=?",(gid,))
            return len(rows)
    def unblock_resource(self,app):
        """Clear retirement blocks only when no active grant and no other block remains."""
        with self.tx():
            if self.db.execute("SELECT 1 FROM s5_grants g JOIN s5_ops o ON g.charge=o.op WHERE o.app=? AND g.state!='retired' LIMIT 1",(app,)).fetchone():return False
            self.db.execute("DELETE FROM s5_blocks WHERE app=? AND reason IN ('retirement-unconfirmed','restart-unconfirmed','grant-restart-unconfirmed','viewer-retirement-unconfirmed')",(app,))
            # Never report success while an allowance/credential block is still stored:
            # the caller would otherwise drop the in-memory hard limit.
            return not self.db.execute('SELECT 1 FROM s5_blocks WHERE app=? LIMIT 1',(app,)).fetchone()
    def scope_retired(self,scope):
        if not isinstance(scope,dict) or not isinstance(scope.get('broadcast'),str):return False
        with self.tx():
            row=self.db.execute('SELECT binding,state FROM s5_broadcasts WHERE id=?',(scope['broadcast'],)).fetchone()
            return bool(row and row[1]=='retired' and json.loads(row[0])==scope)
    def retire_resource_grants(self,app,now_ms=None,scope=None):
        """Retire only resource-proven grants: stopped publishers and expired viewers.

        The local absence of a worker process proves the publisher session ended; a
        viewer is retired only when its coverage window has already expired, so no
        remote viewer right is discarded merely because the VPS has no worker.
        """
        import time
        if scope is not None and not self.scope_retired(scope):return 0
        now = int(time.time()*1000) if now_ms is None else int(now_ms)
        with self.tx():
            rows=self.db.execute("SELECT g.id,g.role,g.coverage_ms,g.binding FROM s5_grants g JOIN s5_ops o ON g.charge=o.op WHERE o.app=? AND g.state!='retired'",(app,)).fetchall()
            retired=0
            for gid,role,coverage,binding in rows:
                if scope is not None:
                    bound=json.loads(binding)
                    if (bound.get('classroomId')!=scope['classroom']
                        or bound.get('broadcastId')!=scope['broadcast']
                        or bound.get('broadcastGeneration')!=scope['broadcastGeneration']):continue
                if role=='publisher' or int(coverage or 0)<now:
                    self.db.execute("UPDATE s5_grants SET state='retired' WHERE id=?",(gid,));retired+=1
            return retired
    def grant_app(self,gid):
        with self.tx():
            row=self.db.execute('SELECT o.app FROM s5_grants g JOIN s5_ops o ON g.charge=o.op WHERE g.id=?',(gid,)).fetchone()
            return row[0] if row else None
    def grant_charges_for_app(self,app):
        with self.tx(): return [r[0] for r in self.db.execute("SELECT DISTINCT g.charge FROM s5_grants g JOIN s5_ops o ON g.charge=o.op WHERE o.app=? AND g.state!='retired'",(app,)).fetchall()]

@dataclass
class Challenge:
    challenge_id: str
    classroom_id: str
    worker_id: str
    viewer_id: str
    session: str
    generation: int
    deadline: float
    delivered: bool = False
    response: str = 'pending'

class Presence:
    def __init__(self, challenge_s=10.):
        if challenge_s != 10: raise ValueError('ten second prompt required')
        self.items, self.by_viewer = {}, {}
    def issue(self, classroom_id, worker_id, viewer_id, generation, now, session, deferred=False):
        self.tick(now)
        if viewer_id in self.by_viewer or len(self.items)>=512: return None
        cid = uuid.uuid4().hex
        self.items[cid] = Challenge(cid,classroom_id,worker_id,viewer_id,session,generation,float('inf') if deferred else now+10)
        self.by_viewer[viewer_id] = cid
        return cid
    def _match(self,cid, binding):
        c = self.items.get(cid)
        return c if c and binding==(c.classroom_id,c.worker_id,c.viewer_id,c.session,c.generation) else None
    def delivered(self,cid,binding,now):
        c=self._match(cid,binding)
        if not c or now>=c.deadline or c.response!='pending': return False
        c.delivered=True; return True
    def respond(self,cid,binding,answer,now):
        self.tick(now); c=self._match(cid,binding)
        if not c: return 'mismatched'
        if c.response!='pending': return c.response
        if not c.delivered: return 'undelivered'
        if answer not in ('yes','no'): return 'invalid'
        c.response=answer; self.by_viewer.pop(c.viewer_id,None); return answer
    def tick(self,now):
        for cid,c in list(self.items.items()):
            if now>=c.deadline and c.response=='pending':
                c.response='timeout' if c.delivered else 'unknown'; self.by_viewer.pop(c.viewer_id,None)
            if now>c.deadline+60:
                if self.by_viewer.get(c.viewer_id)==cid:self.by_viewer.pop(c.viewer_id,None)
                del self.items[cid]

class WorkerControl:
    """Inherited AF_UNIX SOCK_SEQPACKET capability. No named/public endpoint.
    One serialized RPC executor; native ingress runs independently.
    """
    def __init__(self,sock,run):
        self.sock,self.run,self.seq,self.lock=sock,run,0,threading.Lock()
    def request(self,op,worker_id='-',generation=0,config='-',seconds=0,delay=0,timeout_s=24):
        with self.lock:
            self.seq+=1; seq=self.seq
            fields=[self.run,str(seq),op,worker_id,str(generation),config,str(seconds),str(delay)]
            if any(not x or len(x)>512 or any(c.isspace() for c in x) for x in fields): raise ValueError('invalid control field')
            data=(' '.join(fields)).encode()
            self.sock.settimeout(timeout_s)
            try:
                self.sock.sendall(data)
                while True:
                    raw=self.sock.recv(4097)
                    if len(raw)>4096 or not raw: raise ValueError('bad native IPC')
                    parts=raw.decode('ascii').split()
                    if len(parts)!=10 or parts[:6]!=['ACK',self.run,str(seq),op,worker_id,str(generation)]: raise ValueError('mismatched native ACK')
                    status,pid,frames,exitcode=parts[6:]
                    return dict(ok=status in ('READY','STOPPED','OK'),status=status,run=self.run,request=seq,op=op,worker=worker_id,generation=generation,pid=int(pid),frames=int(frames),exit=int(exitcode))
            except (OSError,ValueError,UnicodeError):
                # Outcome unknown: do not retry ADD with a new identity or free allowance.
                return dict(ok=False,status='OUTCOME_UNKNOWN',request=seq,op=op,worker=worker_id,generation=generation)
