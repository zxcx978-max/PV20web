@echo off
REM PV20 cloud uploader - one cycle (Task Scheduler runs this every minute)
cd /d "%~dp0"
where py >nul 2>nul && (py -3 pv20_cloud_uploader.py --config config.json %*) || (python pv20_cloud_uploader.py --config config.json %*)
