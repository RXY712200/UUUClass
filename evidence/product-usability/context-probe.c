#define UNICODE
#include <windows.h>
#include <stdio.h>
int main(void){WCHAR station[256]={0},desktop[256]={0};DWORD n;GetUserObjectInformationW(GetProcessWindowStation(),UOI_NAME,station,sizeof station,&n);GetUserObjectInformationW(GetThreadDesktop(GetCurrentThreadId()),UOI_NAME,desktop,sizeof desktop,&n);BOOL job=0;IsProcessInJob(GetCurrentProcess(),NULL,&job);JOBOBJECT_BASIC_UI_RESTRICTIONS limits={0};BOOL query=QueryInformationJobObject(NULL,JobObjectBasicUIRestrictions,&limits,sizeof limits,NULL);printf("station=%ls desktop=%ls job=%d query=%d uiRestrictions=0x%lx\n",station,desktop,job,query,limits.UIRestrictionsClass);}
