import { useState, useEffect } from 'react';
import { useAppContext } from '../../context/AppProvider';

export default function PrintTemplate() {
    const { storeSettings } = useAppContext();
    const [printData, setPrintData] = useState(null);

    useEffect(() => {
        const handlePrintEvent = (e) => {
            setPrintData(e.detail?.data || null);
            setTimeout(async () => {
                if (window.electronAPI) {
                    await window.electronAPI.printReceipt();
                } else {
                    window.print();
                }
            }, 100);
        };

        window.addEventListener('trigger-print', handlePrintEvent);
        return () => window.removeEventListener('trigger-print', handlePrintEvent);
    }, []);

    if (!printData) return <div className="print-only" />;

    const {
        items = [],
        totalAmount = 0,
        id = '000',
        createdAt = new Date(),
        customer = null,
        paymentType = 'CASH'
    } = printData;

    const is80mm = storeSettings?.printerType === '80mm';

    return (
        <div className={`print-only mx-auto ${is80mm ? 'w-[80mm]' : 'w-[58mm]'} p-4 bg-white text-black font-mono text-[12px]`}>
            {/* Header */}
            <div className="text-center border-b border-dashed border-black pb-4 mb-4">
                {storeSettings?.storeLogo && (
                    <img src={storeSettings.storeLogo} alt="Logo" className="w-20 h-20 object-contain mx-auto mb-2" />
                )}
                <h1 className="text-lg font-bold uppercase">{storeSettings?.storeName || 'Dz POS Pro'}</h1>
                {storeSettings?.storePhone && <p className="text-sm">Tél: {storeSettings.storePhone}</p>}
                {storeSettings?.storeAddress && <p className="text-xs">{storeSettings.storeAddress}</p>}
                <div className="mt-2 text-[10px]">
                    <p>Facture #{id}</p>
                    <p>{new Date(createdAt).toLocaleString()}</p>
                </div>
            </div>

            {/* Customer Info */}
            {customer && (
                <div className="mb-4 text-xs border-b border-dashed border-black pb-2">
                    <p>Client: {customer.name}</p>
                    <p>Mode: {paymentType === 'CASH' ? 'Espèces' : 'Crédit'}</p>
                </div>
            )}

            {/* Items Table */}
            <table className="w-full text-left mb-4">
                <thead>
                    <tr className="border-b border-black text-[10px]">
                        <th className="py-1">Désignation</th>
                        <th className="py-1 text-center">Qté</th>
                        <th className="py-1 text-right">Total</th>
                    </tr>
                </thead>
                <tbody>
                    {items.map((item, idx) => (
                        <tr key={idx} className="border-b border-dashed border-black/20">
                            <td className="py-2 pr-2">
                                <span className="block font-bold truncate max-w-[40mm]">{item.product?.name || 'Produit'}</span>
                                <span className="text-[10px]">{item.unitPrice?.toLocaleString()} DZD</span>
                            </td>
                            <td className="py-2 text-center align-top">{item.quantity}</td>
                            <td className="py-2 text-right align-top font-bold">{item.subtotal?.toLocaleString()}</td>
                        </tr>
                    ))}
                </tbody>
            </table>

            {/* Totals */}
            <div className="space-y-1 mb-6">
                <div className="flex justify-between font-bold text-sm">
                    <span>TOTAL</span>
                    <span>{totalAmount?.toLocaleString()} DZD</span>
                </div>
                {storeSettings?.enableTva && storeSettings.tva > 0 && (
                    <div className="flex justify-between text-[10px]">
                        <span>TVA ({storeSettings.tva}%)</span>
                        <span>{(totalAmount * storeSettings.tva / 100).toLocaleString()} DZD</span>
                    </div>
                )}
            </div>

            {/* Footer */}
            <div className="text-center pt-4 border-t border-dashed border-black">
                <p className="text-[10px] italic">{storeSettings?.footerNote || 'Merci de votre visite'}</p>
                <div className="mt-4 opacity-50 text-[8px]">Propulsé par Dz POS Pro</div>
            </div>

            {/* Thermal paper tear-off space */}
            <div className="h-10" />
        </div>
    );
}
