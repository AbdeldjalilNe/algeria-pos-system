import { Keyboard } from 'lucide-react';
import Modal from './Modal';
import { useAppContext } from '../../context/AppProvider';

export default function ShortcutsHelpModal({ isOpen, onClose }) {
  const { tr } = useAppContext();

  const functionShortcuts = [
    { key: 'F1', desc: tr('الدفع نقداً (إتمام البيع)', 'Encaisser Espèces (Valider)', 'Pay Cash (Complete Sale)'), accent: 'brand' },
    { key: 'F2 / *', desc: tr('تعديل كمية المنتج المحدد', 'Modifier la quantité (article sélectionné)', 'Edit selected item quantity') },
    { key: 'F3', desc: tr('البيع بالكريدي (أو دفع مختلط نقد + كريدي)', 'Vente à Crédit (ou paiement mixte Espèces + Crédit)', 'Pay Credit (or Split Cash + Credit)') },
    { key: 'F4', desc: tr('مسح والتركيز على خانة البحث / المسح', 'Vider & Focus sur la barre Scan / Recherche', 'Clear & Focus Search / Scan') },
    { key: 'F5', desc: tr('إدخال المبلغ المستلم (حساب الباقي)', 'Saisir Montant reçu (Monnaie à rendre)', 'Focus Cash Received input') },
    { key: 'F6', desc: tr('تشغيل / إيقاف طباعة التذكرة', 'Activer / Désactiver impression ticket', 'Toggle Print Receipt ON/OFF') },
    { key: 'F7', desc: tr('تعليق السلة مؤقتاً (مسودة)', 'Mettre le panier en attente (Brouillon)', 'Park active cart to Draft queue') },
    { key: 'F8', desc: tr('فتح السلات المعلقة (↑↓ · Enter · Suppr)', 'Ouvrir les paniers en attente (↑↓ · Entrée · Suppr)', 'Open Parked Drafts (↑↓ · Enter · Del)') },
    { key: 'F9', desc: tr('إفراغ السلة الحالية', 'Vider le panier actif', 'Empty active cart') },
    { key: 'F10', desc: tr('عرض / إخفاء دليل الاختصارات', 'Afficher / Masquer cette aide', 'Toggle Shortcuts Guide') },
    { key: 'F11', desc: tr('التحقق من السعر دون إضافة للسلة (بشحال هذا؟)', 'Vérification Prix sans toucher au panier', 'Price Check (without adding to cart)'), accent: 'blue' },
    { key: 'F12', desc: tr('أقسام سريعة / بيع منتج حر بدون باركود', 'Touches Rayons / Article libre (sans code)', 'Department Keys / Open Item'), accent: 'amber' },
  ];

  const cartShortcuts = [
    { key: 'N * + Scan', desc: tr('ضرب الكمية قبل المسح (مثال: 6* ثم امسح)', 'Multiplicateur avant scan (ex : 6* puis scan)', 'Pre-scan multiplier (e.g. 6* then scan)') },
    { key: '↑ / ↓', desc: tr('التنقل بين منتجات السلة أو نتائج البحث', 'Naviguer dans le panier ou les résultats', 'Select cart item or search result') },
    { key: '+ / -', desc: tr('زيادة / إنقاص كمية المنتج المحدد (+1 / -1)', 'Quantité +1 / -1 (pavé numérique)', 'Increment / decrement selected qty') },
    { key: 'Suppr', desc: tr('حذف المنتج المحدد من السلة', 'Supprimer l’article sélectionné du panier', 'Delete selected item from cart') },
    { key: '2× Clic', desc: tr('تعديل السعر أو التخفيض على سطر في السلة', 'Modifier prix / remise d’une ligne du panier', 'Edit unit price / line discount in cart') },
    { key: 'Entrée', desc: tr('إنهاء شاشة « الباقي للزبون » (أو امسح التالي مباشرة)', 'Fermer l’écran « Monnaie » (ou scanner le suivant)', 'Dismiss Change screen (or scan next item)') },
    { key: 'Echap', desc: tr('إغلاق النافذة / العودة لخانة المسح', 'Fermer fenêtre / Retour au scan', 'Close modal / Return to scan') },
  ];

  const navShortcuts = [
    { key: 'Alt + 1', desc: tr('نقطة البيع (الكاسة)', 'Caisse (POS)', 'POS Register') },
    { key: 'Alt + 2', desc: tr('المخزون (تعديل سريع بالمسح)', 'Stock / Inventaire (Édition rapide)', 'Inventory (Inline quick-edit)') },
    { key: 'Alt + 3', desc: tr('الزبائن والديون', 'Clients & Crédits', 'Customers & Credit') },
    { key: 'Alt + 4', desc: tr('الموردون وفواتير الشراء', 'Fournisseurs & Audit Factures', 'Suppliers & Facture Audit') },
    { key: 'Alt + 5', desc: tr('سجل المبيعات والإرجاع', 'Historique des Ventes & Retours', 'Sales History & Returns') },
    { key: 'Alt + 6', desc: tr('طباعة ملصقات الباركود', 'Étiquettes Code-barres', 'Barcodes Printing') },
    { key: 'Alt + 7', desc: tr('التقارير والإحصائيات', 'Rapports & Statistiques', 'Reports & Analytics') },
    { key: 'Alt + 8', desc: tr('حاسبة الزكاة', 'Calculateur Zakat', 'Zakat Calculator') },
  ];

  const badgeStyle = (accent) => {
    if (accent === 'brand') {
      return 'bg-brand-500 text-white border-brand-600';
    }
    if (accent === 'blue') {
      return 'bg-blue-600 text-white border-blue-700';
    }
    if (accent === 'amber') {
      return 'bg-amber-500 text-white border-amber-600';
    }
    return 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100';
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="2xl"
      title={
        <span className="flex items-center gap-2">
          <Keyboard className="w-5 h-5 text-brand-500" />
          {tr('اختصارات لوحة المفاتيح (عمل بدون فأرة)', 'Raccourcis Clavier (Mode Rapide Sans Souris)', 'Keyboard Shortcuts (Zero-Mouse Mode)')}
        </span>
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        {/* Left column: F1 - F12 in exact keyboard order */}
        <div>
          <h4 className="text-xs font-black uppercase tracking-widest text-brand-600 dark:text-brand-400 mb-3">
            {tr('مفاتيح الكاسة السريعة (F1 → F12)', 'Touches Fonctions Caisse (F1 → F12)', 'POS Function Keys (F1 → F12)')}
          </h4>
          <div className="space-y-1.5">
            {functionShortcuts.map((s) => (
              <div
                key={s.key}
                className={`flex items-center justify-between gap-2 px-3 py-2 rounded-xl border ${
                  s.accent === 'blue'
                    ? 'bg-blue-50/70 dark:bg-blue-500/10 border-blue-200 dark:border-blue-500/30'
                    : s.accent === 'amber'
                    ? 'bg-amber-50/70 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30'
                    : 'bg-slate-50 dark:bg-slate-900/60 border-slate-100 dark:border-slate-700/60'
                }`}
              >
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">{s.desc}</span>
                <kbd
                  className={`px-2 py-0.5 text-[11px] font-black font-mono rounded-lg border shadow-xs shrink-0 ${badgeStyle(s.accent)}`}
                >
                  {s.key}
                </kbd>
              </div>
            ))}
          </div>
        </div>

        {/* Right column: Cart controls + Global Navigation + Quick Workflow Tips */}
        <div className="flex flex-col gap-4">
          <div>
            <h4 className="text-xs font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400 mb-2.5">
              {tr('التحكم في السلة والكمية', 'Contrôle Panier & Quantité', 'Cart & Quantity Controls')}
            </h4>
            <div className="space-y-1.5">
              {cartShortcuts.map((s) => (
                <div
                  key={s.key}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700/60"
                >
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">{s.desc}</span>
                  <kbd className="px-2 py-0.5 text-[11px] font-black font-mono rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 shadow-xs shrink-0">
                    {s.key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          <div>
            <h4 className="text-xs font-black uppercase tracking-widest text-blue-600 dark:text-blue-400 mb-2.5">
              {tr('التنقل السريع (يعمل بالعربية و AZERTY)', 'Navigation Globale (AZERTY & Arabe)', 'Global Navigation')}
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {navShortcuts.map((s) => (
                <div
                  key={s.key}
                  className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700/60"
                >
                  <span className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 truncate">{s.desc}</span>
                  <kbd className="px-1.5 py-0.5 text-[10px] font-black font-mono rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 shrink-0">
                    {s.key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-brand-50 dark:bg-brand-500/10 border border-brand-200 dark:border-brand-500/20 text-[11px] text-brand-800 dark:text-brand-300 space-y-1">
            <p className="font-black">
              {tr('نصائح سريعة (المخزون والباركود):', 'Astuces rapides (Stock & Code-barres) :', 'Quick Tips (Inventory & Barcodes):')}
            </p>
            <p>
              {tr(
                '• المخزون: امسح الباركود → عدّل السعر/الكمية مباشرة → Tab للتنقل → Enter للحفظ.',
                '• Stock : Scannez → Modifiez Achat / Vente / Stock en direct → Tab → Entrée pour enregistrer.',
                '• Inventory: Scan → Edit Buying / Selling / Stock inline → Tab → Enter to save.'
              )}
            </p>
            <p>
              {tr(
                '• الملصقات: امسح الباركود → اختر العدد → Enter للطباعة الفورية (أو أنشئ منتجاً جديداً مباشرة).',
                '• Étiquettes : Scannez → Choisissez le nombre → Entrée pour imprimer (ou créez un article directement).',
                '• Labels: Scan → Choose copies → Enter to print (or create a new product directly).'
              )}
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
}

