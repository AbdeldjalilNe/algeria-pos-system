import { useState, useEffect } from 'react';
import { Package } from 'lucide-react';

export default function ProductThumb({ imagePath, name, size = 'md', className = '' }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [imagePath]);

  const sizeMap = {
    xs: 'w-8 h-8 rounded-lg',
    sm: 'w-10 h-10 rounded-xl',
    md: 'w-12 h-12 rounded-xl',
    lg: 'w-20 h-20 rounded-2xl',
    xl: 'w-24 h-24 rounded-2xl',
    'card-md': 'w-full h-24 rounded-xl',
    'card-lg': 'w-full h-36 rounded-2xl',
  };

  const iconMap = {
    xs: 'w-4 h-4',
    sm: 'w-4 h-4',
    md: 'w-5 h-5',
    lg: 'w-8 h-8',
    xl: 'w-10 h-10',
    'card-md': 'w-9 h-9',
    'card-lg': 'w-12 h-12',
  };

  const boxClass = `${sizeMap[size] || sizeMap.md} shrink-0 overflow-hidden bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-center ${className}`;

  if (!imagePath || failed) {
    return (
      <div className={boxClass}>
        <Package className={`${iconMap[size] || iconMap.md} text-slate-300 dark:text-slate-600`} />
      </div>
    );
  }

  return (
    <div className={boxClass}>
      <img
        src={`pos-img://${encodeURIComponent(imagePath)}`}
        alt={name || ''}
        onError={() => setFailed(true)}
        className="w-full h-full object-cover"
      />
    </div>
  );
}
