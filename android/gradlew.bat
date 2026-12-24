@echo off
setlocal
set "APP_HOME=%~dp0"
set "JAVA_EXE=java.exe"
if exist "%JAVA_HOME%\bin\java.exe" (
  set "JAVA_EXE=%JAVA_HOME%\bin\java.exe"
  goto runWrapper
)
where java.exe >nul 2>nul
if errorlevel 1 (
  echo ERROR: JDK 17 is required. Set JAVA_HOME or add java.exe to PATH.
  exit /b 1
)
:runWrapper
cd /d "%APP_HOME%"
"%JAVA_EXE%" -classpath "%APP_HOME%gradle\wrapper\gradle-wrapper.jar" org.gradle.wrapper.GradleWrapperMain %*
exit /b %ERRORLEVEL%
