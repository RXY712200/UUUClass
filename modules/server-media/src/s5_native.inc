// Included in the existing native supervisor TU: reuses spawn/queue/writer/STOP.
// The Python scheduler is the only memory/demand/quota authority in this mode.
int s5_main(int argc,char**argv) {
    using namespace std::chrono;
    int fd=-1,port=0,seconds=60; bool allow_live=false; bool formal=false;
    std::string binary,cert,key,ca,run;
    for(int i=1;i<argc;++i) {
        std::string a=argv[i];
        if(a=="--allow-live")allow_live=true;
        else if(a=="--formal")formal=true;
        else if(i+1<argc) {
            std::string v=argv[++i];
            if(a=="--s5-control-fd")fd=std::atoi(v.c_str());
            else if(a=="--worker-binary")binary=v;
            else if(a=="--cert")cert=v;
            else if(a=="--key")key=v;
            else if(a=="--ca")ca=v;
            else if(a=="--run")run=v;
            else if(a=="--seconds")seconds=std::atoi(v.c_str());
            else if(a=="--port")port=std::atoi(v.c_str());
            else return 2;
        } else return 2;
    }
    ucred cred{};socklen_t clen=sizeof(cred);int socktype=0;socklen_t st=sizeof(socktype);
    if(fd<3 || getsockopt(fd,SOL_SOCKET,SO_PEERCRED,&cred,&clen) || cred.uid!=getuid() ||
       getsockopt(fd,SOL_SOCKET,SO_TYPE,&socktype,&st) || socktype!=SOCK_SEQPACKET ||
       run.size()!=32 || binary.empty() || cert.empty() || key.empty() || ca.empty() || seconds<10 || seconds>3600)return 2;
    fcntl(fd,F_SETFD,FD_CLOEXEC);
    timeval control_timeout{2,0};setsockopt(fd,SOL_SOCKET,SO_SNDTIMEO,&control_timeout,sizeof(control_timeout));
    signal(SIGPIPE,SIG_IGN);
    prctl(PR_SET_PDEATHSIG,SIGKILL);if(getppid()==1)return 126;
    const auto deadline=steady_clock::now()+std::chrono::seconds(seconds+5);
    std::mutex pool_mutex;
    std::map<std::string,std::shared_ptr<Worker>> pool;
    std::map<std::string,uint64_t> generations;
    std::atomic<bool> done{false},control_failed{false};
    std::atomic<uint64_t> accepted{0};
    auto snapshot=[&]{std::vector<std::shared_ptr<Worker>> out;std::lock_guard<std::mutex> lock(pool_mutex);for(auto& p:pool)out.push_back(p.second);return out;};
    auto control=std::thread([&]{
        uint64_t last=0;std::string previous,reply;
        while(!done.load() && steady_clock::now()<deadline) {
            pollfd p{fd,POLLIN,0};if(poll(&p,1,100)<=0)continue;
            char buf[4097];ssize_t n=recv(fd,buf,sizeof(buf),MSG_TRUNC);
            if(n<=0){control_failed=true;break;}
            if(n>4096){control_failed=true;break;}
            std::string input(buf,n),r,op,id,cfg,extra;uint64_t seq=0,gen=0;int lease=0,delay=0;
            std::istringstream parse(input);
            if(!(parse>>r>>seq>>op>>id>>gen>>cfg>>lease>>delay) || parse>>extra || r!=run || !seq || seq>100000 ||
               id.size()>128 || cfg.size()>512 || delay<0 || delay>5000){control_failed=true;break;}
            if(seq==last && input==previous){send(fd,reply.data(),reply.size(),MSG_NOSIGNAL);continue;}
            std::string status="REPLAY";long pid=-1;uint64_t frames=0;int exitcode=-1;
            if(seq>last) {
                last=seq;previous=input;
                std::shared_ptr<Worker>w;
                {std::lock_guard<std::mutex> lock(pool_mutex);auto it=pool.find(id);if(it!=pool.end())w=it->second;}
                if(op=="ADD") {
                    if(w || !gen || (generations.count(id) && gen<=generations.at(id)))status="CONFLICT";
                    else if((!generations.count(id) && generations.size()>=15) || snapshot().size()>=15)status="CAP";
                    else if(lease<1 || lease>seconds)status="LEASE";
                    else {
                        bool live=cfg!="-";bool allowed=!live;
                        if(live){struct stat s{};const char* e=std::getenv("UUUCLASS_S4_LIVE");allowed=allow_live && e && std::string(e)=="1" && !stat(cfg.c_str(),&s) && S_ISREG(s.st_mode) && s.st_uid==getuid() && !(s.st_mode&0077) && live_config_ok({cfg},formal?seconds:std::min(60,lease),formal,false);}
                        if(!allowed)status="LIVE_REFUSED";
                        else {
                            generations[id]=gen;w=std::make_shared<Worker>();w->id=id;
                            bool ok=spawn_worker(*w,binary,cfg,live,delay);
                            pid=w->pid;
                            if(ok){sample_worker_resources(*w,true);std::lock_guard<std::mutex> lock(pool_mutex);pool[id]=w;status="READY";}
                            else {status="START_FAILED";exitcode=w->exit_status;control_failed=true;}
                        }
                    }
                } else if(op=="DRAIN" || op=="STATUS") {
                    if(!w || generations[id]!=gen)status="STALE";
                    else {
                        pid=w->pid;frames=w->received.load();
                        if(op=="STATUS")status=w->alive.load()?"OK":"FAILED";
                        else {
                            {std::lock_guard<std::mutex> lock(pool_mutex);pool.erase(id);}
                            stop_worker(*w);exitcode=w->exit_status;frames=w->received.load();
                            status=exitcode==0?"STOPPED":"FAILED";
                            if(exitcode!=0)control_failed=true;
                            std::cerr<<"s5 retired worker="<<id<<" pid="<<pid<<" frames="<<frames<<" exit="<<exitcode<<"\n";
                        }
                    }
                } else if(op=="SNAPSHOT" && id=="-" && gen==0) {status="OK";frames=accepted.load();exitcode=0;}
                else status="BAD_OP";
            }
            std::ostringstream out;out<<"ACK "<<run<<" "<<seq<<" "<<op<<" "<<id<<" "<<gen<<" "<<status<<" "<<pid<<" "<<frames<<" "<<exitcode;
            auto current_reply=out.str();
            if(seq==last && input==previous)reply=current_reply;
            if(send(fd,current_reply.data(),current_reply.size(),MSG_NOSIGNAL)!=(ssize_t)current_reply.size()){control_failed=true;break;}
        }
    });
    // TLS ingress runs independently of serial lifecycle work. No lifecycle wait holds pool_mutex.
    bool wire_stop=false,protocol_failed=false;int client=-1,listener=-1;SSL* ssl=nullptr;
    SSL_CTX* ctx=SSL_CTX_new(TLS_server_method());
    std::atomic<int> ingress_fd{-1};std::atomic<bool> watchdog_stop{false};
    std::thread lease_guard([&]{
        while(!watchdog_stop.load() && steady_clock::now()<deadline)usleep(100000);
        if(!watchdog_stop.load()){int s=ingress_fd.load();if(s>=0)shutdown(s,SHUT_RDWR);}
    });
    auto ingress=[&]()->bool {
        if(!ctx || SSL_CTX_set_min_proto_version(ctx,TLS1_3_VERSION)!=1 ||
          SSL_CTX_use_certificate_file(ctx,cert.c_str(),SSL_FILETYPE_PEM)!=1 ||
          SSL_CTX_use_PrivateKey_file(ctx,key.c_str(),SSL_FILETYPE_PEM)!=1 || SSL_CTX_check_private_key(ctx)!=1 ||
          SSL_CTX_load_verify_locations(ctx,ca.c_str(),nullptr)!=1)return false;
        SSL_CTX_set_verify(ctx,SSL_VERIFY_PEER|SSL_VERIFY_FAIL_IF_NO_PEER_CERT,nullptr);
        listener=socket(AF_INET,SOCK_STREAM|SOCK_CLOEXEC,0);int yes=1;setsockopt(listener,SOL_SOCKET,SO_REUSEADDR,&yes,sizeof(yes));
        sockaddr_in addr{};addr.sin_family=AF_INET;addr.sin_addr.s_addr=htonl(INADDR_LOOPBACK);addr.sin_port=htons(port);
        if(bind(listener,(sockaddr*)&addr,sizeof(addr)) || listen(listener,1))return false;
        socklen_t len=sizeof(addr);getsockname(listener,(sockaddr*)&addr,&len);
        std::cout<<"LISTENER_READY "<<ntohs(addr.sin_port)<<"\n"<<std::flush;
        pollfd p{listener,POLLIN,0};if(poll(&p,1,10000)<=0)return false;
        client=accept4(listener,nullptr,nullptr,SOCK_CLOEXEC);if(client<0)return false;ingress_fd.store(client);
        timeval tv{10,0};setsockopt(client,SOL_SOCKET,SO_RCVTIMEO,&tv,sizeof(tv));setsockopt(client,SOL_SOCKET,SO_SNDTIMEO,&tv,sizeof(tv));
        ssl=SSL_new(ctx);SSL_set_fd(ssl,client);if(SSL_accept(ssl)!=1)return false;
        X509* peer=SSL_get1_peer_certificate(ssl);char cn[256]{};
        if(!peer)return false;X509_NAME_get_text_by_NID(X509_get_subject_name(peer),NID_commonName,cn,sizeof(cn));X509_free(peer);
        if(std::string(cn)!="teacher-test")return false;
        uint64_t seq=0;int64_t ts=-1;bool synced=false,hello=false;
        const auto refused=[&](const char* reason){std::cerr<<"S5_INGRESS_FAILED reason="<<reason<<" frames="<<accepted<<"\n";return false;};
        while(steady_clock::now()<deadline) {
            std::array<uint8_t,uuuclass::s3::kHeaderSize> h{};
            if(!read_exact_ssl(ssl,h.data(),h.size()))return refused("header-read");
            auto size=uuuclass::s3::read_u32(h.data()+24);if(size>uuuclass::s3::kMaxPayloadBytes)return refused("frame-size");
            std::vector<uint8_t> bytes(h.begin(),h.end());bytes.resize(h.size()+size);
            if(size && !read_exact_ssl(ssl,bytes.data()+h.size(),size))return refused("payload-read");
            uuuclass::s3::Frame f;if(!uuuclass::s3::decode(bytes.data(),bytes.size(),f).ok || f.sha256!=sha256_bytes(f.payload.data(),f.payload.size()))return refused("frame-hash-or-header");
            if(!hello) {
                if(f.type!=uuuclass::s3::FrameType::Hello || size!=16 || uuuclass::s3::read_u32(f.payload.data())!=1920 ||
                  uuuclass::s3::read_u32(f.payload.data()+4)!=1080 || uuuclass::s3::read_u32(f.payload.data()+8)<5 || uuuclass::s3::read_u32(f.payload.data()+8)>30 || uuuclass::s3::read_u32(f.payload.data()+12)!=1)return false;
                auto ready=uuuclass::s3::encode([]{uuuclass::s3::Frame x;x.type=uuuclass::s3::FrameType::Ready;return x;}());
                if(SSL_write(ssl,ready.data(),ready.size())!=(int)ready.size())return false;
                hello=true;std::cerr<<"s5 ingress authenticated, zero-worker READY is transport-only\n";continue;
            }
            if(f.type==uuuclass::s3::FrameType::Stop){wire_stop=true;return true;}
            if(f.type!=uuuclass::s3::FrameType::Video || f.sequence<=seq || f.timestamp_us<=ts)return refused("video-order");
            bool idr=false,sps=false,pps=false;std::string err;
            if(!uuuclass::s3::validate_video_payload(f.payload,err,idr,sps,pps) || (idr&&(!sps||!pps)) || (!idr&&!synced))return refused("h264-structure");
            uint8_t flags=(idr?uuuclass::s3::kFlagIdr:0)|(sps?uuuclass::s3::kFlagSps:0)|(pps?uuuclass::s3::kFlagPps:0);if(f.flags!=flags)return refused("video-flags");
            if(idr)synced=true;seq=f.sequence;ts=f.timestamp_us;
            bool need=false;for(auto&w:snapshot()){enqueue(*w,bytes,f.sequence,f.sha256,idr);need=w->needs_keyframe.exchange(false)||need;}
            if(need){auto kf=uuuclass::s3::encode([]{uuuclass::s3::Frame x;x.type=uuuclass::s3::FrameType::KeyframeRequest;return x;}());if(SSL_write(ssl,kf.data(),kf.size())!=(int)kf.size())return refused("keyframe-control-write");}
            ++accepted;
        }
        return false;
    };
    protocol_failed=!ingress();
    watchdog_stop=true;lease_guard.join();
    if(ssl){SSL_shutdown(ssl);SSL_free(ssl);}if(client>=0)close(client);if(listener>=0)close(listener);if(ctx)SSL_CTX_free(ctx);
    done=true;control.join();
    // All remaining owned processes stop concurrently under the same single owner.
    // Serial 15 x stalled-stop windows must not overrun participant-time reservations.
    std::vector<std::thread> teardown;
    for(auto&w:snapshot())teardown.emplace_back([&,w]{stop_worker(*w);if(w->exit_status)control_failed=true;std::cerr<<"s5 final worker="<<w->id<<" frames="<<w->received<<" exit="<<w->exit_status<<"\n";});
    for(auto&t:teardown)t.join();
    close(fd);
    std::cout<<"S5_FINAL accepted="<<accepted<<" wire_stop="<<wire_stop<<" protocol_failed="<<protocol_failed<<" control_failed="<<control_failed<<"\n"<<std::flush;
    return accepted>0 && wire_stop && !protocol_failed && !control_failed?0:16;
}
