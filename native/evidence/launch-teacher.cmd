@echo off
rem Test launcher for the native client. It runs the executable directly
rem (CreateProcess, not ShellExecute) so Windows does not show the "unknown
rem publisher" shell warning for an unsigned development build. Installed
rem shortcuts start the same executable without that warning.
set TEMP=D:\Ddoc\deepseek-harness\default-workspace\UUUClass-native\.wpftemp
set TMP=%TEMP%
set UUUCLASS_TEST_USER_DATA=D:\Ddoc\deepseek-harness\default-workspace\UUUClass-native\.testdata-wpf-teacher
"D:\Ddoc\deepseek-harness\default-workspace\UUUClass-native\native\publish\teacher\UUUClass.Native.exe"
