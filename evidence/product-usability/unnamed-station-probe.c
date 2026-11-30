#define UNICODE
#include <windows.h>
#include <aclapi.h>
#include <stdio.h>
static int probe(FILE *out){PSECURITY_DESCRIPTOR relative=NULL;DWORD result=GetSecurityInfo(GetProcessWindowStation(),SE_WINDOW_OBJECT,DACL_SECURITY_INFORMATION,NULL,NULL,NULL,NULL,&relative);if(result){fprintf(out,"GetSecurityInfo=%lu\n",result);return 2;}
DWORD ns=0,nd=0,nsa=0,no=0,ng=0;MakeAbsoluteSD(relative,NULL,&ns,NULL,&nd,NULL,&nsa,NULL,&no,NULL,&ng);PSECURITY_DESCRIPTOR sd=LocalAlloc(LPTR,ns);PACL dacl=LocalAlloc(LPTR,nd),sacl=LocalAlloc(LPTR,nsa);PSID owner=LocalAlloc(LPTR,no),group=LocalAlloc(LPTR,ng);
if(!MakeAbsoluteSD(relative,sd,&ns,dacl,&nd,sacl,&nsa,owner,&no,group,&ng)){fprintf(out,"MakeAbsoluteSD=%lu\n",GetLastError());return 2;}
SECURITY_ATTRIBUTES attributes={sizeof(attributes),sd,FALSE};SetLastError(0);HWINSTA station=CreateWindowStationW(NULL,0,GENERIC_READ|WINSTA_CREATEDESKTOP,&attributes);DWORD first=GetLastError();fprintf(out,"unnamed first success=%d error=%lu mask=0x%lx\n",station!=NULL,first,(DWORD)(GENERIC_READ|WINSTA_CREATEDESKTOP));if(!station&&first==ERROR_ACCESS_DENIED){station=CreateWindowStationW(NULL,0,WINSTA_READATTRIBUTES|WINSTA_CREATEDESKTOP,&attributes);fprintf(out,"unnamed fallback success=%d error=%lu mask=0x%lx\n",station!=NULL,GetLastError(),(DWORD)(WINSTA_READATTRIBUTES|WINSTA_CREATEDESKTOP));}
if(station)CloseWindowStation(station);LocalFree(relative);LocalFree(sd);LocalFree(dacl);LocalFree(sacl);LocalFree(owner);LocalFree(group);return station?0:1;}
#ifdef OWNER_DESKTOP
int WINAPI WinMain(HINSTANCE a,HINSTANCE b,LPSTR c,int d){FILE *f=fopen("D:/CLASS-Delivery/UUUCLASS-Usability-Review-20261130/unnamed-desktop-result.txt","w");if(!f)return 3;int result=probe(f);fclose(f);MessageBoxW(NULL,L"精确的未命名窗口站结果已保存到同目录 unnamed-desktop-result.txt。未修改权限或安全设置。",L"Chromium 等效诊断",MB_OK);return result;}
#else
int main(void){return probe(stdout);}
#endif
