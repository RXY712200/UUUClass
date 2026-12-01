// B-owned Windows adapter. Observer/room API provenance:
// server-media be8e7b3dc3a2c856f742df7d38baaaf8528176f2 src/s2_rtc_probe.cpp.
// SDK headers/libraries are external, never vendored. No-room is the default.
#define NOMINMAX
#include <windows.h>
#include <bcrypt.h>
#include <delayimp.h>
#include <bytertc_engine.h>
#include <bytertc_room.h>
#include <algorithm>
#include <array>
#include <atomic>
#include <chrono>
#include <condition_variable>
#include <cstdint>
#include <cstring>
#include <deque>
#include <iostream>
#include <mutex>
#include <memory>
#include <string>
#include <thread>
#include <vector>

constexpr size_t HeaderSize=80, MaxAU=2*1024*1024, MaxQueueBytes=4*1024*1024;
using Bytes=std::vector<uint8_t>;
uint32_t u32(const uint8_t* p){uint32_t v;std::memcpy(&v,p,4);return v;}
uint64_t u64(const uint8_t* p){uint64_t v;std::memcpy(&v,p,8);return v;}
void put32(uint8_t* p,uint32_t v){std::memcpy(p,&v,4);}
void put64(uint8_t* p,uint64_t v){std::memcpy(p,&v,8);}
std::array<uint8_t,32> digest(const Bytes& bytes){
  std::array<uint8_t,32> out{};
  BCRYPT_ALG_HANDLE alg=nullptr;
  if(BCryptOpenAlgorithmProvider(&alg,BCRYPT_SHA256_ALGORITHM,nullptr,0)<0)throw std::runtime_error("SHA provider");
  NTSTATUS result=BCryptHash(alg,nullptr,0,const_cast<PUCHAR>(bytes.data()),static_cast<ULONG>(bytes.size()),out.data(),static_cast<ULONG>(out.size()));
  BCryptCloseAlgorithmProvider(alg,0);if(result<0)throw std::runtime_error("SHA computation");return out;
}
struct Packet {uint8_t type=3,flags=0;uint64_t generation=1,sequence=0,timestamp=0,stream=1;uint32_t status=0;Bytes bytes;};
Bytes encode(const Packet& p){
  Bytes b(HeaderSize+p.bytes.size());std::memcpy(b.data(),"UR47",4);b[4]=p.type;b[5]=p.flags;
  put64(b.data()+8,p.generation);put64(b.data()+16,p.sequence);put64(b.data()+24,p.timestamp);put64(b.data()+32,p.stream);
  put32(b.data()+40,static_cast<uint32_t>(p.bytes.size()));put32(b.data()+44,p.status);
  const auto hash=digest(p.bytes);std::copy(hash.begin(),hash.end(),b.begin()+48);std::copy(p.bytes.begin(),p.bytes.end(),b.begin()+HeaderSize);return b;
}
uint8_t nalFlags(const Bytes& b){uint8_t flags=0;bool vcl=false;
  for(size_t i=0;i+3<b.size();++i){if(b[i] || b[i+1])continue;size_t n=b[i+2]==1?i+3:(b[i+2]==0 && b[i+3]==1?i+4:0);if(!n || n>=b.size())continue;uint8_t t=b[n]&31;if(t==5)flags|=1;if(t==7)flags|=2;if(t==8)flags|=4;if(t==1||t==5)vcl=true;i=n;}
  if(!vcl || ((flags&1) && flags!=7))throw std::runtime_error("invalid recovery AU");return flags;
}
bool readAll(HANDLE fd,uint8_t* bytes,size_t size){while(size){DWORD n=0;if(!ReadFile(fd,bytes,static_cast<DWORD>(std::min<size_t>(size,65536)),&n,nullptr)||!n)return false;bytes+=n;size-=n;}return true;}
bool writeAll(HANDLE fd,const Bytes& bytes){size_t offset=0;while(offset<bytes.size()){DWORD n=0;if(!WriteFile(fd,bytes.data()+offset,static_cast<DWORD>(std::min<size_t>(bytes.size()-offset,65536)),&n,nullptr)||!n)return false;offset+=n;}return true;}

class Inbox {
 public:
  std::mutex mutex;std::condition_variable wake;std::deque<Packet> pending;
  std::atomic<bool> closed{false},fault{false},needKeyframe{false},discardQueued{false},waiting{true},active{true};
  std::atomic<uint32_t> roomStatus{0};
  std::atomic<uint64_t> generation{1},stream{1},copied{0},dropped{0},stale{0},written{0},peakBytes{0},peakFrames{0},writeStarted{0};
  std::string expected="fixture.teacher";size_t queuedBytes=0;std::atomic<uint64_t> callbackSequence{0};
  // Assigned publisher identity and the SDK stream id bound only after it matches.
  std::mutex identityMutex;std::string expectedPublisher;
  void setExpected(const std::string& stream,const std::string& publisher){std::lock_guard<std::mutex> lock(identityMutex);expected=stream;expectedPublisher=publisher;}
  std::string expectedStream(){std::lock_guard<std::mutex> lock(identityMutex);return expected;}
  std::string publisherUser(){std::lock_guard<std::mutex> lock(identityMutex);return expectedPublisher;}
  bool publisherMatches(const char* user){if(!user||!*user)return false;std::lock_guard<std::mutex> lock(identityMutex);return !expectedPublisher.empty() && expectedPublisher==user;}
  void bind(uint64_t token,uint64_t epoch){std::lock_guard<std::mutex> lock(mutex);dropped+=pending.size();pending.clear();queuedBytes=0;stream=token;generation=epoch;waiting=true;active=true;callbackSequence=0;needKeyframe=true;wake.notify_all();}
  void receive(const char* id,const bytertc::IEncodedVideoFrame& frame){
    // No wait on SDK threads: contention/drop requests independent recovery.
    const uint64_t capturedGeneration=generation.load(),capturedStream=stream.load(),sequence=++callbackSequence;
    std::unique_lock<std::mutex> lock(mutex,std::try_to_lock);
    if(!lock.owns_lock()){dropped++;waiting=true;discardQueued=true;needKeyframe=true;return;}
    if(discardQueued.exchange(false)){dropped+=pending.size();pending.clear();queuedBytes=0;waiting=true;}
    if(capturedGeneration!=generation || capturedStream!=stream){stale++;return;}
    if(closed || !active || !id || expectedStream()!=id){stale++;return;}
    int size=frame.dataSize();
    if(size<=0 || static_cast<size_t>(size)>MaxAU || !frame.data() || frame.codecType()!=bytertc::kVideoCodecTypeH264 || frame.width()<2 || frame.width()>1920 || frame.height()<2 || frame.height()>1080 || frame.timestampUs()<0){fault=true;wake.notify_all();return;}
    const bool key=frame.pictureType()==bytertc::kVideoPictureTypeI;
    if(pending.size()>=2 || queuedBytes+size>MaxQueueBytes){dropped+=pending.size();pending.clear();queuedBytes=0;waiting=true;needKeyframe=true;}
    if(waiting && !key){dropped++;return;}
    Packet p;p.generation=generation;p.stream=stream;p.sequence=sequence;p.timestamp=static_cast<uint64_t>(frame.timestampUs());
    p.bytes.assign(frame.data(),frame.data()+size); // copy before SDK callback returns
    waiting=false;queuedBytes+=size;copied++;pending.push_back(std::move(p));
    peakBytes=std::max<uint64_t>(peakBytes.load(),queuedBytes);peakFrames=std::max<uint64_t>(peakFrames.load(),pending.size());wake.notify_one();
  }
  void finish(){closed=true;wake.notify_all();}
};
class Observer final:public bytertc::IRemoteEncodedVideoFrameObserver {
 public: explicit Observer(Inbox& inbox):inbox_(inbox){}
  void onRemoteEncodedVideoFrame(const char* streamId,const bytertc::StreamInfo&,const bytertc::IEncodedVideoFrame& frame)override {inbox_.receive(streamId,frame);}
 private:Inbox& inbox_;
};
class FixtureFrame final:public bytertc::IEncodedVideoFrame {
 public:Bytes bytes;int64_t timestamp=0;bool key=false;
  bytertc::VideoCodecType codecType()const override{return bytertc::kVideoCodecTypeH264;}
  int64_t timestampUs()const override{return timestamp;}int64_t timestampDtsUs()const override{return timestamp;}
  int width()const override{return 1920;}int height()const override{return 1080;}
  bytertc::VideoPictureType pictureType()const override{return key?bytertc::kVideoPictureTypeI:bytertc::kVideoPictureTypeP;}
  bytertc::VideoRotation rotation()const override{return bytertc::kVideoRotation0;}
  uint8_t* data()const override{return const_cast<uint8_t*>(bytes.data());}int dataSize()const override{return static_cast<int>(bytes.size());}
  bytertc::IEncodedVideoFrame* shallowCopy()const override{return nullptr;}void release()override{}
};
struct EngineEvents final:bytertc::IRTCEngineEventHandler {Inbox& inbox;explicit EngineEvents(Inbox& q):inbox(q){}void onError(int)override{inbox.fault=true;}};
struct RoomEvents final:bytertc::IRTCRoomEventHandler {
  Inbox& inbox;bytertc::IRTCEngine* engine;bytertc::IRTCRoom* room;std::atomic<int> roomState{-1};std::atomic<bool> left{false};
  RoomEvents(Inbox& q,bytertc::IRTCEngine* e,bytertc::IRTCRoom* r):inbox(q),engine(e),room(r){}
  void onRoomStateChanged(const char*,const char*,int state,const char*)override {roomState=state;inbox.roomStatus=state==0?1:2;if(state<0)inbox.fault=true;}
  void onLeaveRoom(const bytertc::RtcRoomStats&)override {left=true;}
  void onUserPublishStreamVideo(const char* id,const bytertc::StreamInfo& info,bool publish)override {
    if(!id || !*id)return;
    // The room may contain other publishers; only the authenticated assigned
    // publisher carried in the private grant is adopted. Unrelated publish or
    // unpublish events are ignored, including their stream ids.
    if(!info.user_id || !inbox.publisherMatches(info.user_id))return;
    if(!publish){
      if(inbox.expectedStream()!=id)return;
      std::lock_guard<std::mutex> lock(inbox.mutex);inbox.active=false;inbox.waiting=true;inbox.generation++;inbox.pending.clear();inbox.queuedBytes=0;return;
    }
    inbox.setExpected(id,info.user_id);
    inbox.bind(1,inbox.generation+1);
    if(engine->setVideoDecoderConfig(id,bytertc::kVideoDecoderConfigEncode)!=0 || room->subscribeStreamVideo(id,true)!=0 || engine->requestRemoteVideoKeyFrame(id)!=0)inbox.fault=true;
  }
};
struct Session {std::string app,room,user,token,stream,publisher;uint32_t seconds=0;};
Session session(const Bytes& bytes){
  Session s;size_t at=0;
  auto field=[&](size_t max){if(at+4>bytes.size())throw std::runtime_error("private config truncated");uint32_t n=u32(bytes.data()+at);at+=4;if(!n || n>max || at+n>bytes.size())throw std::runtime_error("private config field bound");std::string v(reinterpret_cast<const char*>(bytes.data()+at),n);at+=n;if(v.find('\0')!=std::string::npos)throw std::runtime_error("private config NUL");return v;};
  s.app=field(256);s.room=field(256);s.user=field(256);s.token=field(8192);s.stream=field(256);s.publisher=field(256);
  if(at+4!=bytes.size())throw std::runtime_error("private config size");s.seconds=u32(bytes.data()+at);if(!s.seconds || s.seconds>3600)throw std::runtime_error("private config duration");return s;
}
int main(int argc,char** argv){
  bool live=false,allow=false;uint64_t maxMs=12000;unsigned fixtureDelay=0;std::string sdkDirectory;
  for(int i=1;i<argc;++i){std::string a=argv[i];if(a=="--sdk-receiver")live=true;else if(a=="--allow-room-join")allow=true;else if(a=="--fixture"){}else if(a=="--sdk-dir" && i+1<argc)sdkDirectory=argv[++i];else if(a=="--max-ms" && i+1<argc)maxMs=std::stoull(argv[++i]);else if(a=="--fixture-writer-delay-ms" && i+1<argc)fixtureDelay=std::stoul(argv[++i]);else return 2;}
  if(maxMs<500 || maxMs>3600000 || fixtureDelay>500)return 2;
  if(live && (!allow || sdkDirectory.empty())){std::cerr<<"{\"event\":\"refused\",\"sdkInitialized\":false}"<<std::endl;return 3;}
  SetDefaultDllDirectories(LOAD_LIBRARY_SEARCH_SYSTEM32|LOAD_LIBRARY_SEARCH_USER_DIRS);
  Inbox inbox;Observer observer(inbox);HANDLE input=GetStdHandle(STD_INPUT_HANDLE),output=GetStdHandle(STD_OUTPUT_HANDLE);
  const DWORD mainThreadId=GetCurrentThreadId();std::atomic<DWORD> writerThreadId{0};std::atomic<bool> finished{false};bool explicitStop=false;
  uint64_t starts=GetTickCount64();std::atomic<uint64_t> lifetimeDeadline{starts+maxMs};std::atomic<uint32_t> sdkInitializations{0};
  bytertc::IRTCEngine* engine=nullptr;bytertc::IRTCRoom* room=nullptr;EngineEvents engineEvents(inbox);std::unique_ptr<RoomEvents> roomEvents;Session config;
  std::thread writer([&]{
    writerThreadId=GetCurrentThreadId();
    auto send=[&](Packet p){inbox.writeStarted=GetTickCount64();bool ok=writeAll(output,encode(p));inbox.writeStarted=0;if(!ok)inbox.fault=true;return ok;};
    try{
      Packet ready;ready.type=1;if(!send(ready))return;
      uint64_t lastGeneration=1;uint32_t lastRoom=0;
      for(;;){
        if(lastRoom!=inbox.roomStatus){lastRoom=inbox.roomStatus;Packet status;status.type=1;status.status=100+lastRoom;if(!send(status))break;}
        if(lastGeneration!=inbox.generation){lastGeneration=inbox.generation;Packet binding;binding.type=2;binding.generation=lastGeneration;binding.stream=inbox.stream;binding.status=inbox.active?1:0;if(!send(binding))break;}
        Packet p;
        {std::unique_lock<std::mutex> lock(inbox.mutex);inbox.wake.wait_for(lock,std::chrono::milliseconds(50),[&]{return inbox.closed||inbox.fault||!inbox.pending.empty();});
          if(inbox.discardQueued.exchange(false)){inbox.dropped+=inbox.pending.size();inbox.pending.clear();inbox.queuedBytes=0;inbox.waiting=true;}
          if(inbox.fault)break;if(inbox.pending.empty()){if(inbox.closed)break;}
          else {p=std::move(inbox.pending.front());inbox.pending.pop_front();inbox.queuedBytes-=p.bytes.size();}}
        if(inbox.needKeyframe.exchange(false)){Packet request;request.type=4;request.generation=inbox.generation;request.stream=inbox.stream;if(!send(request))break;}
        if(p.bytes.empty())continue;
        if(fixtureDelay)Sleep(fixtureDelay);
        if(p.generation!=inbox.generation || p.stream!=inbox.stream){inbox.stale++;continue;}
        p.flags=nalFlags(p.bytes);if(!send(std::move(p)))break;inbox.written++;
      }
      if(!inbox.fault){Packet done;done.type=5;send(done);}
    }catch(const std::exception&){inbox.fault=true;}
  });
  std::thread watchdog([&]{while(!finished){
    const auto now=GetTickCount64(),writingSince=inbox.writeStarted.load();if(now>lifetimeDeadline || (writingSince && now>=writingSince && now-writingSince>2000) || inbox.fault){
      inbox.fault=true;HANDLE w=OpenThread(THREAD_TERMINATE,FALSE,writerThreadId);if(w){CancelSynchronousIo(w);CloseHandle(w);}HANDLE m=OpenThread(THREAD_TERMINATE,FALSE,mainThreadId);if(m){CancelSynchronousIo(m);CloseHandle(m);}inbox.wake.notify_all();break;}
    Sleep(20);
  }});
  try{
    uint64_t previousSeq=0,previousStamp=0;bool hasStamp=false;
    for(;;){
      std::array<uint8_t,HeaderSize> h{};if(!readAll(input,h.data(),h.size()))throw std::runtime_error("truncated IPC or missing STOP");
      uint8_t type=h[4];uint32_t size=u32(h.data()+40);
      if(std::memcmp(h.data(),"UR47",4) || h[6] || h[7] || size>MaxAU || !(type==2||type==3||type==4||type==5||type==7))throw std::runtime_error("IPC header bound");
      if(type==7 && (!live || engine || size>16384))throw std::runtime_error("private config refused");
      Bytes bytes(size);if(size && !readAll(input,bytes.data(),size))throw std::runtime_error("truncated IPC payload");
      const auto checkedHash=digest(bytes);if(!std::equal(checkedHash.begin(),checkedHash.end(),h.begin()+48))throw std::runtime_error("IPC digest mismatch");
      if(type==5){if(size)throw std::runtime_error("STOP payload");explicitStop=true;break;}
      if(type==2){if(live || size || !u64(h.data()+8) || !u64(h.data()+32) || u64(h.data()+8)<=inbox.generation)throw std::runtime_error("fixture binding invalid");inbox.bind(u64(h.data()+32),u64(h.data()+8));previousSeq=0;hasStamp=false;continue;}
      if(type==4){if(size)throw std::runtime_error("keyframe payload");if(engine && engine->requestRemoteVideoKeyFrame(inbox.expectedStream().c_str())!=0)throw std::runtime_error("SDK keyframe request failed");continue;}
      if(type==7){
        config=session(bytes);if(static_cast<uint64_t>(config.seconds)*1000>maxMs)throw std::runtime_error("session exceeds native lifetime");lifetimeDeadline=std::min<uint64_t>(lifetimeDeadline.load(),starts+static_cast<uint64_t>(config.seconds)*1000);inbox.setExpected(config.stream,config.publisher);
        int count=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,sdkDirectory.c_str(),-1,nullptr,0);if(!count)throw std::runtime_error("SDK directory encoding");
        std::wstring directory(count,L'\0');MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,sdkDirectory.c_str(),-1,directory.data(),count);directory.resize(count-1);
        if(directory.size()<3 || directory[1]!=L':')throw std::runtime_error("SDK directory must be absolute");
        if(!AddDllDirectory(directory.c_str()) || !LoadLibraryExW((directory+L"\\VolcEngineRTC.dll").c_str(),nullptr,LOAD_LIBRARY_SEARCH_DLL_LOAD_DIR|LOAD_LIBRARY_SEARCH_SYSTEM32))throw std::runtime_error("SDK runtime unavailable");
        bytertc::EngineConfig ec;ec.app_id=config.app.c_str();sdkInitializations++;
        engine=bytertc::IRTCEngine::createRTCEngine(ec,&engineEvents);if(!engine)throw std::runtime_error("SDK engine create failed");
        if(engine->registerRemoteEncodedVideoFrameObserver(&observer)!=0)throw std::runtime_error("SDK observer register failed");
        room=engine->createRTCRoom(config.room.c_str());if(!room)throw std::runtime_error("SDK room create failed");
        roomEvents=std::make_unique<RoomEvents>(inbox,engine,room);room->setRTCRoomEventHandler(roomEvents.get());
        bytertc::UserInfo user{config.user.c_str(),nullptr};bytertc::RTCRoomConfig rc;rc.is_auto_publish_audio=false;rc.is_auto_publish_video=false;rc.is_auto_subscribe_audio=false;rc.is_auto_subscribe_video=false;
        if(room->joinRoom(config.token.c_str(),user,true,rc)!=0)throw std::runtime_error("SDK room join rejected");
        continue;
      }
      if(live)throw std::runtime_error("fixture AU forbidden in SDK mode");
      if(u64(h.data()+8)!=inbox.generation || u64(h.data()+32)!=inbox.stream){inbox.stale++;continue;}
      uint64_t seq=u64(h.data()+16),stamp=u64(h.data()+24);if(seq<=previousSeq || (hasStamp && stamp<=previousStamp))throw std::runtime_error("fixture order regression");previousSeq=seq;previousStamp=stamp;hasStamp=true;
      if(nalFlags(bytes)!=h[5])throw std::runtime_error("fixture flags mismatch");
      FixtureFrame frame;frame.bytes=std::move(bytes);frame.timestamp=static_cast<int64_t>(stamp);frame.key=(h[5]&1)!=0;bytertc::StreamInfo info{};
      observer.onRemoteEncodedVideoFrame(inbox.expected.c_str(),info,frame);
      std::fill(frame.bytes.begin(),frame.bytes.end(),uint8_t{0}); // exercise callback ownership
    }
  }catch(const std::exception& e){inbox.fault=true;std::cerr<<"{\"event\":\"failure\",\"reason\":\""<<e.what()<<"\"}"<<std::endl;}
  if(room){room->leaveRoom();for(int i=0;i<50 && !roomEvents->left;++i)Sleep(20);room->setRTCRoomEventHandler(nullptr);room->destroy();}
  if(engine){engine->registerRemoteEncodedVideoFrameObserver(nullptr);engine->destroyRTCEngine();}
  SecureZeroMemory(config.token.data(),config.token.size());
  inbox.finish();writer.join();finished=true;watchdog.join();
  bool sdkLoaded=GetModuleHandleW(L"VolcEngineRTC.dll")!=nullptr;
  std::cerr<<"{\"event\":\"summary\",\"sdkInitializations\":"<<sdkInitializations<<",\"sdkLoaded\":"<<(sdkLoaded?"true":"false")<<",\"copied\":"<<inbox.copied<<",\"written\":"<<inbox.written<<",\"dropped\":"<<inbox.dropped<<",\"stale\":"<<inbox.stale<<",\"peakBytes\":"<<inbox.peakBytes<<",\"peakFrames\":"<<inbox.peakFrames<<",\"stop\":"<<(explicitStop?"true":"false")<<",\"fault\":"<<(inbox.fault?"true":"false")<<"}"<<std::endl;
  return inbox.fault||!explicitStop?10:0;
}
