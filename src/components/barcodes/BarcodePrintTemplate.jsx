import { useState, useEffect, useRef } from 'react';
import ReactBarcode from 'react-barcode';
import { useAppContext } from '../../context/AppProvider';

export default function BarcodePrintTemplate() {
  const { storeSettings, currency } = useAppContext();
  const [printData, setPrintData] = useState(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const settingsRef = useRef(storeSettings);

  useEffect(() => {
    settingsRef.current = storeSettings;
  }, [storeSettings]);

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
            await window.electronAPI.printBarcode({
              deviceName,
              copies,
              widthMm: 40,
              heightMm: 30,
            });
          } else {
            window.print();
          }
        } catch (err) {
          console.error('Barcode print error:', err);
        } finally {
          setIsPrinting(false);
          setPrintData(null);
        }
      }, 150);
    };

    window.addEventListener('trigger-barcode-print', handleBarcodePrint);
    return () => window.removeEventListener('trigger-barcode-print', handleBarcodePrint);
  }, []);

  if (!printData || !isPrinting) return null;

  return (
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
      <div className="text-center flex flex-col items-center justify-center w-full h-full">
        <p
          style={{
            fontSize: '9px',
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
          width={1.2}
          height={30}
          fontSize={9}
          margin={0}
          background="transparent"
        />
        <p style={{ fontSize: '11px', fontWeight: '900', margin: '1px 0 0 0', color: 'black' }}>
          {Number(printData.sellingPrice || 0).toLocaleString()} {currency}
        </p>
      </div>
    </div>
  );
}
