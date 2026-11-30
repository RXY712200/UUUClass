#define UNICODE
#include <windows.h>
#include <shellapi.h>
#include <stdio.h>
int WINAPI wWinMain(HINSTANCE a,HINSTANCE b,LPWSTR c,int d){int n;LPWSTR *v=CommandLineToArgvW(GetCommandLineW(),&n);WCHAR dir[MAX_PATH],file[MAX_PATH];GetTempPathW(MAX_PATH,dir);if(!GetTempFileNameW(dir,L"nsa",0,file))return 91;DeleteFileW(file);for(int i=1;i<n;i++)if(!wcsncmp(v[i],L"--record=",9)){FILE *out=_wfopen(v[i]+9,L"w, ccs=UTF-8");if(!out)return 92;fwprintf(out,L"%ls\n%ls",dir,GetCommandLineW());fclose(out);}LocalFree(v);return 37;}
