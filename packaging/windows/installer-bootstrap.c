#ifndef UNICODE
#define UNICODE
#endif
#define _UNICODE
#include <windows.h>
#include <shlobj.h>
#include <sddl.h>
#include <stdint.h>
#include <stdio.h>

/* Per-user bootstrap, not an alternate installer. Appended original NSIS bytes
 * retain the wizard, arguments, update protocol and exit code. No global edits. */
static WCHAR workspace[MAX_PATH],payload[MAX_PATH];
static DWORD failure;
typedef struct {uint64_t bytes;char magic[8];} PayloadFooter;
static BOOL payload_footer(HANDLE input,LONGLONG file_size,PayloadFooter *footer,LARGE_INTEGER *start){
  IMAGE_DOS_HEADER dos;IMAGE_NT_HEADERS64 nt;DWORD got;LARGE_INTEGER pos;LONGLONG end=file_size;
  pos.QuadPart=0;
  if(!SetFilePointerEx(input,pos,NULL,FILE_BEGIN)||!ReadFile(input,&dos,sizeof(dos),&got,NULL)||got!=sizeof(dos)||dos.e_magic!=IMAGE_DOS_SIGNATURE||dos.e_lfanew<0)return FALSE;
  pos.QuadPart=dos.e_lfanew;
  if(pos.QuadPart>file_size-(LONGLONG)sizeof(nt)||!SetFilePointerEx(input,pos,NULL,FILE_BEGIN)||!ReadFile(input,&nt,sizeof(nt),&got,NULL)||got!=sizeof(nt)||nt.Signature!=IMAGE_NT_SIGNATURE||nt.OptionalHeader.Magic!=IMAGE_NT_OPTIONAL_HDR64_MAGIC)return FALSE;
  /* Unlike other directories, SECURITY.VirtualAddress is an on-disk offset.
   * Authenticode appends its aligned certificate table after our overlay. */
  IMAGE_DATA_DIRECTORY cert=nt.OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_SECURITY];
  if(cert.VirtualAddress||cert.Size){
    if(!cert.VirtualAddress||cert.Size<8||(cert.VirtualAddress&7)||(uint64_t)cert.VirtualAddress+cert.Size!=(uint64_t)file_size)return FALSE;
    end=cert.VirtualAddress;
  }
  for(unsigned padding=0;padding<8;padding++){
    pos.QuadPart=end-padding-sizeof(*footer);
    if(pos.QuadPart<(LONGLONG)sizeof(nt))continue;
    if(!SetFilePointerEx(input,pos,NULL,FILE_BEGIN)||!ReadFile(input,footer,sizeof(*footer),&got,NULL)||got!=sizeof(*footer))return FALSE;
    if(!memcmp(footer->magic,"UUUNSIS1",8)&&footer->bytes>=4096&&footer->bytes<=512ULL*1024*1024&&footer->bytes<(uint64_t)pos.QuadPart){
      start->QuadPart=pos.QuadPart-footer->bytes;return TRUE;
    }
    if(!cert.Size)break; // No arbitrary trailing overlay accepted on unsigned EXEs.
  }
  return FALSE;
}
static BOOL private_dir(void){
  HANDLE token;TOKEN_USER *user=NULL;DWORD n=0;LPWSTR sid=NULL;
  PSECURITY_DESCRIPTOR sd=NULL;SECURITY_ATTRIBUTES sa={sizeof(sa),NULL,FALSE};
  TOKEN_ELEVATION elevation;DWORD returned;
  WCHAR roots[3][MAX_PATH]={{0}},sddl[512];BOOL ok=FALSE;
  if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token))return FALSE;
  GetTokenInformation(token,TokenUser,NULL,0,&n);user=LocalAlloc(LPTR,n);
  if(!user||!GetTokenInformation(token,TokenUser,user,n,&n)||!ConvertSidToStringSidW(user->User.Sid,&sid))goto done;
  if(!GetTokenInformation(token,TokenElevation,&elevation,sizeof(elevation),&returned))goto done;
  if(elevation.TokenIsElevated){
    /* An elevated executable is never extracted to a medium-user writable path. */
    GetWindowsDirectoryW(roots[0],MAX_PATH);wcscat_s(roots[0],MAX_PATH,L"\\Temp");
    wcscpy_s(sddl,512,L"O:BAG:BAD:P(A;OICI;FA;;;SY)(A;OICI;FA;;;BA)");
  }else{
    SHGetFolderPathW(NULL,CSIDL_LOCAL_APPDATA,NULL,SHGFP_TYPE_CURRENT,roots[0]);
    GetTempPathW(MAX_PATH,roots[1]);
    SHGetFolderPathW(NULL,CSIDL_PROFILE,NULL,SHGFP_TYPE_CURRENT,roots[2]);
    swprintf_s(sddl,512,L"D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;%ls)",sid);
  }
  if(!ConvertStringSecurityDescriptorToSecurityDescriptorW(sddl,SDDL_REVISION_1,&sd,NULL))goto done;
  sa.lpSecurityDescriptor=sd;
  for(unsigned i=0;i<3&&!ok;i++){
    if(!roots[i][0]||wcslen(roots[i])>180)continue;
    for(unsigned attempt=0;attempt<3&&!ok;attempt++){
      GUID id;WCHAR guid[40],probe[MAX_PATH];if(FAILED(CoCreateGuid(&id)))goto done;
      StringFromGUID2(&id,guid,40);
      swprintf_s(workspace,MAX_PATH,L"%ls\\UUUCLASS-install-%ls",roots[i],guid);
      if(!CreateDirectoryW(workspace,&sa)){failure=GetLastError();workspace[0]=0;continue;}
      if(GetTempFileNameW(workspace,L"nsa",0,probe)){DeleteFileW(probe);failure=0;ok=TRUE;}
      else{failure=GetLastError();RemoveDirectoryW(workspace);workspace[0]=0;}
    }
  }
done:
  if(sd)LocalFree(sd);if(sid)LocalFree(sid);if(user)LocalFree(user);CloseHandle(token);return ok;
}
static void cleanup(const WCHAR *dir){
  WCHAR pattern[MAX_PATH],file[MAX_PATH];WIN32_FIND_DATAW data;
  swprintf_s(pattern,MAX_PATH,L"%ls\\*",dir);HANDLE h=FindFirstFileW(pattern,&data);
  if(h!=INVALID_HANDLE_VALUE){do{
    if(!wcscmp(data.cFileName,L".")||!wcscmp(data.cFileName,L".."))continue;
    swprintf_s(file,MAX_PATH,L"%ls\\%ls",dir,data.cFileName);
    if(data.dwFileAttributes&FILE_ATTRIBUTE_DIRECTORY){
      if(!(data.dwFileAttributes&FILE_ATTRIBUTE_REPARSE_POINT))cleanup(file);
      RemoveDirectoryW(file);
    }else DeleteFileW(file);
  }while(FindNextFileW(h,&data));FindClose(h);}RemoveDirectoryW(dir);
}
int WINAPI wWinMain(HINSTANCE instance,HINSTANCE prior,LPWSTR arguments,int show){
  WCHAR self[MAX_PATH],command[32768];HANDLE input=INVALID_HANDLE_VALUE,output=INVALID_HANDLE_VALUE;
  LARGE_INTEGER size,offset;PayloadFooter footer;DWORD got,code=2;BYTE buffer[65536];
  STARTUPINFOW startup={sizeof(startup)};PROCESS_INFORMATION child={0};
  SetDllDirectoryW(L"");
  if(!GetModuleFileNameW(NULL,self,MAX_PATH))goto error;
  HANDLE token;TOKEN_ELEVATION elevation;DWORD returned;BOOL allusers=FALSE;
  if(!OpenProcessToken(GetCurrentProcess(),TOKEN_QUERY,&token))goto error;
  BOOL queried=GetTokenInformation(token,TokenElevation,&elevation,sizeof(elevation),&returned);CloseHandle(token);if(!queried)goto error;
  int argc;LPWSTR *argv=CommandLineToArgvW(GetCommandLineW(),&argc);
  if(!argv)goto error;for(int i=1;i<argc;i++)if(!_wcsicmp(argv[i],L"/allusers"))allusers=TRUE;LocalFree(argv);
  if(allusers&&!elevation.TokenIsElevated){
    SHELLEXECUTEINFOW launch={sizeof(launch)};launch.fMask=SEE_MASK_NOCLOSEPROCESS;launch.lpVerb=L"runas";launch.lpFile=self;launch.lpParameters=arguments;launch.nShow=SW_SHOWNORMAL;
    if(!ShellExecuteExW(&launch))goto error;
    WaitForSingleObject(launch.hProcess,INFINITE);GetExitCodeProcess(launch.hProcess,&code);CloseHandle(launch.hProcess);return (int)code;
  }
  if(!private_dir())goto error;
  input=CreateFileW(self,GENERIC_READ,FILE_SHARE_READ,NULL,OPEN_EXISTING,0,NULL);
  if(input==INVALID_HANDLE_VALUE||!GetFileSizeEx(input,&size))goto error;
  if(!payload_footer(input,size.QuadPart,&footer,&offset)||!SetFilePointerEx(input,offset,NULL,FILE_BEGIN))goto error;
  swprintf_s(payload,MAX_PATH,L"%ls\\setup.exe",workspace);
  output=CreateFileW(payload,GENERIC_WRITE,0,NULL,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,NULL);if(output==INVALID_HANDLE_VALUE)goto error;
  while(footer.bytes){DWORD chunk=(DWORD)(footer.bytes>sizeof(buffer)?sizeof(buffer):footer.bytes),written;
    if(!ReadFile(input,buffer,chunk,&got,NULL)||got!=chunk||!WriteFile(output,buffer,got,&written,NULL)||written!=got)goto error;footer.bytes-=got;}
  if(!FlushFileBuffers(output))goto error;CloseHandle(output);output=INVALID_HANDLE_VALUE;CloseHandle(input);input=INVALID_HANDLE_VALUE;
  /* Only this process and its child inherit these values. NSIS validates its
   * temp before scripts; preparing it here is therefore earlier than .onInit. */
  if(!SetEnvironmentVariableW(L"TEMP",workspace)||!SetEnvironmentVariableW(L"TMP",workspace))goto error;
  if(wcslen(payload)+wcslen(arguments)+20>=32768)goto error;
  /* A medium-integrity child cannot elevate from a user-writable extraction
   * directory. Explicit /allusers elevates the outer EXE first, above. Keep /D
   * last and preserve the complete original argument string for the updater. */
  swprintf_s(command,32768,L"\"%ls\" %ls%ls",payload,elevation.TokenIsElevated?L"":L"/currentuser ",arguments);
  if(!CreateProcessW(payload,command,NULL,NULL,FALSE,0,NULL,NULL,&startup,&child))goto error;
  CloseHandle(child.hThread);WaitForSingleObject(child.hProcess,INFINITE);
  if(!GetExitCodeProcess(child.hProcess,&code))code=2;CloseHandle(child.hProcess);goto done;
error:
  if(!failure)failure=GetLastError();
  if(!failure)failure=ERROR_INVALID_DATA;
  {WCHAR message[256];swprintf_s(message,256,L"无法准备安装程序（Windows 错误 %lu）。请确认磁盘可用且允许安装程序运行。",failure);MessageBoxW(NULL,message,L"UUUCLASS 安装",MB_OK|MB_ICONERROR);}
done:
  if(input!=INVALID_HANDLE_VALUE)CloseHandle(input);if(output!=INVALID_HANDLE_VALUE)CloseHandle(output);
  if(workspace[0])cleanup(workspace);return (int)code;
}
