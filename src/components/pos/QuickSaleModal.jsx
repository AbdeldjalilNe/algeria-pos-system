import { useState, useEffect, useRef } from 'react';
import { Zap, Plus } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import Modal from '../ui/Modal';

const DEPARTMENT_PRESETS = [
  { id: 'bread', color: 'bg-amber-500', ar: 'خبز / معجنات', fr: 'Pain / Boulangerie', en: 'Bread / Bakery' },
  { id: 'produce', color: 'bg-emerald-500', ar: 'خضر وفواكه', fr: 'Fruits & Légumes', en: 'Fruits & Veg' },
  { id: 'eggs', color: 'bg-orange-500', ar: 'بيض / ألبان', fr: 'Œufs / Laitier', en: 'Eggs / Dairy' },
  { id: 'bags', color: 'bg-sky-500', ar: 'أكياس / تعبئة', fr: 'Sacs / Emballage', en: 'Bags / Packaging' },
  { id: 'misc', color: 'bg-violet-500', ar: 'متنوعات (بدون باركود)', fr: 'Divers (Sans code)', en: 'Misc (Unbarcoded)' },
];

/**
 * Department Quick Keys + Open / Unlisted Item Modal (F12):
 * Inspired by dzbuild-pos DepartmentKeysPanel & OpenItemDialog.
 * Lets a cashier ring up unbarcoded items (bread, loose produce, eggs, misc) in 2 seconds.
 */
export default function QuickSaleModal({ isOpen, onClose, onAddOpenItem, initialName = '' }) {
  const { tr, currency } = useAppContext();
  const [name, setName] = useState('');
  const [price, setPrice] = useState('');
  const [qty, setQty] = useState('1');
  const priceInputRef = useRef(null);

  useEffect(() => {
    if (!isOpen) return;
    setName(initialName || tr('متنوعات', 'Divers', 'Misc Item'));
    setPrice('');
    setQty('1');
    setTimeout(() => priceInputRef.current?.focus(), 40);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initialName]);

  const selectPreset = (preset) => {
    setName(tr(preset.ar, preset.fr, preset.en));
    setTimeout(() => {
      priceInputRef.current?.focus();
      priceInputRef.current?.select();
    }, 20);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const p = parseFloat(price);
    const q = Math.max(1, Math.floor(Number(qty) || 1));
    if (!Number.isFinite(p) || p <= 0) return;
    const cleanName = name.trim() || tr('متنوعات', 'Divers', 'Misc Item');
    onAddOpenItem({
      name: cleanName,
      sellingPrice: Math.round((p + Number.EPSILON) * 100) / 100,
      qty: q,
    });
    onClose();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <Zap className="w-5 h-5 text-brand-500" />
          {tr('بيع سريع بدون باركود (أقسام / متنوعات)', 'Vente Rapide / Article Libre (F12)', 'Quick Sale / Open Item (F12)')}
        </span>
      }
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <p className="text-[11px] font-black uppercase tracking-wider text-slate-400 mb-2">
            {tr('أزرار الأقسام السريعة (ضغطة واحدة)', 'Touches Rayons Rapides', 'Quick Department Keys')}
          </p>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
            {DEPARTMENT_PRESETS.map((preset) => {
              const label = tr(preset.ar, preset.fr, preset.en);
              const active = name === label;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => selectPreset(preset)}
                  className={`p-2.5 rounded-xl border-2 text-start font-bold text-xs flex items-center gap-2 transition-all active:scale-95 ${
                    active
                      ? 'border-brand-500 bg-brand-50 dark:bg-brand-500/15 text-brand-700 dark:text-brand-300'
                      : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:border-brand-400'
                  }`}
                >
                  <span className={`w-3 h-3 rounded-full shrink-0 ${preset.color}`} />
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-500 mb-1 uppercase tracking-wider">
            {tr('التسمية على التذكرة', 'Désignation sur le ticket', 'Receipt Label')}
          </label>
          <input
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={tr('مثال: خبز، خضر، متنوعات...', 'Ex. : Pain, Légumes, Divers...', 'e.g. Bread, Produce, Misc...')}
            className="w-full bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 text-sm font-bold outline-none focus:border-brand-500"
          />
        </div>

        <div className="grid grid-cols-3 gap-3">
          <div className="col-span-2">
            <label className="block text-xs font-bold text-slate-500 mb-1 uppercase tracking-wider">
              {tr('السعر', 'Prix unitaire', 'Unit Price')} ({currency}) *
            </label>
            <input
              ref={priceInputRef}
              type="number"
              step="any"
              min="1"
              required
              autoFocus
              value={price}
              onChange={(e) => setPrice(e.target.value)}
              placeholder="100"
              className="w-full text-center text-3xl font-black font-mono bg-slate-50 dark:bg-slate-900 border-2 border-brand-500 rounded-2xl p-3 outline-none text-brand-600 dark:text-brand-400"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-slate-500 mb-1 uppercase tracking-wider">
              {tr('الكمية', 'Qté', 'Qty')}
            </label>
            <input
              type="number"
              min="1"
              max="9999"
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              className="w-full text-center text-3xl font-black font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 focus:border-brand-500 rounded-2xl p-3 outline-none"
            />
          </div>
        </div>

        <button
          type="submit"
          className="w-full py-3.5 rounded-2xl bg-brand-500 hover:bg-brand-600 text-white font-black text-base shadow-lg flex items-center justify-center gap-2 active:scale-95 transition-all"
        >
          <Plus className="w-5 h-5" />
          {tr('إضافة إلى السلة (Enter)', 'Ajouter au panier (Entrée)', 'Add to Cart (Enter)')}
        </button>
      </form>
    </Modal>
  );
}
