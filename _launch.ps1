$p = Start-Process -FilePath "D:\Programs\Later App By_Cortix\working now\Save for Later-win32-x64\Save for Later.exe" -ArgumentList '--remote-debugging-port=9231' -PassThru
$p.Id | Out-File -Encoding ascii "D:\Programs\Later App By_Cortix\_pid.txt"
