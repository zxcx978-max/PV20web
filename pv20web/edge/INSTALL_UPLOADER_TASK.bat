@echo off
chcp 65001 >nul
REM ติดตั้ง Task Scheduler: PV20_Cloud_Uploader ทุก 1 นาที, Do not start a new instance, หยุดเองถ้าเกิน 5 นาที
REM ดับเบิลคลิกไฟล์นี้ (ไม่ต้อง Run as administrator ถ้าใช้บัญชีที่ login อยู่)
cd /d "%~dp0"
if not exist config.json (
  echo [!] ยังไม่มี config.json  ให้คัดลอก config.example.json เป็น config.json แล้วแก้ base_url / ingest_key ก่อน
  pause
  exit /b 1
)
powershell -NoProfile -ExecutionPolicy Bypass -Command ^
  "$d='%~dp0'.TrimEnd('\');" ^
  "$a=New-ScheduledTaskAction -Execute (Join-Path $d 'run_uploader.bat') -WorkingDirectory $d;" ^
  "$t=New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes 1);" ^
  "$s=New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries;" ^
  "Register-ScheduledTask -TaskName 'PV20_Cloud_Uploader' -Action $a -Trigger $t -Settings $s -Description 'PV20 web uploader (read-only)' -Force | Out-Null;" ^
  "Get-ScheduledTask -TaskName 'PV20_Cloud_Uploader' | Select-Object TaskName,State | Format-Table -AutoSize"
echo.
echo ทดสอบส่ง 1 รอบตอนนี้...
call run_uploader.bat -v
echo.
echo เสร็จแล้ว ดู log ได้ที่ uploader.log
pause
