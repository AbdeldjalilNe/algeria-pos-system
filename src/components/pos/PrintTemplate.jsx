import { useState, useEffect, useRef } from 'react';
import { useAppContext } from '../../context/AppProvider';
import { formatDzd, NISAB_GOLD_GRAMS } from '../../utils/zakat';

export default function PrintTemplate() {
  const { storeSettings, lang, tr, currency, locale } = useAppContext();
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
    const handlePrintEvent = (e) => {
      const data = e.detail?.data || null;
      const overridePrinter = e.detail?.deviceName;
      const notifyOnSuccess = !!e.detail?.notifyOnSuccess;
      if (!data) return;

      setPrintData(data);
      setIsPrinting(true);

      setTimeout(async () => {
        try {
          const currentSettings = settingsRef.current || {};
          const deviceName = overridePrinter !== undefined ? overridePrinter : (currentSettings.receiptPrinter || '');
          const paperWidthMm = currentSettings.printerType === '58mm' ? 58 : 80;
          if (window.electronAPI?.printReceipt) {
            const res = await window.electronAPI.printReceipt({ deviceName, paperWidthMm });
            if (res && !res.success) {
              const fn = trRef.current;
              if (res.reason === 'NO_PRINTERS') {
                showToast(
                  'error',
                  fn(
                    'لا توجد طابعة متصلة — يرجى تثبيت طابعة الفواتير في الإعدادات.',
                    'Aucune imprimante détectée — vérifiez Paramètres → Imprimantes.',
                    'No printer detected — check Settings → Printers.'
                  )
                );
              } else if (res.reason === 'PRINTER_NOT_FOUND') {
                showToast(
                  'error',
                  fn(
                    `طابعة الفواتير غير متصلة: ${res.deviceName}`,
                    `Imprimante tickets introuvable : ${res.deviceName}`,
                    `Receipt printer not found: ${res.deviceName}`
                  )
                );
              } else if (res.reason) {
                showToast('error', res.reason);
              }
            } else if (notifyOnSuccess && res?.success) {
              const fn = trRef.current;
              showToast(
                'success',
                fn(
                  `تم إرسال التذكرة إلى الطابعة: ${res.deviceName || 'الافتراضية'}`,
                  `Ticket envoyé à : ${res.deviceName || 'Imprimante par défaut'}`,
                  `Receipt sent to: ${res.deviceName || 'Default printer'}`
                )
              );
            }
          } else {
            window.print();
          }
        } catch (err) {
          console.error('Receipt print error:', err);
          showToast('error', err.message);
        } finally {
          setIsPrinting(false);
          setPrintData(null);
        }
      }, 140);
    };

    const handleCreditPrintEvent = (e) => {
      const data = e.detail?.data || null;
      if (!data) return;
      handlePrintEvent({ detail: { data: { ...data, _receiptKind: 'CREDIT_STATEMENT' }, notifyOnSuccess: true } });
    };

    const handleZakatPrintEvent = (e) => {
      const data = e.detail?.data || null;
      if (!data) return;
      handlePrintEvent({ detail: { data: { ...data, _receiptKind: 'ZAKAT_SUMMARY' }, notifyOnSuccess: true } });
    };

    const handleZReportPrintEvent = (e) => {
      const data = e.detail?.data || null;
      if (!data) return;
      handlePrintEvent({ detail: { data: { ...data, _receiptKind: 'Z_REPORT' }, notifyOnSuccess: true } });
    };

    window.addEventListener('trigger-print', handlePrintEvent);
    window.addEventListener('trigger-credit-receipt', handleCreditPrintEvent);
    window.addEventListener('trigger-zakat-receipt', handleZakatPrintEvent);
    window.addEventListener('trigger-z-report', handleZReportPrintEvent);
    return () => {
      window.removeEventListener('trigger-print', handlePrintEvent);
      window.removeEventListener('trigger-credit-receipt', handleCreditPrintEvent);
      window.removeEventListener('trigger-zakat-receipt', handleZakatPrintEvent);
      window.removeEventListener('trigger-z-report', handleZReportPrintEvent);
    };
  }, []);

  const is80mm = (storeSettings?.printerType || '80mm') === '80mm';
  const widthCss = is80mm ? '80mm' : '58mm';

  const {
    _receiptKind = 'SALE',
    items = [],
    totalAmount = 0,
    paidAmount = null,
    discountAmount = 0,
    id = '000',
    createdAt = new Date(),
    customer = null,
    paymentType = 'CASH',
    receivedAmount = null,
    changeAmount = null,
    creditStatement = null,
    zakatSummary = null,
    zReport = null,
  } = printData || {};
  const isSplitCredit =
    paymentType === 'CREDIT' &&
    paidAmount !== null &&
    Number(paidAmount) > 0 &&
    Number(paidAmount) < Number(totalAmount || 0);
  const creditRemaining = isSplitCredit
    ? Math.max(0, Math.round((Number(totalAmount || 0) - Number(paidAmount || 0)) * 100) / 100)
    : 0;

  return (
    <>
      {toast && (
        <div
          className={`no-print fixed bottom-5 end-5 z-[9999] px-4 py-3 rounded-2xl shadow-2xl border text-xs font-bold max-w-sm ${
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
          dir={lang === 'ar' ? 'rtl' : 'ltr'}
          className={`print-only print-active bg-white text-black font-mono text-[12px]`}
          style={{ width: widthCss, padding: '3mm', boxSizing: 'border-box' }}
        >
          <style>{`@media print { @page { size: ${widthCss} auto; margin: 0; } }`}</style>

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

          {/* End-of-Day Z-Report ("Clôture de Caisse") Thermal Summary */}
          {_receiptKind === 'Z_REPORT' && zReport ? (
            <div className="space-y-1.5 mb-3 text-[11px]">
              <div className="text-center font-bold border-b border-dashed border-black pb-2">
                <div className="text-xs">
                  {tr('إغلاق الصندوق اليومي (Z-REPORT)', 'CLÔTURE DE CAISSE (Z-REPORT)', 'END-OF-DAY Z-REPORT')}
                </div>
                <div className="text-[10px] font-normal mt-0.5">
                  {zReport.dateKey}
                  {zReport.printedBy ? ` · ${zReport.printedBy}` : ''}
                </div>
              </div>

              <div className="space-y-1 border-b border-dashed border-black pb-2">
                <div className="flex justify-between gap-2">
                  <span>{tr('عدد التذاكر:', 'Nb tickets :', 'Tickets:')}</span>
                  <span className="font-bold">
                    {zReport.ticketsCount} ({zReport.cashTicketsCount} {tr('نقد', 'Esp.', 'Cash')} / {zReport.creditTicketsCount}{' '}
                    {tr('كريدي', 'Créd.', 'Cred.')})
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>{tr('عدد السلع المباعة:', 'Articles vendus :', 'Items sold:')}</span>
                  <span className="font-bold">{Number(zReport.itemsSoldCount || 0).toLocaleString()}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>{tr('إجمالي المبيعات (الخام):', 'Chiffre brut :', 'Gross Sales:')}</span>
                  <span className="font-bold">
                    {Number(zReport.totalSalesGross || 0).toLocaleString()} {currency}
                  </span>
                </div>
              </div>

              <div className="space-y-1 border-b border-dashed border-black pb-2">
                <div className="flex justify-between gap-2">
                  <span>{tr('المبيعات نقداً:', 'Espèces encaissées :', 'Cash from Sales:')}</span>
                  <span className="font-bold">
                    {Number(zReport.cashFromSales || 0).toLocaleString()} {currency}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>
                    {tr('تسديدات الكريدي:', 'Versements clients :', 'Credit Collected:')}
                    {Number(zReport.creditPaymentsCount || 0) > 0 ? ` (${zReport.creditPaymentsCount})` : ''}
                  </span>
                  <span className="font-bold">
                    +{Number(zReport.creditPaymentsCollected || 0).toLocaleString()} {currency}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>{tr('مبيعات بالكريدي (اليوم):', 'Ventes Crédit (jour) :', 'Credit Sales (today):')}</span>
                  <span className="font-bold">
                    {Number(zReport.creditSalesUnpaid || 0).toLocaleString()} {currency}
                  </span>
                </div>
                {Number(zReport.totalCashOut || 0) > 0 && (
                  <>
                    {Number(zReport.supplierCashOut || 0) > 0 && (
                      <div className="flex justify-between gap-2 text-[10px]">
                        <span>{tr('مدفوع للموردين:', 'Payé fournisseurs :', 'Paid Suppliers:')}</span>
                        <span>-{Number(zReport.supplierCashOut).toLocaleString()} {currency}</span>
                      </div>
                    )}
                    {Number(zReport.expensesCashOut || 0) > 0 && (
                      <div className="flex justify-between gap-2 text-[10px]">
                        <span>{tr('مصاريف اليوم:', 'Dépenses jour :', 'Expenses:')}</span>
                        <span>-{Number(zReport.expensesCashOut).toLocaleString()} {currency}</span>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="space-y-1.5 border-b border-black pb-2">
                <div className="flex justify-between items-baseline gap-2 font-bold text-sm">
                  <span>{tr('الصافي المتوقع في الصندوق:', 'NET ATTENDU EN CAISSE :', 'EXPECTED IN DRAWER:')}</span>
                  <span>
                    {Number(zReport.expectedNetDrawer || 0).toLocaleString()} {currency}
                  </span>
                </div>
                {Number(zReport.totalCashOut || 0) > 0 && (
                  <div className="flex justify-between gap-2 text-[10px]">
                    <span>{tr('(مجموع الداخل قبل المصاريف):', '(Total encaissé avant sorties) :', '(Gross Cash In):')}</span>
                    <span>
                      {Number(zReport.totalCashIn || 0).toLocaleString()} {currency}
                    </span>
                  </div>
                )}
              </div>

              {zReport.showProfit && (
                <div className="flex justify-between items-baseline gap-2 font-bold text-xs pt-1">
                  <span>{tr('صافي الربح المحقق اليوم:', 'BÉNÉFICE DU JOUR :', 'TODAY PROFIT:')}</span>
                  <span>
                    {Number(zReport.dailyProfit || 0).toLocaleString()} {currency}
                  </span>
                </div>
              )}
            </div>
          ) : _receiptKind === 'ZAKAT_SUMMARY' && zakatSummary ? (
            <div className="space-y-1.5 mb-3 text-[11px]">
              <div className="text-center font-bold border-b border-dashed border-black pb-2">
                <div>{tr('ملخص زكاة عروض التجارة', 'BILAN ZAKAT AL-MAL', 'BUSINESS ZAKAT SUMMARY')}</div>
                <div className="text-[10px] font-normal mt-0.5">
                  {tr('منهج وزارة الشؤون الدينية (85غ ذهب / 2.5%)', 'Réf. MARW Algérie (85g Or / 2,5%)', 'MARW Algeria (85g Gold / 2.5%)')}
                </div>
                {(zakatSummary.hijriYear || zakatSummary.gregorianYear) && (
                  <div className="text-[10px] mt-0.5">
                    {[zakatSummary.hijriYear, zakatSummary.gregorianYear].filter(Boolean).join(' — ')}
                  </div>
                )}
              </div>

              <div className="space-y-1 border-b border-dashed border-black pb-2 text-[10px]">
                <div className="flex justify-between gap-2">
                  <span>{tr('مرجع النصاب:', 'Réf. Nisab :', 'Nisab Ref:')}</span>
                  <span className="font-bold text-end">
                    {zakatSummary.useCustomNisab
                      ? `${formatDzd(zakatSummary.nisabThreshold)} ${currency}`
                      : `${NISAB_GOLD_GRAMS}g x ${formatDzd(zakatSummary.goldPricePerGram)}`}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>{tr('قيمة النصاب:', 'Seuil Nisab :', 'Nisab Limit:')}</span>
                  <span className="font-bold">
                    {formatDzd(zakatSummary.nisabThreshold)} {currency}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>{tr('تقييم المخزون:', 'Valorisation :', 'Valuation:')}</span>
                  <span className="font-bold">
                    {zakatSummary.valuationMode === 'buying'
                      ? tr('سعر الشراء', 'Prix Achat', 'Buying Price')
                      : tr('سعر السوق/البيع', 'Prix Marché/Vente', 'Market/Selling')}
                  </span>
                </div>
              </div>

              <div className="space-y-1 border-b border-dashed border-black pb-2">
                <div className="flex justify-between gap-2">
                  <span>{tr('قيمة البضاعة:', 'Stock Marchand.:', 'Stock Value:')}</span>
                  <span className="font-bold">
                    {formatDzd(zakatSummary.stockValue)} {currency}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>{tr('النقود / CCP:', 'Cash / CCP:', 'Cash / Bank:')}</span>
                  <span className="font-bold">
                    {formatDzd(zakatSummary.cashAndBank)} {currency}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span>{tr('الديون المرجوة:', 'Créances recouv.:', 'Collect. Credits:')}</span>
                  <span className="font-bold">
                    {formatDzd(zakatSummary.collectableCredits)} {currency}
                  </span>
                </div>
                {Number(zakatSummary.doubtfulCredits || 0) > 0 && (
                  <div className="flex justify-between gap-2 text-[10px]">
                    <span>{tr('مشكوك فيها (مستثناة):', 'Douteuses (excl.):', 'Doubtful (excl.):')}</span>
                    <span>-{formatDzd(zakatSummary.doubtfulCredits)} {currency}</span>
                  </div>
                )}
                <div className="flex justify-between gap-2">
                  <span>{tr('الديون المخصومة:', 'Dettes déduites:', 'Deducted Debts:')}</span>
                  <span className="font-bold">
                    {zakatSummary.deductDebtsEnabled
                      ? `-${formatDzd(zakatSummary.totalDeductions)} ${currency}`
                      : tr('غير مخصومة', 'Désactivé', 'Disabled')}
                  </span>
                </div>
              </div>

              <div className="space-y-1 border-b border-black pb-2">
                <div className="flex justify-between gap-2 font-bold">
                  <span>{tr('الوعاء الزكوي:', 'Assiette Nette :', 'Net Wealth:')}</span>
                  <span>
                    {formatDzd(zakatSummary.netZakatableWealth)} {currency}
                  </span>
                </div>
                <div className="flex justify-between gap-2 text-[10px]">
                  <span>{tr('حالة النصاب:', 'Statut Nisab :', 'Nisab Status:')}</span>
                  <span className="font-bold">
                    {zakatSummary.isAboveNisab
                      ? tr('بلغ النصاب', 'ATTEINT', 'ABOVE NISAB')
                      : tr('دون النصاب', 'SOUS LE NISAB', 'BELOW NISAB')}
                  </span>
                </div>
              </div>

              <div className="flex justify-between items-baseline gap-2 font-bold text-sm pt-1">
                <span>{tr('الزكاة الواجبة (2.5%):', 'ZAKAT DUE (2,5%):', 'ZAKAT DUE (2.5%):')}</span>
                <span>
                  {formatDzd(zakatSummary.zakatDue)} {currency}
                </span>
              </div>

              <p className="text-[9px] text-center pt-2 leading-tight">
                {tr(
                  'منهج وزارة الشؤون الدينية والأوقاف (85غ ذهب / 2.5%) — استشر إماماً للحالات الخاصة.',
                  'Conforme MARW Algérie (85g or / 2,5%) — vérifiez tout cas particulier auprès d’un imam.',
                  'MARW Algeria standard (85g gold / 2.5%) — verify special cases with an imam.'
                )}
              </p>
            </div>
          ) : _receiptKind === 'CREDIT_STATEMENT' && creditStatement ? (
            <div className="space-y-2 mb-4 text-xs">
              <div className="text-center font-bold border-b border-dashed border-black pb-2">
                {creditStatement.title || tr('وصل تسديد / رصيد الكريدي', 'REÇU VERSEMENT / CRÉDIT', 'CREDIT / PAYMENT RECEIPT')}
              </div>
              <div className="space-y-1 border-b border-dashed border-black pb-2">
                <p>
                  <strong>{tr('الزبون:', 'Client :', 'Customer:')}</strong> {creditStatement.customerName}
                </p>
                {creditStatement.customerNumber && (
                  <p>
                    <strong>{tr('الرقم:', 'N° :', 'ID:')}</strong> #{creditStatement.customerNumber}
                  </p>
                )}
                {creditStatement.customerPhone && (
                  <p>
                    <strong>{tr('الهاتف:', 'Tél :', 'Phone:')}</strong> {creditStatement.customerPhone}
                  </p>
                )}
              </div>
              {Number(creditStatement.lastPaymentAmount || 0) > 0 && (
                <div className="flex justify-between font-bold">
                  <span>{tr('المبلغ المسدّد:', 'Versement reçu :', 'Payment received:')}</span>
                  <span>
                    {Number(creditStatement.lastPaymentAmount).toLocaleString()} {currency}
                  </span>
                </div>
              )}
              {creditStatement.note && <p className="text-[10px] italic">{creditStatement.note}</p>}
              <div className="flex justify-between font-bold text-sm border-t border-black pt-2">
                <span>{tr('الرصيد المتبقي:', 'RESTE À PAYER :', 'REMAINING DEBT:')}</span>
                <span>
                  {Number(creditStatement.remainingDebt || 0).toLocaleString()} {currency}
                </span>
              </div>
            </div>
          ) : (
            <>
              {/* Customer Info */}
              {customer && (
                <div className="mb-3 text-xs border-b border-dashed border-black pb-2">
                  <p>
                    {tr('الزبون:', 'Client :', 'Customer:')} {customer.name}
                  </p>
                  <p>
                    {tr('الدفع:', 'Mode :', 'Mode:')}{' '}
                    {isSplitCredit
                      ? tr('نقداً + كريدي', 'Espèces + Crédit', 'Cash + Credit')
                      : paymentType === 'CASH'
                      ? tr('نقداً', 'Espèces', 'Cash')
                      : tr('كريدي', 'Crédit', 'Credit')}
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
                        <span className={`block font-bold truncate ${is80mm ? 'max-w-[40mm]' : 'max-w-[26mm]'}`}>
                          {item.product?.name || item.productName || tr('منتج', 'Article', 'Product')}
                        </span>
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
                {Number(discountAmount) > 0 && (
                  <div className="flex justify-between text-[11px]">
                    <span>{tr('تخفيض', 'Remise', 'Discount')}</span>
                    <span>
                      -{Number(discountAmount).toLocaleString()} {currency}
                    </span>
                  </div>
                )}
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
                      {(() => {
                        const itemsSub = items.reduce(
                          (s, it) => s + Number(it.subtotal ?? Number(it.unitPrice || 0) * Number(it.quantity || 0)),
                          0
                        );
                        const diff = Math.round((Number(totalAmount || 0) - itemsSub) * 100) / 100;
                        const tvaVal = diff > 0 ? diff : Math.round(((itemsSub * Number(storeSettings.tva)) / 100) * 100) / 100;
                        return tvaVal.toLocaleString();
                      })()}{' '}
                      {currency}
                    </span>
                  </div>
                )}
                {isSplitCredit && (
                  <>
                    <div className="flex justify-between text-[11px]">
                      <span>{tr('المدفوع نقداً', 'Payé espèces', 'Paid Cash')}</span>
                      <span>
                        {Number(paidAmount).toLocaleString()} {currency}
                      </span>
                    </div>
                    <div className="flex justify-between text-[11px] font-bold">
                      <span>{tr('المتبقي كريدي', 'Reste crédit', 'Added to Credit')}</span>
                      <span>
                        {creditRemaining.toLocaleString()} {currency}
                      </span>
                    </div>
                  </>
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
            </>
          )}

          {/* Footer */}
          <div className="text-center pt-3 border-t border-dashed border-black">
            <p className="text-[10px] italic">
              {storeSettings?.footerNote || tr('شكراً لزيارتكم', 'Merci de votre visite', 'Thank you for your visit')}
            </p>
            <div className="mt-3 opacity-60 text-[8px]">Dz POS Pro</div>
          </div>

          {/* Thermal paper tear-off space */}
          <div className="h-6" />
        </div>
      )}
    </>
  );
}
