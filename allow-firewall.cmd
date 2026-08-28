@echo off
REM Allow phone/tablet (Expo Go) to reach the iRUN dev server on this PC.
REM Run once as Administrator. Safe: only opens TCP 8081 (Metro) and 3001 (iRUN API).
netsh advfirewall firewall delete rule name="iRUN Metro 8081" >nul 2>&1
netsh advfirewall firewall delete rule name="iRUN API 3001" >nul 2>&1
netsh advfirewall firewall add rule name="iRUN Metro 8081" dir=in action=allow protocol=TCP localport=8081
netsh advfirewall firewall add rule name="iRUN API 3001" dir=in action=allow protocol=TCP localport=3001
echo.
echo Firewall rules added. You can now scan the Expo QR code with Expo Go.
pause