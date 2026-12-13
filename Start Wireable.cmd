@echo off
rem Start Wireable: serves this folder on http://localhost:8123/ and opens the app.
rem The app must be served (not opened as a file) to load the repo templates, demos and examples.
cd /d "%~dp0"
where python >nul 2>nul || (echo Python is needed: install it from https://www.python.org/ and run this again. & pause & exit /b 1)
start "" http://localhost:8123/
echo Wireable is running at http://localhost:8123/  -  close this window to stop it.
python -m http.server 8123 --bind 127.0.0.1
