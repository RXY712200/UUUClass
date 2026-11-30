#define UNICODE
#include <windows.h>
#include <stdio.h>
int main(void){WCHAR name[100];swprintf(name,100,L"UUUCLASS-Review-%lu-%lu",GetCurrentProcessId(),GetTickCount());SetLastError(0);HWINSTA s=CreateWindowStationW(name,0,WINSTA_CREATEDESKTOP|WINSTA_READATTRIBUTES,NULL);DWORD error=GetLastError();printf("CreateWindowStationW success=%d error=%lu\n",s!=NULL,error);if(s)CloseWindowStation(s);return s?0:1;}
