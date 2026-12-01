import React from 'react';
import { Trash2, CheckCircle, Info } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';
import Modal from './Modal';

export default function ConfirmDialog({ 
  isOpen, 
  onClose, 
  onConfirm, 
  title, 
  message, 
  type = 'DANGER', // DANGER, SUCCESS, INFO
  confirmText,
  cancelText,
  showCheckbox = false,
  checkboxLabel = "",
  options = [] // Array of { id, label, defaultChecked }
}) {
  const { t, tr } = useAppContext();
  const [isChecked, setIsChecked] = React.useState(false);
  const [optionsState, setOptionsState] = React.useState({});

  // Initialize checkbox & options state when dialog opens
  React.useEffect(() => {
    if (isOpen) {
      setIsChecked(false);
      if (options.length > 0) {
        const initial = {};
        options.forEach(opt => {
          initial[opt.id] = opt.defaultChecked ?? true;
        });
        setOptionsState(initial);
      }
    }
  }, [isOpen, options]);

  // Support for 'Enter' key to auto-confirm if no options are present
  React.useEffect(() => {
    if (!isOpen) return;

    const handleKeyDown = (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        if (onConfirm) {
            if (options.length > 0) {
              onConfirm(optionsState);
            } else {
              onConfirm(isChecked);
            }
        }
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, isChecked, options, optionsState, onConfirm, onClose]);

  const resolvedConfirmText = confirmText || t('confirm');
  const resolvedCancelText = cancelText || t('cancel');

  const handleOptionChange = (id, val) => {
    setOptionsState(prev => ({ ...prev, [id]: val }));
  };

  const config = {
    DANGER: {
      icon: <Trash2 className="w-10 h-10 text-red-500" />,
      bg: 'bg-red-50 dark:bg-red-500/10',
      btn: 'bg-red-500 hover:bg-red-600',
      titleColor: 'text-red-600 dark:text-red-400'
    },
    SUCCESS: {
      icon: <CheckCircle className="w-10 h-10 text-green-500" />,
      bg: 'bg-green-50 dark:bg-green-500/10',
      btn: 'bg-green-500 hover:bg-green-600',
      titleColor: 'text-green-600 dark:text-green-400'
    },
    INFO: {
      icon: <Info className="w-10 h-10 text-brand-500" />,
      bg: 'bg-brand-50 dark:bg-brand-500/10',
      btn: 'bg-brand-500 hover:bg-brand-600',
      titleColor: 'text-brand-600 dark:text-brand-400'
    }
  };

  const current = config[type] || config.INFO;

  const footer = (
    <div className="flex gap-3 w-full">
      <button
        onClick={onClose}
        className="flex-1 px-4 py-3 rounded-xl font-bold bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-600 transition-colors"
      >
        {resolvedCancelText}
      </button>
      
      {onConfirm && (
        <button
          onClick={() => {
            if (options.length > 0) {
              onConfirm(optionsState);
            } else {
              onConfirm(isChecked);
            }
            onClose();
          }}
          className={`flex-1 px-4 py-3 rounded-xl font-bold text-white shadow-lg transition-transform active:scale-95 ${current.btn}`}
        >
          {resolvedConfirmText}
        </button>
      )}
      
      {!onConfirm && (
          <button
            onClick={onClose}
            className={`flex-1 px-4 py-3 rounded-xl font-bold text-white shadow-lg transition-transform active:scale-95 ${current.btn}`}
          >
            {tr('فهمت', 'Compris', 'OK')}
          </button>
      )}
    </div>
  );

  return (
    <Modal 
      isOpen={isOpen} 
      onClose={onClose} 
      footer={footer}
      size="sm"
      showClose={false}
    >
      <div className="text-center">
        <div className={`w-20 h-20 ${current.bg} rounded-full flex items-center justify-center mx-auto mb-6`}>
          {current.icon}
        </div>
        
        <h2 className={`text-2xl font-bold mb-3 ${current.titleColor}`}>
          {title}
        </h2>
        
        <p className="text-slate-600 dark:text-slate-400 mb-6 text-lg leading-relaxed">
          {message}
        </p>

        {showCheckbox && !options.length && (
          <div className="mb-2 flex items-start gap-3 text-start p-4 bg-slate-50/50 dark:bg-slate-900/50 rounded-2xl border border-slate-100 dark:border-slate-700">
            <input 
              type="checkbox" 
              id="confirm-checkbox"
              checked={isChecked}
              onChange={(e) => setIsChecked(e.target.checked)}
              className="mt-1 w-5 h-5 text-brand-500 rounded-lg border-slate-300 focus:ring-brand-500"
            />
            <label htmlFor="confirm-checkbox" className="text-sm text-slate-700 dark:text-slate-300 cursor-pointer select-none">
              {checkboxLabel}
            </label>
          </div>
        )}

        {options.length > 0 && (
          <div className="mb-2 space-y-3">
            {options.map((opt) => (
              <div key={opt.id} className="flex items-start gap-3 p-4 bg-slate-50/50 dark:bg-slate-900/50 rounded-2xl border border-slate-100 dark:border-slate-700 text-start">
                <input 
                  type="checkbox" 
                  id={`opt-${opt.id}`}
                  checked={!!optionsState[opt.id]}
                  onChange={(e) => handleOptionChange(opt.id, e.target.checked)}
                  className="mt-1 w-5 h-5 text-brand-500 rounded-lg border-slate-300 focus:ring-brand-500 font-bold"
                />
                <label htmlFor={`opt-${opt.id}`} className="text-sm text-slate-700 dark:text-slate-300 cursor-pointer select-none leading-snug font-medium">
                  {opt.label}
                </label>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

