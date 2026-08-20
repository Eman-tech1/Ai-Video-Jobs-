@echo off
set GIT="C:\Program Files\Git\bin\git.exe"
%GIT% init
%GIT% config user.email "deploy@aivideojobs.app"
%GIT% config user.name "AI Video Jobs"
%GIT% add .
%GIT% commit -m "Initial commit - AI Video Jobs App"
echo DONE
