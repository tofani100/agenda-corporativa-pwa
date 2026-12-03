@echo off
chcp 65001 >nul
title Agenda Corporativa Pernambucanas (DEV)
echo Iniciando servidor local de desenvolvimento...
cd /d "%~dp0frontend"
start "" "http://localhost:5173"
call npm.cmd run dev
