import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import { useAppContext } from '../../context/AppProvider';

/**
 * Reusable Premium Modal Component
 * Features glassmorphism, animations, Escape-key dismiss, and consistent layout.
 */
export default function Modal({ 
  isOpen, 
  onClose, 
  title, 
  children, 
  footer, 
  size = 'md', // sm, md, lg, xl, 2xl
  showClose = true,
  className = ""
}) {
  const { lang } = useAppContext();

  useEffect(() => {
    if (!isOpen || !onClose) return;
    const handleEsc = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', handleEsc);
    return () => window.removeEventListener('keydown', handleEsc);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const sizeClasses = {
    sm: 'max-w-sm',
    md: 'max-w-md',
    lg: 'max-w-lg',
    xl: 'max-w-2xl',
    '2xl': 'max-w-5xl'
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 min-h-screen overflow-y-auto">
      {/* Animated Backdrop */}
      <div 
        className="fixed inset-0 bg-slate-900/60 animate-modal-backdrop" 
        onClick={onClose}
      />

      {/* Modal Content container to allow scaling animation */}
      <div 
        className={`relative w-full ${sizeClasses[size]} glass-card rounded-3xl overflow-hidden animate-modal-content ${className}`}
        dir={lang === 'ar' ? 'rtl' : 'ltr'}
      >
        {/* Header */}
        {(title || showClose) && (
          <div className="px-6 py-4 border-b border-slate-200/50 dark:border-slate-700/50 flex items-center justify-between bg-white/40 dark:bg-slate-800/40 backdrop-blur-sm">
            <h3 className="text-xl font-bold text-slate-800 dark:text-white truncate">
              {title}
            </h3>
            {showClose && (
              <button 
                onClick={onClose}
                className="p-2 text-slate-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 rounded-xl transition-all active:scale-95"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>
        )}

        {/* Body */}
        <div className="p-6 max-h-[75vh] overflow-y-auto custom-scrollbar">
          {children}
        </div>

        {/* Footer */}
        {footer && (
          <div className="px-6 py-4 bg-slate-50/50 dark:bg-slate-900/30 border-t border-slate-200/50 dark:border-slate-700/50 flex gap-3">
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
