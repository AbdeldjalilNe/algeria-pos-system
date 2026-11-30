import { useState, useEffect, useRef } from 'react';
import { useAppContext } from '../../context/AppProvider';

export default function PrintTemplate() {
  const { storeSettings, lang, tr, currency, locale } = useAppContext();
  const [printData, setPrintData] = useState(null);
  const [isPrinting, setIsPrinting] = useState(false);
  const settingsRef = useRef(storeSettings);

  useEffect(() => {
    settingsRef.current = storeSettings;
  }, [storeSettings]);

  useEffect(() => {
    const handlePrintEvent = (e) => {
      const data = e.detail?.data || null;
      const overridePrinter = e.detail?.deviceName;
      if (!data) return;

      setPrintData(data);
      setIsPrinting(true);

      setTimeout(async () => {
        try {
          const currentSettings = settingsRef.current || {};
          const deviceName = overridePrinter !== undefined ? overridePrinter : (currentSettings.receiptPrinter || '');
          const paperWidthMm = currentSettings.printerType === '58mm' ? 58 : 80;
          if (window.electronAPI?.printReceipt) {
            await window.electronAPI.printReceipt({ deviceName, paperWidthMm });
          } else {
            window.print();
          }
        } catch (err) {
          console.error('Receipt print error:', err);
        } finally {
          setIsPrinting(false);
          setPrintData(null);
        }
      }, 120);
    };

    window.addEventListener('trigger-print', handlePrintEvent);
    return () => window.removeEventListener('trigger-print', handlePrintEvent);
  }, []);

  if (!printData || !isPrinting) return null;

  const {
    items = [],
    totalAmount = 0,
    id = '000',
    createdAt = new Date(),
    customer = null,
    paymentType = 'CASH',
    receivedAmount = null,
    changeAmount = null,
  } = printData;

  const is80mm = (storeSettings?.printerType || '80mm') === '80mm';

  return (
    <div
      dir={lang === 'ar' ? 'rtl' : 'ltr'}
      className={`print-only print-active mx-auto ${is80mm ? 'w-[80mm]' : 'w-[58mm]'} p-3 bg-white text-black font-mono text-[12px]`}
    >
      {/* Header */}
      <div className="text-center border-b border-dashed border-black pb-3 mb-3">
        {storeSettings?.storeLogo && (
          <img src={storeSettings.storeLogo} alt="Logo" className="w-16 h-16 object-contain mx-auto mb-2" />
        )}
        <h1 className="text-base font-bold uppercase">{storeSettings?.storeName || 'Dz POS Pro'}</h1>
        {storeSettings?.storePhone && (
          <p className="text-xs">
            {tr('الهاتف:', 'Tél :', 'Tel:')} {storeSettings.storePhone}
          </p>
        )}
        {storeSettings?.storeAddress && <p className="text-[11px]">{storeSettings.storeAddress}</p>}
        <div className="mt-2 text-[10px]">
          <p>
            {tr('تذكرة رقم', 'Ticket N°', 'Receipt #')} {id}
          </p>
          <p>{new Date(createdAt).toLocaleString(locale)}</p>
        </div>
      </div>

      {/* Customer Info */}
      {customer && (
        <div className="mb-3 text-xs border-b border-dashed border-black pb-2">
          <p>
            {tr('الزبون:', 'Client :', 'Customer:')} {customer.name}
          </p>
          <p>
            {tr('الدفع:', 'Mode :', 'Mode:')}{' '}
            {paymentType === 'CASH' ? tr('نقداً', 'Espèces', 'Cash') : tr('كريدي', 'Crédit', 'Credit')}
          </p>
        </div>
      )}

      {/* Items Table */}
      <table className="w-full text-start mb-3">
        <thead>
          <tr className="border-b border-black text-[10px]">
            <th className="py-1 text-start">{tr('المنتج', 'Désignation', 'Item')}</th>
            <th className="py-1 text-center">{tr('الكمية', 'Qté', 'Qty')}</th>
            <th className="py-1 text-end">{tr('المجموع', 'Total', 'Total')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, idx) => (
            <tr key={idx} className="border-b border-dashed border-black/20">
              <td className="py-1.5 pe-2">
                <span className="block font-bold truncate max-w-[40mm]">{item.product?.name || tr('منتج', 'Article', 'Product')}</span>
                <span className="text-[10px]">
                  {Number(item.unitPrice || 0).toLocaleString()} {currency}
                </span>
              </td>
              <td className="py-1.5 text-center align-top">{item.quantity}</td>
              <td className="py-1.5 text-end align-top font-bold">{Number(item.subtotal || 0).toLocaleString()}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Totals */}
      <div className="space-y-1 mb-4">
        <div className="flex justify-between font-bold text-sm">
          <span>{tr('الإجمالي', 'TOTAL', 'TOTAL')}</span>
          <span>
            {Number(totalAmount || 0).toLocaleString()} {currency}
          </span>
        </div>
        {storeSettings?.enableTva && storeSettings.tva > 0 && (
          <div className="flex justify-between text-[10px]">
            <span>TVA ({storeSettings.tva}%)</span>
            <span>
              {((totalAmount * storeSettings.tva) / 100).toLocaleString()} {currency}
            </span>
          </div>
        )}
        {receivedAmount !== null && receivedAmount > 0 && (
          <>
            <div className="flex justify-between text-[11px]">
              <span>{tr('المستلم', 'Reçu', 'Received')}</span>
              <span>
                {Number(receivedAmount).toLocaleString()} {currency}
              </span>
            </div>
            <div className="flex justify-between text-[11px] font-bold">
              <span>{tr('الباقي', 'Rendu', 'Change')}</span>
              <span>
                {Number(changeAmount || 0).toLocaleString()} {currency}
              </span>
            </div>
          </>
        )}
      </div>

      {/* Footer */}
      <div className="text-center pt-3 border-t border-dashed border-black">
        <p className="text-[10px] italic">
          {storeSettings?.footerNote || tr('شكراً لزيارتكم', 'Merci de votre visite', 'Thank you for your visit')}
        </p>
        <div className="mt-3 opacity-60 text-[8px]">Dz POS Pro</div>
      </div>

      {/* Thermal paper tear-off space */}
      <div className="h-8" />
    </div>
  );
}
