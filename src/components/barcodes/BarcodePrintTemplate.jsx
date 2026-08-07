import { useState, useEffect } from 'react';
import ReactBarcode from 'react-barcode';

export default function BarcodePrintTemplate() {
    const [printData, setPrintData] = useState(null);

    useEffect(() => {
        const handleBarcodePrint = (e) => {
            setPrintData(e.detail?.data || null);
            setTimeout(async () => {
                if (window.electronAPI) {
                    await window.electronAPI.printReceipt(); // We reuse the same silent print IPC
                } else {
                    window.print();
                }
            }, 150);
        };

        window.addEventListener('trigger-barcode-print', handleBarcodePrint);
        return () => window.removeEventListener('trigger-barcode-print', handleBarcodePrint);
    }, []);

    if (!printData) return <div className="print-only" />;

    return (
        <div className="print-only flex items-center justify-center" style={{ width: '40mm', height: '30mm', padding: '2mm', boxSizing: 'border-box', background: 'white' }}>
            <div className="text-center flex flex-col items-center justify-center">
                <p style={{ fontSize: '10px', fontWeight: 'bold', margin: '0 0 2px 0', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '38mm', color: 'black' }}>
                    {printData.name}
                </p>
                <ReactBarcode 
                    value={printData.barcode} 
                    width={1.5} 
                    height={35} 
                    fontSize={10} 
                    margin={0} 
                    background="transparent"
                />
                <p style={{ fontSize: '12px', fontWeight: '900', margin: '2px 0 0 0', color: 'black' }}>
                    {printData.sellingPrice} د.ج
                </p>
            </div>
        </div>
    );
}
