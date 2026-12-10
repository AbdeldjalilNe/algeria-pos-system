import { Keyboard } from 'lucide-react';
import Modal from './Modal';
import { useAppContext } from '../../context/AppProvider';

export default function ShortcutsHelpModal({ isOpen, onClose }) {
  const { tr } = useAppContext();

  const posShortcuts = [
    { key: 'F1', desc: tr('الدفع نقداً (إتمام البيع)', 'Encaisser Espèces (Valider)', 'Pay Cash (Complete Sale)') },
    { key: 'F2 / *', desc: tr('تعديل كمية المنتج المحدد', 'Modifier la quantité (article sélectionné)', 'Edit selected item quantity') },
    { key: 'N * + Scan', desc: tr('ضرب الكمية قبل المسح (مثال: 6* ثم امسح)', 'Multiplicateur avant scan (ex: 6* puis scan)', 'Pre-scan multiplier (e.g. 6* then scan)') },
    { key: 'F3', desc: tr('البيع بالكريدي (آجل)', 'Vente à Crédit (Client)', 'Pay Credit (Customer)') },
    { key: 'F4', desc: tr('التركيز على خانة البحث / المسح', 'Focus sur la barre Scan / Recherche', 'Clear & Focus Search / Scan') },
    { key: 'F5', desc: tr('إدخال المبلغ المستلم (حساب الباقي)', 'Saisir Montant reçu (Monnaie à rendre)', 'Focus Cash Received input') },
    { key: 'F6', desc: tr('تشغيل / إيقاف طباعة التذكرة', 'Activer / Désactiver impression ticket', 'Toggle Print Receipt ON/OFF') },
    { key: 'F7', desc: tr('تعليق السلة مؤقتاً (مسودة)', 'Mettre le panier en attente (Brouillon)', 'Park active cart to Draft queue') },
    { key: 'F8', desc: tr('فتح قائمة السلات المعلقة', 'Ouvrir les paniers en attente', 'Open Parked Drafts queue') },
    { key: 'F9', desc: tr('إفراغ السلة الحالية', 'Vider le panier actif', 'Empty active cart') },
    { key: 'F11', desc: tr('التحقق من السعر دون إضافة للسلة (بشحال هذا؟)', 'Vérification Prix sans ajouter au panier', 'Price Check (without adding to cart)') },
    { key: 'F12', desc: tr('أقسام سريعة / بيع منتج حر بدون باركود', 'Touches Rayons / Article libre (sans code)', 'Department Keys / Open Item') },
    { key: '↑ / ↓', desc: tr('التنقل بين منتجات السلة أو البحث', 'Naviguer dans le panier / résultats', 'Select cart item or search result') },
    { key: '+ / -', desc: tr('زيادة / إنقاص كمية المنتج المحدد', 'Quantité +1 / -1 (pavé numérique)', 'Increment / decrement selected qty') },
    { key: 'Suppr', desc: tr('حذف المنتج المحدد من السلة', 'Supprimer l’article sélectionné du panier', 'Delete selected item from cart') },
    { key: 'Echap', desc: tr('إغلاق النافذة / العودة للمسح', 'Fermer fenêtre / Retour au scan', 'Close modal / Return to scan') },
  ];

  const navShortcuts = [
    { key: 'Alt + 1', desc: tr('نقطة البيع (الكاسة)', 'Caisse (POS)', 'POS Register') },
    { key: 'Alt + 2', desc: tr('المخزون (تعديل سريع بالمسح)', 'Stock / Inventaire (Édition rapide)', 'Inventory (Inline quick-edit)') },
    { key: 'Alt + 3', desc: tr('الزبائن والديون', 'Clients & Crédits', 'Customers') },
    { key: 'Alt + 4', desc: tr('الموردون وفواتير الشراء', 'Fournisseurs & Audit Factures', 'Suppliers & Facture Audit') },
    { key: 'Alt + 5', desc: tr('سجل المبيعات', 'Historique des Ventes', 'Sales History') },
    { key: 'Alt + 6', desc: tr('طباعة الباركود', 'Codes-Barres (Étiquettes)', 'Barcodes Printing') },
    { key: 'F10', desc: tr('عرض / إخفاء دليل الاختصارات', 'Afficher / Masquer cette aide', 'Toggle Shortcuts Guide') },
  ];

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="xl"
      title={
        <span className="flex items-center gap-2">
          <Keyboard className="w-5 h-5 text-brand-500" />
          {tr('اختصارات لوحة المفاتيح (عمل بدون فأرة)', 'Raccourcis Clavier (Mode Rapide Sans Souris)', 'Keyboard Shortcuts (Zero-Mouse Mode)')}
        </span>
      }
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div>
          <h4 className="text-xs font-black uppercase tracking-widest text-brand-600 dark:text-brand-400 mb-3">
            {tr('شاشة الكاسة (POS)', 'Caisse Rapide (POS)', 'POS Checkout')}
          </h4>
          <div className="space-y-1.5">
            {posShortcuts.map((s) => (
              <div
                key={s.key}
                className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700/60"
              >
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">{s.desc}</span>
                <kbd className="px-2 py-0.5 text-[11px] font-black font-mono rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 shadow-xs shrink-0">
                  {s.key}
                </kbd>
              </div>
            ))}
          </div>
        </div>

        <div className="flex flex-col justify-between gap-4">
          <div>
            <h4 className="text-xs font-black uppercase tracking-widest text-blue-600 dark:text-blue-400 mb-3">
              {tr('التنقل السريع (يعمل بالعربية و AZERTY)', 'Navigation Globale (AZERTY & Arabe)', 'Global Navigation')}
            </h4>
            <div className="space-y-1.5">
              {navShortcuts.map((s) => (
                <div
                  key={s.key}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700/60"
                >
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">{s.desc}</span>
                  <kbd className="px-2 py-0.5 text-[11px] font-black font-mono rounded-lg bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-600 text-slate-800 dark:text-slate-100 shadow-xs shrink-0">
                    {s.key}
                  </kbd>
                </div>
              ))}
            </div>
          </div>

          <div className="p-3.5 rounded-2xl bg-brand-50 dark:bg-brand-500/10 border border-brand-200 dark:border-brand-500/20 text-xs text-brand-800 dark:text-brand-300 space-y-1">
            <p className="font-black">
              {tr('المخزون (تعديل سريع):', 'Inventaire (Édition Rapide) :', 'Inventory Quick-Edit:')}
            </p>
            <p>
              {tr(
                'امسح الباركود → عدّل سعر الشراء / البيع / الكمية مباشرة → Tab للتنقل → Enter للحفظ والعودة فوراً للمسح.',
                'Scannez un code-barres → Modifiez Achat / Vente / Stock sur la ligne → Tab pour avancer → Entrée pour sauvegarder et scanner le suivant.',
                'Scan barcode → Edit Buying / Selling / Stock inline → Tab between fields → Enter to save & refocus scan bar.'
              )}
            </p>
          </div>
        </div>
      </div>
    </Modal>
  );
}

