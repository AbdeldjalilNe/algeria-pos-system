#!/usr/bin/env bash
# Virtual USB HID Barcode Scanner Simulator for Dz POS Pro (Linux X11 via xdotool)
# Emulates a real handheld USB barcode scanner (~8ms/char + Enter) into the Dz POS Pro window.
set -euo pipefail

if ! command -v xdotool >/dev/null 2>&1; then
  echo "Error: xdotool is not installed."
  exit 1
fi

find_pos_window() {
  xdotool search --name "Dz POS Pro" 2>/dev/null | head -n 1 || true
}

send_scan() {
  local code="$1"
  local win_id
  win_id=$(find_pos_window)
  if [ -z "$win_id" ]; then
    echo "Error: Could not find an open 'Dz POS Pro' window!"
    exit 1
  fi
  xdotool windowactivate --sync "$win_id"
  sleep 0.15
  xdotool type --window "$win_id" --delay 8 --clearmodifiers "$code"
  xdotool key --window "$win_id" Return
  echo "[SCANNER SIM] Sent barcode: $code + Enter -> Dz POS Pro (window $win_id)"
}

if [ "${1:-}" != "" ]; then
  send_scan "$1"
  exit 0
fi

echo "=== Virtual USB Barcode Scanner Simulator (Dz POS Pro) ==="
echo "Sample Algerian 42k barcodes to try:"
echo "  1) 6130640000727  (A/RASAGE CHIVAS POL)"
echo "  2) 6130336001823  (CHIPS MAHBOUL POMME DE TERRE - secondary Ref EAN)"
echo "  3) 6134602000190  (ARRUPAN GM)"
echo "  4) 6133275000018  (SAIDA)"
echo "  5) 6134379000126  (BIO AGLUT COUSCOUS DE RIZ 500G)"
echo ""
echo "Focus the search/barcode input in Dz POS Pro, then type a barcode (or 1-5) here and press Enter (q to quit):"

while true; do
  read -r -p "Scan> " input || break
  case "$input" in
    q|quit|exit) break ;;
    1) send_scan "6130640000727" ;;
    2) send_scan "6130336001823" ;;
    3) send_scan "6134602000190" ;;
    4) send_scan "6133275000018" ;;
    5) send_scan "6134379000126" ;;
    "") continue ;;
    *) send_scan "$input" ;;
  esac
done
