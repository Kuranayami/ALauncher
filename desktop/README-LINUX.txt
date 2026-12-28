ALauncher — Linux (x64) Desktop App (Works on Xfce, GNOME, KDE, Cinnamon)
========================================================================

Quick Start:
1. Extract this archive somewhere writable (e.g., ~/Apps/ALauncher or ~/Downloads/ALauncher).
2. Make sure GTK 3 and WebKit2GTK runtime libraries are installed:
   - Ubuntu / Debian / Xubuntu / Linux Mint:
       sudo apt update && sudo apt install -y libgtk-3-0 libwebkit2gtk-4.1-0 gir1.2-gtk-3.0 gir1.2-webkit2-4.1 fonts-dejavu-core
   - Arch / Manjaro:
       sudo pacman -S gtk3 webkit2gtk-4.1 ttf-dejavu
   - Fedora:
       sudo dnf install gtk3 webkit2gtk4.1 dejavu-sans-fonts dejavu-sans-mono-fonts
3. Run:
       chmod +x ./ALauncher
       ./ALauncher
   (Or run ./ALauncher --web to launch silently and open in your browser.)

Add to Xfce / Linux Applications Menu:
       chmod +x ./install-desktop-shortcut.sh
       ./install-desktop-shortcut.sh

All your servers, mods, backups, Java runtimes, and playit.gg config are stored
in a local `data/` folder right beside `ALauncher` (never uploaded anywhere).
