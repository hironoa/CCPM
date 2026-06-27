import React, { useState, useEffect } from 'react';
import { X } from 'lucide-react';
import { useStore } from '@/lib/store';

export default function ProjectSettingsModal({
  isOpen,
  onClose,
}: {
  isOpen: boolean;
  onClose: () => void;
}) {
  const workingHoursPerDay = useStore((state) => state.workingHoursPerDay);
  const setWorkingHoursPerDay = useStore((state) => state.setWorkingHoursPerDay);

  const [localHours, setLocalHours] = useState(workingHoursPerDay.toString());

  useEffect(() => {
    if (isOpen) {
      setLocalHours(workingHoursPerDay.toString());
    }
  }, [isOpen, workingHoursPerDay]);

  if (!isOpen) return null;

  const handleSave = () => {
    const v = Number(localHours);
    if (!isNaN(v) && v >= 1 && v <= 24) {
      setWorkingHoursPerDay(Math.round(v));
    }
    onClose();
  };

  return (
    <div 
      className="fixed inset-0 bg-slate-900/50 flex items-center justify-center z-[200] p-4"
      onMouseDown={onClose}
    >
      <div 
        className="bg-white rounded-xl shadow-xl w-full max-w-md overflow-hidden animate-in fade-in zoom-in duration-200"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between p-4 border-b border-slate-200 bg-slate-50">
          <h2 className="text-lg font-bold text-slate-800">プロジェクト設定</h2>
          <button
            onClick={onClose}
            className="p-1 text-slate-400 hover:text-slate-600 hover:bg-slate-200 rounded-md transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
        
        <div className="p-6 space-y-6">
          <div className="space-y-2">
            <label htmlFor="modal-working-hours" className="block text-sm font-medium text-slate-700">
              1日の稼働時間 (h)
            </label>
            <p className="text-xs text-slate-500 mb-2">
              スケジュール計算や、ドラッグ時のリサイズ単位の基準になります。
              （各担当者に稼働能力が設定されている場合は、そちらが優先されます）
            </p>
            <input
              id="modal-working-hours"
              type="number"
              min="1"
              max="24"
              value={localHours}
              onChange={(e) => setLocalHours(e.target.value)}
              className="w-full h-10 border border-slate-300 rounded-md px-3 text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-500/50"
            />
          </div>
        </div>

        <div className="p-4 border-t border-slate-200 bg-slate-50 flex justify-end gap-2">
          <button
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-slate-600 hover:text-slate-800 hover:bg-slate-200 rounded-md transition-colors"
          >
            キャンセル
          </button>
          <button
            onClick={handleSave}
            className="px-4 py-2 text-sm font-medium bg-blue-600 text-white rounded-md hover:bg-blue-700 transition-colors shadow-sm"
          >
            保存
          </button>
        </div>
      </div>
    </div>
  );
}
