Netstat | Windows x64

1. Extract the entire archive to its own directory. Run start-helper.bat as a normal user.
2. Open wallpaper/index.html or import it as a Web project in Wallpaper Engine.
   The default address is ws://127.0.0.1:17391/metrics. Close the console with Ctrl+C.
3. Hover to read a range. Click twice to drill down and once more for port details.
   Press Escape or right-click to go back. Blue moves right (RX), violet left (TX).

Standard mode estimates activity. ESTIMATED details show socket counts and mark
unmeasured values with a dash. In ETW mode only measured packets start waves.
IDLE indicates a bound port with no packets or process details in this sample.

ETW is optional. Enable it only on a trusted page. Windows asks for consent and the helper uses an additional local
port (17392). Disable ETW before stopping the helper. No external download is needed.

To reuse settings copy your helper-config.json to helper/config/ before startup.
Keep your previous installation and config. To roll back, stop this helper and
launch the previous copy. Never extract over an existing installation.
