import { useEffect, useRef } from 'react';
import { normalizeScannedBarcode } from '../utils/barcode';

/**
 * Capture-phase global USB HID barcode wedge listener with 3-layer anti-collision protection:
 * 1) Outside inputs: buffers fast HID wedge characters (even if focus drifted to a button/row)
 *    and fires `onScan(normalizedCode)` on Enter.
 * 2) Inside inputs marked `data-scanner-guard="true"` (e.g. cart Qty or inline Stock/Price inputs):
 *    monitors rapid HID burst cadence (<= burstMs per char, >= 6 chars + Enter) and intercepts
 *    it via `onBurstRescue(normalizedCode, activeEl)` BEFORE it commits garbage digits into the input.
 * 3) Supports French AZERTY top-row digits and Arabic-Indic digits via normalizeScannedBarcode.
 */
export function useBarcodeScanner({
  onScan,
  onBurstRescue,
  enabled = true,
  minLength = 4,
  burstMinLength = 6,
  burstThresholdMs = 55,
  idleGapMs = 200,
}) {
  const onScanRef = useRef(onScan);
  const onBurstRescueRef = useRef(onBurstRescue);
  const idleBufRef = useRef('');
  const idleLastTsRef = useRef(0);

  const guardBufRef = useRef('');
  const guardTimesRef = useRef([]);
  const guardTargetRef = useRef(null);

  useEffect(() => {
    onScanRef.current = onScan;
  }, [onScan]);

  useEffect(() => {
    onBurstRescueRef.current = onBurstRescue;
  }, [onBurstRescue]);

  useEffect(() => {
    if (!enabled) {
      idleBufRef.current = '';
      guardBufRef.current = '';
      guardTimesRef.current = [];
      guardTargetRef.current = null;
      return;
    }

    const resetGuard = () => {
      guardBufRef.current = '';
      guardTimesRef.current = [];
      guardTargetRef.current = null;
    };

    const handleKeyDown = (e) => {
      if (e.ctrlKey || e.altKey || e.metaKey) return;

      const active = document.activeElement;
      const tag = active?.tagName;
      const isEditable =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(e.target?.closest?.('input, textarea, select'));

      // --- Path A: Inside a scanner-guarded numeric input (Layer 3 Rescue) ---
      if (isEditable) {
        idleBufRef.current = '';
        const isGuarded = active?.dataset?.scannerGuard === 'true';
        if (!isGuarded) {
          resetGuard();
          return;
        }

        const now = Date.now();
        if (guardTargetRef.current !== active) {
          resetGuard();
          guardTargetRef.current = active;
        }

        if (e.key === 'Enter') {
          const raw = guardBufRef.current;
          const times = guardTimesRef.current;
          resetGuard();

          if (raw.length >= burstMinLength && times.length >= 2) {
            const totalSpan = times[times.length - 1] - times[0];
            const avgInterval = totalSpan / Math.max(1, times.length - 1);
            const code = normalizeScannedBarcode(raw, { minLengthForSearch: 1 });
            if (avgInterval <= burstThresholdMs && code.length >= burstMinLength) {
              e.preventDefault();
              e.stopPropagation();
              if (typeof onBurstRescueRef.current === 'function') {
                onBurstRescueRef.current(code, active);
              } else if (typeof onScanRef.current === 'function') {
                onScanRef.current(code);
              }
            }
          }
          return;
        }

        if (e.key.length === 1) {
          const lastTs = guardTimesRef.current.length > 0
            ? guardTimesRef.current[guardTimesRef.current.length - 1]
            : 0;
          if (lastTs > 0 && now - lastTs > burstThresholdMs * 2) {
            guardBufRef.current = '';
            guardTimesRef.current = [];
          }
          guardBufRef.current += e.key;
          guardTimesRef.current.push(now);
        } else if (e.key === 'Escape' || e.key === 'Tab' || e.key === 'Backspace') {
          resetGuard();
        }
        return;
      }

      // --- Path B: Focus is outside any editable field ---
      resetGuard();
      const now = Date.now();
      if (now - idleLastTsRef.current > idleGapMs) {
        idleBufRef.current = '';
      }
      idleLastTsRef.current = now;

      if (e.key === 'Enter') {
        const raw = idleBufRef.current;
        idleBufRef.current = '';
        const code = normalizeScannedBarcode(raw, { minLengthForSearch: 1 });
        if (code.length >= minLength) {
          e.preventDefault();
          e.stopPropagation();
          onScanRef.current?.(code);
        }
        return;
      }

      if (e.key === 'Escape') {
        idleBufRef.current = '';
        return;
      }

      // Exclude Numpad operator shortcuts (*, +, -) from starting a barcode buffer
      if (
        e.code === 'NumpadMultiply' ||
        e.code === 'NumpadAdd' ||
        e.code === 'NumpadSubtract' ||
        e.key === '*' ||
        e.key === '+' ||
        e.key === '-'
      ) {
        idleBufRef.current = '';
        return;
      }

      if (e.key.length === 1) {
        idleBufRef.current += e.key;
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [enabled, minLength, burstMinLength, burstThresholdMs, idleGapMs]);
}

