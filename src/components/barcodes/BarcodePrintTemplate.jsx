import { useState, useEffect, useRef } from 'react';
import ReactBarcode from 'react-barcode';
import { useAppContext } from '../../context/AppProvider';

export default function BarcodePrintTemplate() {
  const { storeSettings, tr, currency } = useAppContext();
  const [printData, setPrintData] = useState(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const [toast, setToast] = useState(null);
  const settingsRef = useRef(storeSettings);
  const trRef = useRef(tr);

  useEffect(() => {
    settingsRef.current = storeSettings;
  }, [storeSettings]);

  useEffect(() => {
    trRef.current = tr;
  }, [tr]);

  const showToast = (type, text) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 4000);
  };

  useEffect(() => {
    const handleBarcodePrint = (e) => {
      const data = e.detail?.data || null;
      const copies = Math.max(1, Math.min(100, parseInt(e.detail?.copies, 10) || 1));
      const overridePrinter = e.detail?.deviceName;
      if (!data || !data.barcode) return;

      setPrintData(data);
      setIsPrinting(true);

      setTimeout(async () => {
        try {
          const currentSettings = settingsRef.current || {};
          const deviceName = overridePrinter !== undefined ? overridePrinter : (currentSettings.barcodePrinter || '');
          if (window.electronAPI?.printBarcode) {
            const res = await window.electronAPI.printBarcode({
              deviceName,
              copies,
              widthMm: 40,
              heightMm: 30,
            });
            const fn = trRef.current;
            if (res && !res.success) {
              if (res.reason === 'NO_PRINTERS') {
                showToast(
                  'error',
                  fn(
                    'لا توجد طابعة باركود متصلة — يرجى تثبيتها في الإعدادات.',
                    'Aucune imprimante détectée — vérifiez Paramètres → Imprimantes.',
                    'No barcode printer detected — check Settings → Printers.'
                  )
                );
              } else if (res.reason === 'PRINTER_NOT_FOUND') {
                showToast(
                  'error',
                  fn(
                    `طابعة الباركود غير متصلة: ${res.deviceName}`,
                    `Imprimante code-barres introuvable : ${res.deviceName}`,
                    `Barcode printer not found: ${res.deviceName}`
                  )
                );
              } else if (res.reason) {
                showToast('error', res.reason);
              }
            } else if (res?.success) {
              showToast(
                'success',
                fn(
                  `تم إرسال ملصق الباركود (×${copies}) إلى: ${res.deviceName || 'الافتراضية'}`,
                  `Étiquette (×${copies}) envoyée à : ${res.deviceName || 'Imprimante par défaut'}`,
                  `Barcode label (×${copies}) sent to: ${res.deviceName || 'Default printer'}`
                )
              );
            }
          } else {
            window.print();
          }
        } catch (err) {
          console.error('Barcode print error:', err);
          showToast('error', err.message);
        } finally {
          setIsPrinting(false);
          setPrintData(null);
        }
      }, 160);
    };

    window.addEventListener('trigger-barcode-print', handleBarcodePrint);
    return () => window.removeEventListener('trigger-barcode-print', handleBarcodePrint);
  }, []);

  return (
    <>
      {toast && (
        <div
          className={`no-print fixed bottom-5 start-5 z-[9999] px-4 py-3 rounded-2xl shadow-2xl border text-xs font-bold max-w-sm ${
            toast.type === 'error'
              ? 'bg-red-600 text-white border-red-500'
              : 'bg-emerald-600 text-white border-emerald-500'
          }`}
        >
          {toast.text}
        </div>
      )}

      {printData && isPrinting && (
        <div
          className="print-only print-active flex items-center justify-center"
          style={{
            width: '40mm',
            height: '30mm',
            padding: '1.5mm',
            boxSizing: 'border-box',
            background: 'white',
            color: 'black',
            overflow: 'hidden',
          }}
        >
          <style>{`@media print { @page { size: 40mm 30mm; margin: 0; } }`}</style>
          <div className="text-center flex flex-col items-center justify-center w-full h-full">
            <p
              style={{
                fontSize: '8.5px',
                fontWeight: 'bold',
                margin: '0 0 1px 0',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                maxWidth: '37mm',
                color: 'black',
              }}
            >
              {printData.name}
            </p>
            <ReactBarcode
              value={String(printData.barcode)}
              width={1.15}
              height={28}
              fontSize={9}
              margin={0}
              background="transparent"
            />
            <p style={{ fontSize: '11px', fontWeight: '900', margin: '1px 0 0 0', color: 'black' }}>
              {Number(printData.sellingPrice || 0).toLocaleString()} {currency}
            </p>
          </div>
        </div>
      )}
    </>
  );
}
