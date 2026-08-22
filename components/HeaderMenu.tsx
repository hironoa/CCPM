'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export function HeaderMenu({
  label,
  icon: Icon,
  children,
}: {
  label: string;
  icon: LucideIcon;
  children: React.ReactNode;
}): React.JSX.Element {
  const [isOpen, setIsOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!isOpen) return;

    const handleMouseDown = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsOpen(false);
      }
    };

    document.addEventListener('mousedown', handleMouseDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleMouseDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div ref={menuRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setIsOpen((open) => !open)}
        aria-haspopup="menu"
        aria-expanded={isOpen}
        className="px-3 py-1.5 flex items-center gap-1.5 text-sm font-medium bg-white border border-slate-300 rounded-md hover:bg-slate-50 text-slate-700 transition-colors shadow-sm"
      >
        <Icon className="w-4 h-4" />
        {label}
        <ChevronDown className="w-3.5 h-3.5" />
      </button>
      <div
        className={cn(
          'absolute right-0 top-full mt-1 min-w-[240px] rounded-md border border-slate-200 bg-white p-2 shadow-lg z-50',
          !isOpen && 'hidden',
        )}
        // メニュー項目（ボタン）を押したときだけ閉じる。パネル内のどのクリックでも
        // 閉じてしまうと、select を開こうとした時点でパネルごと消えて選べなくなる。
        onClick={(event) => {
          if ((event.target as HTMLElement).closest('button')) {
            setIsOpen(false);
          }
        }}
      >
        {children}
      </div>
    </div>
  );
}
