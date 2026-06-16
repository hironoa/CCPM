'use client';
import { useStore, Resource } from '@/lib/store';
import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';

export default function ResourceView() {
  const { resources, tasks, addResource, updateTask } = useStore();
  const [newResName, setNewResName] = useState('');
  const [newResCap, setNewResCap] = useState(1);

  const handleAdd = () => {
    if (newResName.trim()) {
      addResource({ name: newResName, capacity: newResCap });
      setNewResName('');
      setNewResCap(1);
    }
  };
  
  // Calculate load per resource
  const chartData = resources.map(res => {
    // Count how many tasks are assigned to this resource currently in progress or todo
    const assignedTasks = tasks.filter(t => t.resourceId === res.id && t.status !== 'done');
    const totalDurationAssigned = assignedTasks.reduce((acc, t) => acc + t.duration, 0);
    
    return {
      name: res.name,
      capacity: res.capacity * 30, // Mock: capacity over 30 days
      assignedLoad: totalDurationAssigned,
    };
  });

  return (
    <div className="p-6 h-full flex flex-col gap-6 overflow-y-auto">
      <div className="flex gap-6 flex-col lg:flex-row">
        
        {/* Resource Management Form */}
        <div className="w-full lg:w-1/3 bg-white p-6 border border-slate-200 rounded-lg shadow-sm">
          <h2 className="text-xl font-bold mb-6">リソース（要員）管理</h2>
          
          <div className="flex flex-col gap-4 mb-8">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">リソース名</label>
              <input 
                type="text" 
                value={newResName} 
                onChange={e => setNewResName(e.target.value)} 
                className="w-full border rounded-md px-3 py-2 text-sm"
                placeholder="例: 山田太郎, 開発チームA"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">キャパシティ (タスク枠/日)</label>
              <input 
                type="number" 
                min={1} 
                value={newResCap} 
                onChange={e => setNewResCap(Number(e.target.value))} 
                className="w-full border rounded-md px-3 py-2 text-sm"
              />
            </div>
            <button 
              onClick={handleAdd}
              className="mt-2 bg-blue-600 text-white flex items-center justify-center gap-2 py-2 rounded-md hover:bg-blue-700 transition"
            >
              <Plus className="w-4 h-4" />
              追加
            </button>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-bold text-slate-500 uppercase tracking-wider border-b pb-2">登録済みリソース</h3>
            {resources.map(res => (
              <div key={res.id} className="flex justify-between items-center p-3 bg-slate-50 rounded border border-slate-100">
                <span className="font-medium text-slate-800">{res.name}</span>
                <span className="text-sm text-slate-500 bg-white px-2 py-1 rounded shadow-sm border border-slate-200">Cap: {res.capacity}</span>
              </div>
            ))}
            {resources.length === 0 && <p className="text-sm text-slate-400">リソースが登録されていません</p>}
          </div>
        </div>

        {/* Load Chart */}
        <div className="w-full lg:w-2/3 bg-white p-6 border border-slate-200 rounded-lg shadow-sm flex flex-col h-96 lg:h-auto">
          <h2 className="text-xl font-bold mb-6">リソース負荷状況</h2>
          <div className="flex-1 w-full min-h-[300px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={chartData}
                margin={{ top: 20, right: 30, left: 20, bottom: 5 }}
              >
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" />
                <YAxis />
                <Tooltip cursor={{fill: '#f8fafc'}} />
                <Legend />
                <Bar dataKey="capacity" name="総キャパシティ (日)" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="assignedLoad" name="アサイン済みタスク総負担 (日)" fill="#3b82f6" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
      
      {/* Assignment UI */}
      <div className="bg-white p-6 border border-slate-200 rounded-lg shadow-sm">
         <h2 className="text-lg font-bold mb-4">タスクのアサイン</h2>
         <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
           {tasks.map(task => (
             <div key={task.id} className="border border-slate-200 p-3 rounded-md">
               <div className="font-medium mb-2 truncate">{task.name}</div>
               <select 
                 className="w-full border rounded p-1.5 text-sm bg-slate-50"
                 value={task.resourceId || ""}
                 onChange={(e) => updateTask(task.id, { resourceId: e.target.value })}
               >
                 <option value="">-- 未割当 --</option>
                 {resources.map(r => (
                   <option key={r.id} value={r.id}>{r.name}</option>
                 ))}
               </select>
             </div>
           ))}
           {tasks.length === 0 && <p className="text-sm text-slate-400">タスクがありません</p>}
         </div>
      </div>
    </div>
  );
}
