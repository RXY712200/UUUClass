// Win32 glue only. Capture/encoding/decoding are performed by external FFmpeg.
#define NOMINMAX
#include <windows.h>
#include <dxgi1_2.h>
#include <io.h>
#include <fcntl.h>
#include <psapi.h>
#include <atomic>
#include <thread>
#include <mutex>
#include <vector>
#include <string>
#include <iostream>
#include <algorithm>
#include <sstream>
#include <iomanip>
#include <cstring>

constexpr UINT FrameMessage = WM_APP + 1;
std::vector<unsigned char> pixels;
std::mutex pixelsMutex;
std::atomic<bool> pending{false}, quitting{false};
std::atomic<bool> messageQueued{false};
std::atomic<DWORD> inputThread{0};
int width = 1920, height = 1080;
bool fixture = false;
unsigned long long received = 0, presented = 0, tick = 0;
uint64_t pixelGeneration = 0, decodedOrdinal = 0;
HWND watchedWindow = nullptr;
std::atomic<bool> watchedDestroyed{false};
void CALLBACK SourceEvent(HWINEVENTHOOK, DWORD, HWND window, LONG object, LONG child, DWORD, DWORD) {
  if (window == watchedWindow && object == OBJID_WINDOW && child == CHILDID_SELF) watchedDestroyed = true;
}
std::string WindowIdentity(HWND window) {
  DWORD pid = 0; DWORD tid = GetWindowThreadProcessId(window, &pid);
  HANDLE process = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
  FILETIME born{}, exited{}, kernel{}, user{};
  bool valid = process && GetProcessTimes(process, &born, &exited, &kernel, &user);
  if (process) CloseHandle(process);
  if (!valid || !IsWindow(window)) return "";
  ULARGE_INTEGER created{}; created.LowPart=born.dwLowDateTime; created.HighPart=born.dwHighDateTime;
  return std::to_string(pid)+":"+std::to_string(tid)+":"+std::to_string(created.QuadPart)+":"+std::to_string(GetClassLongPtrW(window, GCW_ATOM));
}
struct BackBuffer {
  HDC dc = nullptr; HBITMAP bitmap = nullptr; HGDIOBJ original = nullptr;
  int width = 0, height = 0;
  void clear() {
    if (dc && original) SelectObject(dc, original);
    if (bitmap) DeleteObject(bitmap);
    if (dc) DeleteDC(dc);
    dc = nullptr; bitmap = nullptr; original = nullptr; width = height = 0;
  }
  bool ensure(HDC target, int w, int h) {
    if (dc && width == w && height == h) return true;
    clear();
    if (w <= 0 || h <= 0) return false;
    dc = CreateCompatibleDC(target); bitmap = CreateCompatibleBitmap(target, w, h);
    if (!dc || !bitmap) { clear(); return false; }
    original = SelectObject(dc, bitmap); width = w; height = h;
    return true;
  }
  ~BackBuffer() { clear(); }
} backBuffer;
LRESULT CALLBACK WindowProc(HWND h, UINT m, WPARAM w, LPARAM l) {
  if (m == FrameMessage) messageQueued = false;
  if (m == WM_DESTROY) { quitting = true; PostQuitMessage(0); return 0; }
  // Every paint supplies the entire client image through one completed blit.
  if (m == WM_ERASEBKGND) return 1;
  if (m == WM_TIMER) { ++tick; InvalidateRect(h, nullptr, FALSE); return 0; }
  if (m == WM_PAINT || m == FrameMessage) {
    PAINTSTRUCT ps{}; HDC target = m == WM_PAINT ? BeginPaint(h, &ps) : GetDC(h);
    if (!target) return 0;
    RECT r; GetClientRect(h, &r);
    if (!backBuffer.ensure(target, r.right, r.bottom)) {
      if (m == WM_PAINT) EndPaint(h, &ps); else ReleaseDC(h, target);
      return 0;
    }
    HDC dc = backBuffer.dc;
    bool frameBlitted = false;
    FillRect(dc, &r, static_cast<HBRUSH>(GetStockObject(WHITE_BRUSH)));
    if (fixture) {
      SetTextColor(dc, RGB(10, 30, 70)); SetBkMode(dc, TRANSPARENT);
      auto font = CreateFontW(28, 0, 0, 0, FW_NORMAL, FALSE, FALSE, FALSE, DEFAULT_CHARSET, 0, 0, 0, 0, L"Consolas");
      auto old = SelectObject(dc, font);
      std::wstring line = L"UUUClass owned capture source - HTML / CSS text - frame " + std::to_wstring(tick);
      TextOutW(dc, 20, 24, line.c_str(), static_cast<int>(line.size()));
      TextOutW(dc, 20, 70, L"<h1>1080p screen media</h1>  body { color: blue; }", 47);
      RECT bar{20 + static_cast<LONG>(tick * 9 % 500), 120, 140 + static_cast<LONG>(tick * 9 % 500), 260};
      HBRUSH brush = CreateSolidBrush(RGB(40, 140, 210)); FillRect(dc, &bar, brush); DeleteObject(brush);
      SelectObject(dc, old); DeleteObject(font);
    } else {
      std::lock_guard<std::mutex> guard(pixelsMutex);
      if (!pixels.empty()) {
        BITMAPINFO info{}; info.bmiHeader.biSize = sizeof(BITMAPINFOHEADER);
        info.bmiHeader.biWidth = width; info.bmiHeader.biHeight = -height;
        info.bmiHeader.biPlanes = 1; info.bmiHeader.biBitCount = 32; info.bmiHeader.biCompression = BI_RGB;
        int dw = r.right, dh = static_cast<int>(static_cast<long long>(dw) * height / width);
        if (dh > r.bottom) { dh = r.bottom; dw = static_cast<int>(static_cast<long long>(dh) * width / height); }
        int result = StretchDIBits(dc, (r.right-dw)/2, (r.bottom-dh)/2, dw, dh, 0, 0, width, height, pixels.data(), &info, DIB_RGB_COLORS, SRCCOPY);
        if (pending.exchange(false)) {
          BOOL copied = result != static_cast<int>(GDI_ERROR) && result != 0 && BitBlt(target,0,0,r.right,r.bottom,dc,0,0,SRCCOPY);
          frameBlitted = true;
          if (!copied) { std::cout << "{\"event\":\"paintError\"}" << std::endl; }
          else {
            ++presented;
            uint32_t hash = 2166136261u;
            for (size_t i = 0; i < pixels.size(); i += 4096) hash = (hash ^ pixels[i]) * 16777619u;
            std::cout << "{\"event\":\"presented\",\"frame\":" << presented << ",\"received\":" << received << ",\"generation\":" << pixelGeneration << ",\"decodedOrdinal\":" << decodedOrdinal << ",\"pixelSampleHash\":" << hash << ",\"stride\":" << width*4 << ",\"doubleBuffered\":true,\"frontPixel\":" << GetPixel(target,r.right/2,r.bottom/2) << "}" << std::endl;
          }
        }
      }
    }
    // Fixture and repaint paths also avoid exposing an intermediate blank frame.
    if (!frameBlitted) BitBlt(target,0,0,r.right,r.bottom,dc,0,0,SRCCOPY);
    if (m == WM_PAINT) EndPaint(h, &ps); else ReleaseDC(h, target);
    return 0;
  }
  return DefWindowProcW(h, m, w, l);
}
BOOL CALLBACK Enumerate(HWND h, LPARAM) {
  RECT r{}; GetClientRect(h, &r);
  if (IsWindowVisible(h) && r.right > 0 && r.bottom > 0 && GetWindowTextLengthW(h)) {
    std::wstring title(GetWindowTextLengthW(h)+1,L'\0'); GetWindowTextW(h,title.data(),static_cast<int>(title.size()));
    int size = WideCharToMultiByte(CP_UTF8,0,title.c_str(),-1,nullptr,0,nullptr,nullptr);
    std::string utf8(size,'\0'); WideCharToMultiByte(CP_UTF8,0,title.c_str(),-1,utf8.data(),size,nullptr,nullptr);
    std::ostringstream json;
    for (size_t i=0;i+1<utf8.size();++i) {
      unsigned char c = utf8[i];
      if (c == '"' || c == '\\') json << '\\' << c;
      else if (c < 32) json << "\\u" << std::hex << std::setw(4) << std::setfill('0') << static_cast<unsigned>(c);
      else json << c;
    }
    std::cout << "{\"hwnd\":\"" << reinterpret_cast<uintptr_t>(h) << "\",\"identity\":\"" << WindowIdentity(h) << "\",\"title\":\"" << json.str() << "\",\"width\":" << r.right << ",\"height\":" << r.bottom << "}" << std::endl;
  }
  return TRUE;
}
int main(int argc, char** argv) {
  SetProcessDPIAware();
  std::string mode = argc > 1 ? argv[1] : "";
  if (mode == "--metrics") {
    for (int i=2; i<argc; ++i) {
      DWORD pid = static_cast<DWORD>(std::stoul(argv[i]));
      HANDLE p = OpenProcess(PROCESS_QUERY_INFORMATION|PROCESS_VM_READ, FALSE, pid);
      PROCESS_MEMORY_COUNTERS_EX mem{}; mem.cb = sizeof(mem);
      FILETIME created{}, exited{}, kernel{}, user{};
      if (p && GetProcessMemoryInfo(p, reinterpret_cast<PROCESS_MEMORY_COUNTERS*>(&mem), sizeof(mem)) && GetProcessTimes(p,&created,&exited,&kernel,&user)) {
        ULARGE_INTEGER k{},u{}; k.LowPart=kernel.dwLowDateTime; k.HighPart=kernel.dwHighDateTime; u.LowPart=user.dwLowDateTime; u.HighPart=user.dwHighDateTime;
        std::cout << "{\"pid\":" << pid << ",\"rssBytes\":" << mem.WorkingSetSize << ",\"privateBytes\":" << mem.PrivateUsage << ",\"cpu100ns\":" << k.QuadPart+u.QuadPart << "}" << std::endl;
      } else std::cout << "{\"pid\":" << pid << ",\"unavailable\":true}" << std::endl;
      if (p) CloseHandle(p);
    }
    return 0;
  }
  if (mode == "--sources") { EnumWindows(Enumerate, 0); return 0; }
  if (mode == "--window-info" && argc == 3) {
    HWND target = reinterpret_cast<HWND>(std::stoull(argv[2])); RECT r{};
    const auto identity = WindowIdentity(target);
    if (identity.empty() || !GetClientRect(target, &r) || !IsWindowVisible(target) || IsIconic(target)) return 4;
    std::cout << "{\"hwnd\":\"" << argv[2] << "\",\"identity\":\"" << identity << "\",\"width\":" << r.right << ",\"height\":" << r.bottom << "}" << std::endl;
    return 0;
  }
  if (mode == "--displays") {
    IDXGIFactory1* factory = nullptr;
    HRESULT hr = CreateDXGIFactory1(__uuidof(IDXGIFactory1), reinterpret_cast<void**>(&factory));
    if (FAILED(hr)) return 2;
    IDXGIAdapter1* adapter = nullptr;
    for (UINT a = 0; factory->EnumAdapters1(a, &adapter) == S_OK; ++a) {
      IDXGIOutput* output = nullptr;
      for (UINT i = 0; adapter->EnumOutputs(i, &output) == S_OK; ++i) {
        DXGI_OUTPUT_DESC d{}; output->GetDesc(&d); DXGI_ADAPTER_DESC1 ad{}; adapter->GetDesc1(&ad);
        std::string device; for (const wchar_t* c=d.DeviceName; *c; ++c) { if (*c==L'\\') device+='\\'; device+=static_cast<char>(*c); }
        std::string identity=std::to_string(ad.AdapterLuid.HighPart)+":"+std::to_string(ad.AdapterLuid.LowPart)+":"+std::to_string(reinterpret_cast<uintptr_t>(d.Monitor));
        std::cout << "{\"adapter\":" << a << ",\"output\":" << i << ",\"identity\":\"" << identity << "\",\"device\":\"" << device << "\",\"attached\":" << (d.AttachedToDesktop?"true":"false") << ",\"width\":" << d.DesktopCoordinates.right-d.DesktopCoordinates.left << ",\"height\":" << d.DesktopCoordinates.bottom-d.DesktopCoordinates.top << "}" << std::endl;
        output->Release();
      }
      adapter->Release();
    }
    factory->Release(); return 0;
  }
  if (mode == "--watch" && argc == 4) {
    HWND target = reinterpret_cast<HWND>(std::stoull(argv[2]));
    const std::string expected = argv[3]; watchedWindow = target;
    DWORD pid=0, tid=GetWindowThreadProcessId(target,&pid);
    HWINEVENTHOOK hook=SetWinEventHook(EVENT_OBJECT_DESTROY,EVENT_OBJECT_DESTROY,nullptr,SourceEvent,pid,tid,WINEVENT_OUTOFCONTEXT);
    if (!hook || WindowIdentity(target)!=expected) { if(hook)UnhookWinEvent(hook); return 4; }
    for (;;) {
      MSG message; while(PeekMessageW(&message,nullptr,0,0,PM_REMOVE)) { TranslateMessage(&message); DispatchMessageW(&message); }
      RECT r{}; bool valid = !watchedDestroyed && WindowIdentity(target)==expected && IsWindowVisible(target), minimized = valid && IsIconic(target);
      if (valid) GetClientRect(target, &r);
      std::cout << "{\"event\":\"source\",\"identity\":\"" << expected << "\",\"valid\":" << (valid?"true":"false") << ",\"minimized\":" << (minimized?"true":"false") << ",\"width\":" << r.right << ",\"height\":" << r.bottom << "}" << std::endl;
      if (!valid || minimized) { UnhookWinEvent(hook); return 4; }
      Sleep(200);
    }
  }
  fixture = mode == "--fixture";
  bool framed = mode == "--present-framed";
  if (!fixture && mode != "--present" && !framed) return 2;
  if (!fixture && argc == 4) { width = std::stoi(argv[2]); height = std::stoi(argv[3]); }
  if (width < 2 || height < 2 || width > 1920 || height > 1080) return 2;
  if (!fixture) pixels.resize(static_cast<size_t>(width)*height*4);
  WNDCLASSW wc{}; wc.lpfnWndProc = WindowProc; wc.hInstance = GetModuleHandleW(nullptr); wc.lpszClassName = L"UUUClassBLocalSurface";
  if (!RegisterClassW(&wc)) return 3;
  RECT outer{0,0,fixture?1920:960,fixture?1080:540}; AdjustWindowRect(&outer,WS_OVERLAPPEDWINDOW,FALSE);
  HWND h = CreateWindowW(wc.lpszClassName, fixture ? L"UUUClass owned capture test source" : L"UUUClass local decoded playback", WS_OVERLAPPEDWINDOW, CW_USEDEFAULT, CW_USEDEFAULT, outer.right-outer.left, outer.bottom-outer.top, nullptr, nullptr, wc.hInstance, nullptr);
  if (!h) return 3;
  ShowWindow(h, SW_SHOW); ShowWindow(h, SW_SHOWNORMAL); UpdateWindow(h);
  std::cout << "{\"event\":\"ready\",\"hwnd\":\"" << reinterpret_cast<uintptr_t>(h) << "\",\"width\":" << width << ",\"height\":" << height << "}" << std::endl;
  if (fixture) SetTimer(h, 1, 100, nullptr);
  std::thread input([h,framed]() {
    inputThread = GetCurrentThreadId();
    if (fixture) {
      std::string command;
      while (std::getline(std::cin, command)) {
        if (command == "resize") SetWindowPos(h, nullptr, 0, 0, 800, 500, SWP_NOMOVE|SWP_NOZORDER);
        if (command == "minimize") ShowWindow(h, SW_MINIMIZE);
        if (command == "close") break;
      }
    } else {
      _setmode(_fileno(stdin), _O_BINARY);
      std::vector<unsigned char> next(static_cast<size_t>(width)*height*4);
      for (;;) {
        uint64_t generation=0, ordinal=received+1;
        if (framed) {
          unsigned char header[32]{}; std::cin.read(reinterpret_cast<char*>(header),sizeof(header));
          if (std::cin.gcount()!=sizeof(header)) break;
          uint32_t type=0,size=0,reserved=0; std::memcpy(&type,header+4,4); std::memcpy(&generation,header+8,8); std::memcpy(&ordinal,header+16,8); std::memcpy(&size,header+24,4); std::memcpy(&reserved,header+28,4);
          if (std::memcmp(header,"UBF1",4) || reserved || (type!=0 && type!=1) || (type==0?size!=0:size!=next.size())) break;
          if (type==0) {
            std::lock_guard<std::mutex> guard(pixelsMutex); if(generation<=pixelGeneration)continue;pixelGeneration=generation; pending=false;
            std::cout << "{\"event\":\"reset\",\"generation\":" << generation << "}" << std::endl;
            continue;
          }
        }
        std::cin.read(reinterpret_cast<char*>(next.data()), next.size());
        if (std::cin.gcount() != static_cast<std::streamsize>(next.size())) break;
        { std::lock_guard<std::mutex> guard(pixelsMutex); if (generation < pixelGeneration) continue; pixels.swap(next); ++received; pixelGeneration=generation; decodedOrdinal=ordinal; pending = true; }
        if (!messageQueued.exchange(true)) PostMessageW(h, FrameMessage, 0, 0);
      }
    }
    PostMessageW(h, WM_CLOSE, 0, 0);
  });
  MSG msg{}; while (GetMessageW(&msg, nullptr, 0, 0) > 0) { TranslateMessage(&msg); DispatchMessageW(&msg); }
  // Closing the window must also release a blocked pipe read.
  if (input.joinable()) {
    HANDLE thread = OpenThread(THREAD_TERMINATE, FALSE, inputThread);
    if (thread) { CancelSynchronousIo(thread); CloseHandle(thread); }
    input.join();
  }
  std::cout << "{\"event\":\"closed\",\"received\":" << received << ",\"presented\":" << presented << "}" << std::endl;
  return 0;
}
