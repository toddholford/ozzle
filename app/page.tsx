'use client';

import React, { useCallback, useState, useEffect, useRef, ChangeEvent } from 'react';
import ReactFlow, {
  Background,
  Controls,
  Edge,
  Node,
  useNodesState,
  useEdgesState,
} from 'reactflow';
import 'reactflow/dist/style.css';
import { Plus, Trash2, PlayCircle, Upload, FileSpreadsheet, Sun, Moon, CheckCircle2, Clock, DollarSign, Trophy, HelpCircle, Copy, List, Settings, Download, Info } from 'lucide-react';
import Papa from 'papaparse';

import { 
  calculateNextOptions, 
  getOptimalPathIds 
} from './utils';
import CustomNode from './components/CustomNode';
import { Debt, DebtType, SimulationNode, Strategy, PriorityType, SafestSubStrategy } from './types';

const nodeTypes = { custom: CustomNode };

const DEBT_TYPES: DebtType[] = ['Credit Card', 'Personal Loan', 'Student Loan', 'Medical Bill', 'Auto Loan', 'Mortgage', 'Other'];

const DANGEROUS_APR = 25;

const CSV_EXAMPLE = `Name,Balance,Payment,APR,Type
Visa Card,5000,150,18.99,Credit Card
Student Loan,25000,300,6.5,Student Loan
Medical Bill,3500,100,0,Medical Bill`;

const CSV_DOWNLOAD = `Name,Balance,Payment,APR,Type
Visa Card,5000,150,18.99,Credit Card
Mastercard,8200,220,21.5,Credit Card
Student Loan,25000,300,6.5,Student Loan
Medical Bill,3500,100,0,Medical Bill
Auto Loan,14000,350,4.9,Auto Loan
Personal Loan,6000,180,12.0,Personal Loan`;

// Strategy descriptions for the info modal
const STRATEGY_INFO: Record<Strategy, { title: string; color: string; description: string; how: string; subStrategies?: { title: string; color: string; description: string }[] }> = {
  QUICKEST: {
    title: 'Quickest',
    color: 'yellow',
    description: 'Find the absolute fastest path to being debt-free.',
    how: 'This strategy examines every possible order of paying off your debts and picks the combination that results in the fewest total months. It does not care about interest rates or payment sizes — it purely optimizes for speed. The snowball from each paid-off debt rolls into the next, so order matters significantly.',
  },
  SAFEST: {
    title: 'Safest',
    color: 'green',
    description: 'Protect yourself from high-interest debt first.',
    how: 'This strategy first identifies all debts with an APR of 25% or higher — these are the ones costing you the most. It targets those first, then continues with the remaining debts using the same rule. You choose how to order the high-APR pool:',
    subStrategies: [
      {
        title: 'Smallest Balance First',
        color: 'green',
        description: 'Targets the smallest balance among high-APR debts first. These pay off quickly, which frees up their min payment into your snowball sooner — giving you fast momentum.',
      },
      {
        title: 'Highest APR First',
        color: 'emerald',
        description: 'Targets the debt charging you the highest interest rate first. This stops the most expensive bleeding as fast as possible, minimizing how much extra you pay in interest over time.',
      },
      {
        title: 'Most Costly First',
        color: 'teal',
        description: 'Targets whichever high-APR debt will cost you the most in total interest if left unpaid longest. It weighs both the rate and the balance to find the true most expensive debt.',
      },
    ],
  },
  HEAVY_HITTER: {
    title: 'Heavy Hitter',
    color: 'purple',
    description: 'Attack your biggest monthly payments first.',
    how: 'This strategy always targets the debt with the largest minimum payment next. The logic: when you pay off a debt with a big monthly payment, that large amount gets freed up and added to your snowball immediately — creating the biggest possible boost for the next debt. This tends to grow your snowball very quickly, even if it does not always produce the fastest total time.',
  },
};

type ColorMode = 'light' | 'dark';

export default function DebtTreeApp() {
  // --- STATE ---
  const [debts, setDebts] = useState<Debt[]>([]);
  const [additionalPayment, setAdditionalPayment] = useState<number>(0);
  const [strategy, setStrategy] = useState<Strategy>('QUICKEST');
  const [safestSub, setSafestSub] = useState<SafestSubStrategy>('SMALLEST_FIRST');
  const [priority, setPriority] = useState<PriorityType>('NONE');
  const [colorMode, setColorMode] = useState<ColorMode>('dark');
  const [sidebarView, setSidebarView] = useState<'controls' | 'debts'>('controls');
  const [showCsvHelp, setShowCsvHelp] = useState(false);
  const [showStrategyInfo, setShowStrategyInfo] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  // Form
  const [newName, setNewName] = useState('');
  const [newBalance, setNewBalance] = useState('');
  const [newPayment, setNewPayment] = useState('');
  const [newApr, setNewApr] = useState('');
  const [newType, setNewType] = useState<DebtType>('Credit Card');

  // Visualization
  const [nodes, setNodes, onNodesChange] = useNodesState([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState([]);
  const [bestPathIds, setBestPathIds] = useState<string[]>([]);
  const simStatesRef = useRef<Record<string, SimulationNode>>({});

  // --- TOAST ---
  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2500);
  };

  // --- DEBT CRUD ---
  const addDebt = () => {
    if (!newName || !newBalance || !newPayment) return;
    const newDebt: Debt = {
      id: Math.random().toString(36).substr(2, 9),
      name: newName,
      balance: parseFloat(newBalance),
      minPayment: parseFloat(newPayment),
      apr: parseFloat(newApr) || 0,
      type: newType,
    };
    setDebts([...debts, newDebt]);
    setNewName(''); setNewBalance(''); setNewPayment(''); setNewApr('');
    showToast(`"${newName}" added successfully`);
  };

  const removeDebt = (id: string) => setDebts(debts.filter(d => d.id !== id));

  const toggleDebt = (id: string) => {
    setDebts(debts.map(d => {
      if (d.id === id) {
        const nd = !d.disabled;
        return { ...d, disabled: nd, paymentToSnowball: nd ? d.paymentToSnowball : false };
      }
      return d;
    }));
  };

  const togglePaymentToSnowball = (id: string) => {
    setDebts(debts.map(d => d.id === id ? { ...d, paymentToSnowball: !d.paymentToSnowball } : d));
  };

  // --- EXPORT CSV ---
  const exportDebtsAsCsv = () => {
    if (debts.length === 0) return;
    const header = 'Name,Balance,Payment,APR,Type';
    const rows = debts.map(d => `${d.name},${d.balance},${d.minPayment},${d.apr},${d.type}`);
    const csv = [header, ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'my-debts.csv';
    a.click();
    URL.revokeObjectURL(url);
    showToast('Debt list exported as my-debts.csv');
  };

  // --- BEST PATH FINAL NODE ---
  const getFinalBestPathNode = useCallback(() => {
    if (bestPathIds.length === 0) return null;
    let nodeId = 'root';
    for (const debtId of bestPathIds) nodeId = `${nodeId}-${debtId}`;
    const simState = simStatesRef.current[nodeId];
    if (!simState) return null;
    return {
      debtName: simState.debtPaid,
      totalMonths: simState.totalMonthsElapsed,
      snowball: simState.currentSnowball,
      remainingDebts: simState.remainingDebts.length,
    };
  }, [bestPathIds]);

  // --- TREE GENERATION ---
  const checkIsBestPath = useCallback((nodeId: string) => {
    if (nodeId === 'root') return true;
    const parts = nodeId.replace('root-', '').split('-');
    for (let i = 0; i < parts.length; i++) {
      if (parts[i] !== bestPathIds[i]) return false;
    }
    return true;
  }, [bestPathIds]);

  const handleExpand = useCallback((nodeId: string) => {
    const parentState = simStatesRef.current[nodeId];
    if (!parentState || parentState.remainingDebts.length === 0) return;

    setNodes((currentNodes) => {
      const isExpanded = currentNodes.find(n => n.id === nodeId)?.data.isExpanded;

      if (isExpanded) {
        const keptNodes = currentNodes.filter(n => n.id === nodeId || !n.id.startsWith(nodeId + '-'));
        setEdges((eds) => eds.filter(e => e.source !== nodeId && !e.source.startsWith(nodeId + '-')));
        return keptNodes.map(n => n.id === nodeId ? { ...n, data: { ...n.data, isExpanded: false } } : n);
      }

      const nextOptions = calculateNextOptions(
        parentState.remainingDebts,
        parentState.currentSnowball,
        parentState.totalMonthsElapsed,
        nodeId
      );

      const newNodes: Node[] = [];
      const newEdges: Edge[] = [];
      const gap = 380;
      const parentNode = currentNodes.find(n => n.id === nodeId);
      const parentX = parentNode?.position.x || 0;
      const parentY = parentNode?.position.y || 0;
      const startY = parentY + 400;

      let bestPathIndex = -1;
      nextOptions.forEach((opt, index) => {
        if (checkIsBestPath(opt.id)) bestPathIndex = index;
      });

      const totalNodes = nextOptions.length;
      const nodesToLeft = Math.floor((totalNodes - 1) / 2);
      const centeredBestPathX = parentX;

      nextOptions.forEach((opt, index) => {
        simStatesRef.current[opt.id] = opt;
        const isBest = checkIsBestPath(opt.id);
        const isDangerous = debts.find(d => d.name === opt.debtPaid)?.apr! >= DANGEROUS_APR;

        let nodeX: number;
        if (isBest) {
          nodeX = centeredBestPathX;
        } else if (index < bestPathIndex) {
          nodeX = centeredBestPathX - (gap * (nodesToLeft - index));
        } else {
          nodeX = centeredBestPathX + (gap * (index - bestPathIndex));
        }

        if (!currentNodes.some(n => n.id === opt.id)) {
          newNodes.push({
            id: opt.id,
            type: 'custom',
            position: { x: nodeX, y: startY },
            data: {
              debtName: opt.debtPaid,
              monthsTaken: opt.monthsTaken,
              totalMonths: opt.totalMonthsElapsed,
              newSnowball: opt.currentSnowball,
              remainingCount: opt.remainingDebts.length,
              debtPaid: opt.debtPaid,
              isExpanded: false,
              onExpand: () => handleExpand(opt.id),
              isDangerous,
              isBestPath: isBest,
              extraDebtsPayedOff: opt.extraDebtsPayedOff,
              debtMinPayment: opt.debtMinPayment,
              snowballBefore: opt.snowballBefore,
            },
          });

          newEdges.push({
            id: `e-${nodeId}-${opt.id}`,
            source: nodeId,
            target: opt.id,
            type: 'smoothstep',
            animated: isBest,
            style: isBest ? { stroke: '#facc15', strokeWidth: 4 } : { stroke: '#94a3b8', strokeWidth: 2 },
          });
        }
      });

      // --- COLLISION RESOLUTION ---
      const NODE_W = 288;
      const allExisting = currentNodes.map(n => ({ id: n.id, x: n.position.x, y: n.position.y }));
      const planned = newNodes.map(n => ({ id: n.id, x: n.position.x, y: n.position.y, isBest: n.data.isBestPath }));

      const overlaps = (x: number, y: number, ox: number, oy: number) => {
        if (Math.abs(y - oy) > 50) return false;
        return Math.abs(x - ox) < NODE_W + 20;
      };

      planned.forEach((node) => {
        if (node.isBest) return;
        let attempts = 0;
        let direction = 1;
        while (attempts < 20) {
          const allPositions = [...allExisting, ...planned.filter(p => p.id !== node.id)];
          const collision = allPositions.find(o => overlaps(node.x, node.y, o.x, o.y));
          if (!collision) break;
          const nudgeAmount = gap * Math.ceil((attempts + 1) / 2);
          node.x = (planned.find(p => p.isBest)?.x ?? parentX) + (direction * nudgeAmount);
          direction *= -1;
          attempts++;
        }
      });

      planned.forEach((p) => {
        const n = newNodes.find(n => n.id === p.id);
        if (n) n.position.x = p.x;
      });

      const updatedParent = currentNodes.map(n => n.id === nodeId ? { ...n, data: { ...n.data, isExpanded: true } } : n);

      setEdges((eds) => {
        const existingIds = new Set(eds.map(e => e.id));
        return [...eds, ...newEdges.filter(e => !existingIds.has(e.id))];
      });

      return [...updatedParent, ...newNodes];
    });
  }, [checkIsBestPath, debts, setEdges, setNodes]);

  // Expand entire best path
  const expandFullPath = useCallback(() => {
    if (bestPathIds.length === 0) return;
    const expandNode = (nodeId: string, pathIndex: number) => {
      if (pathIndex >= bestPathIds.length) return;
      handleExpand(nodeId);
      const nextNodeId = `${nodeId}-${bestPathIds[pathIndex]}`;
      setTimeout(() => expandNode(nextNodeId, pathIndex + 1), 100);
    };
    expandNode('root', 0);
  }, [bestPathIds, handleExpand]);

  // --- CSV IMPORT ---
  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    Papa.parse(file, {
      header: true,
      skipEmptyLines: true,
      complete: (results) => {
        const parsedDebts: Debt[] = [];
        const cleanNumber = (val: any) => {
          if (typeof val === 'number') return val;
          if (!val) return 0;
          return parseFloat(val.toString().replace(/[^0-9.-]+/g, ""));
        };
        results.data.forEach((row: any) => {
          const keys = Object.keys(row).reduce((acc, key) => {
            acc[key.toLowerCase().trim()] = row[key];
            return acc;
          }, {} as any);
          const name = keys['name'] || keys['debt'] || keys['account'] || 'Unknown Debt';
          const balance = cleanNumber(keys['balance'] || keys['amount'] || keys['principal']);
          const payment = cleanNumber(keys['payment'] || keys['min payment'] || keys['minimum payment'] || keys['minimum']);
          const apr = cleanNumber(keys['apr'] || keys['interest'] || keys['rate']);
          let type: DebtType = 'Credit Card';
          const rawType = (keys['type'] || keys['category'] || '').toString();
          const matchedType = DEBT_TYPES.find(t => t.toLowerCase() === rawType.toLowerCase());
          if (matchedType) type = matchedType;
          if (balance > 0) {
            parsedDebts.push({ id: Math.random().toString(36).substr(2, 9), name, balance, minPayment: payment, apr, type });
          }
        });
        setDebts((prev) => [...prev, ...parsedDebts]);
        showToast(`${parsedDebts.length} debt${parsedDebts.length !== 1 ? 's' : ''} imported from CSV`);
      }
    });
    e.target.value = '';
  };

  // --- RUN SIMULATION ---
  const runSimulation = () => {
    if (debts.length === 0) return;
    const activeDebts = debts.filter(d => !d.disabled);
    if (activeDebts.length === 0) return;

    const snowballFromDisabled = debts
      .filter(d => d.disabled && d.paymentToSnowball)
      .reduce((sum, d) => sum + d.minPayment, 0);
    const totalSnowball = additionalPayment + snowballFromDisabled;

    const optimalIds = getOptimalPathIds(activeDebts, totalSnowball, strategy, priority, safestSub);
    setBestPathIds(optimalIds);

    const rootState: SimulationNode = {
      id: 'root',
      parentId: null,
      debtPaid: 'ROOT',
      monthsTaken: 0,
      totalMonthsElapsed: 0,
      currentSnowball: totalSnowball,
      remainingDebts: activeDebts,
      debtMinPayment: 0,
      snowballBefore: 0,
    };
    simStatesRef.current = { 'root': rootState };

    const rootNode: Node = {
      id: 'root',
      type: 'custom',
      position: { x: 250, y: 50 },
      data: {
        debtName: 'Start',
        monthsTaken: 0,
        totalMonths: 0,
        newSnowball: totalSnowball,
        remainingCount: activeDebts.length,
        debtPaid: 'ROOT',
        isExpanded: false,
        onExpand: () => handleExpand('root'),
        isBestPath: true,
        debtMinPayment: 0,
        snowballBefore: 0,
      },
    };

    setNodes([rootNode]);
    setEdges([]);
  };

  useEffect(() => {
    if (debts.length > 0) runSimulation();
  }, [strategy, safestSub, priority, bestPathIds.length]);

  // --- RENDER ---
  return (
    <div className={`flex w-screen h-screen overflow-hidden transition-colors ${colorMode === 'dark' ? 'bg-neutral-900' : 'bg-neutral-50'}`}>

      {/* THEME TOGGLE */}
      <button
        onClick={() => setColorMode(colorMode === 'dark' ? 'light' : 'dark')}
        className={`fixed top-4 right-4 z-50 p-3 rounded-full shadow-lg transition-all hover:scale-110 ${
          colorMode === 'dark' ? 'bg-neutral-800 text-yellow-500 hover:bg-neutral-700' : 'bg-white text-yellow-600 hover:bg-neutral-100'
        }`}
      >
        {colorMode === 'dark' ? <Sun size={20} /> : <Moon size={20} />}
      </button>

      {/* LEFT SIDEBAR */}
      <div className={`w-96 border-r flex flex-col h-full shadow-xl z-20 transition-colors ${
        colorMode === 'dark' ? 'bg-neutral-800 border-neutral-700' : 'bg-white border-neutral-200'
      }`}>
        {/* HEADER */}
        <div className={`p-6 border-b flex-shrink-0 transition-colors ${
          colorMode === 'dark' ? 'border-neutral-700' : 'border-neutral-100'
        }`}>
          <div className="flex items-center justify-between mb-2">
            <h1 style={{ fontFamily: 'fantasy', fontSize: '2rem' }} className={`text-xl font-bold transition-colors ${
              colorMode === 'dark' ? 'text-yellow-500' : 'text-neutral-800'
            }`}>OZZLE</h1>
            <div className={`flex gap-1 p-1 rounded transition-colors ${
              colorMode === 'dark' ? 'bg-neutral-700' : 'bg-neutral-100'
            }`}>
              <button
                onClick={() => setSidebarView('controls')}
                className={`p-1.5 rounded transition-all ${
                  sidebarView === 'controls'
                    ? colorMode === 'dark' ? 'bg-neutral-800 text-yellow-500' : 'bg-white text-yellow-600 shadow-sm'
                    : colorMode === 'dark' ? 'text-neutral-400 hover:text-neutral-200' : 'text-neutral-500 hover:text-neutral-700'
                }`}
                title="Controls"
              ><Settings size={16} /></button>
              <button
                onClick={() => setSidebarView('debts')}
                className={`p-1.5 rounded transition-all ${
                  sidebarView === 'debts'
                    ? colorMode === 'dark' ? 'bg-neutral-800 text-yellow-500' : 'bg-white text-yellow-600 shadow-sm'
                    : colorMode === 'dark' ? 'text-neutral-400 hover:text-neutral-200' : 'text-neutral-500 hover:text-neutral-700'
                }`}
                title="Debts List"
              ><List size={16} /></button>
            </div>
          </div>
          <p className={`text-sm transition-colors ${colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-500'}`}>
            Find your way back to financial freedom.
          </p>
        </div>

        {/* ADD DEBT FORM (Controls View) */}
        {sidebarView === 'controls' && (
          <div className={`p-6 border-b flex-shrink-0 transition-colors ${
            colorMode === 'dark' ? 'border-neutral-700' : 'border-neutral-100'
          }`}>
            <section className="space-y-3">
              <div className="flex justify-between items-center">
                <h2 className={`text-sm font-bold uppercase tracking-wider ${colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-400'}`}>Add New Debt</h2>
                <div className="flex items-center gap-2">
                  <button onClick={() => setShowCsvHelp(true)} className="text-yellow-600 hover:text-yellow-700 transition-colors" title="CSV Format Help">
                    <HelpCircle size={14} />
                  </button>
                  <label className="cursor-pointer text-yellow-600 hover:text-yellow-700 transition-colors flex items-center gap-1 text-xs font-semibold">
                    <input type="file" accept=".csv" onChange={handleFileUpload} className="hidden" />
                    <Upload size={14} /> Import CSV
                  </label>
                </div>
              </div>
              <div className={`grid grid-cols-2 gap-3 ${colorMode === 'dark' ? 'text-neutral-300' : 'text-neutral-500'}`}>
                <input type="text" placeholder="Name (e.g. Visa)" value={newName} onChange={e => setNewName(e.target.value)}
                  className={`col-span-2 p-2 border rounded text-sm transition-colors ${colorMode === 'dark' ? 'bg-neutral-700 border-neutral-600 text-neutral-100 placeholder-neutral-400' : 'bg-white border-neutral-300 text-neutral-900 placeholder-neutral-400'}`} />
                <input type="number" placeholder="Balance ($)" value={newBalance} onChange={e => setNewBalance(e.target.value)}
                  className={`p-2 border rounded text-sm transition-colors ${colorMode === 'dark' ? 'bg-neutral-700 border-neutral-600 text-neutral-100 placeholder-neutral-400' : 'bg-white border-neutral-300 text-neutral-900 placeholder-neutral-400'}`} />
                <input type="number" placeholder="Min Pay ($)" value={newPayment} onChange={e => setNewPayment(e.target.value)}
                  className={`p-2 border rounded text-sm transition-colors ${colorMode === 'dark' ? 'bg-neutral-700 border-neutral-600 text-neutral-100 placeholder-neutral-400' : 'bg-white border-neutral-300 text-neutral-900 placeholder-neutral-400'}`} />
                <input type="number" placeholder="APR (%)" value={newApr} onChange={e => setNewApr(e.target.value)}
                  className={`p-2 border rounded text-sm transition-colors ${colorMode === 'dark' ? 'bg-neutral-700 border-neutral-600 text-neutral-100 placeholder-neutral-400' : 'bg-white border-neutral-300 text-neutral-900 placeholder-neutral-400'}`} />
                <select value={newType} onChange={(e) => setNewType(e.target.value as DebtType)}
                  className={`p-2 border rounded text-sm transition-colors ${colorMode === 'dark' ? 'bg-neutral-700 border-neutral-600 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'}`}>
                  {DEBT_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              <button onClick={addDebt} className="w-full py-2 bg-yellow-600 hover:bg-yellow-700 text-white rounded font-medium text-sm flex items-center justify-center gap-2 transition-colors">
                <Plus size={16} /> Add Debt
              </button>
            </section>
          </div>
        )}

        {/* DEBT LIST (Debts View) */}
        {debts.length > 0 && sidebarView === 'debts' && (
          <div className="flex-1 overflow-y-auto px-6 min-h-0 pt-6">
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className={`text-lg font-bold transition-colors ${colorMode === 'dark' ? 'text-neutral-100' : 'text-neutral-800'}`}>Debts</h2>
                {/* Export CSV Button */}
                <button
                  onClick={exportDebtsAsCsv}
                  className={`flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1.5 rounded transition-colors ${
                    colorMode === 'dark'
                      ? 'bg-neutral-700 text-yellow-400 hover:bg-neutral-600'
                      : 'bg-neutral-100 text-yellow-700 hover:bg-neutral-200'
                  }`}
                  title="Export debts as CSV"
                >
                  <Download size={12} /> Export
                </button>
              </div>

              <div className={`text-sm font-semibold uppercase tracking-wider flex justify-between sticky top-0 pb-2 transition-colors ${
                colorMode === 'dark' ? 'bg-neutral-800 text-neutral-400' : 'bg-white text-neutral-400'
              }`}>
                <span>Your Debts</span>
                <span className="text-yellow-600">{debts.filter(d => !d.disabled).length}/{debts.length}</span>
              </div>

              <div className="space-y-2">
                {debts.map(debt => (
                  <div key={debt.id} className={`flex flex-col gap-2 p-3 rounded border transition-all ${
                    debt.disabled
                      ? colorMode === 'dark' ? 'border-neutral-700 bg-neutral-700/50' : 'border-neutral-200 bg-neutral-50'
                      : colorMode === 'dark' ? 'border-neutral-700 group hover:border-yellow-600 bg-neutral-700' : 'border-neutral-100 group hover:border-yellow-600 bg-neutral-50'
                  }`}>
                    <div className={`flex items-center gap-3 ${debt.disabled ? 'opacity-50' : ''}`}>
                      <input type="checkbox" checked={!debt.disabled} onChange={() => toggleDebt(debt.id)}
                        className="w-4 h-4 rounded focus:ring-2 focus:ring-yellow-500 cursor-pointer accent-yellow-600" />
                      <div className="flex-1">
                        <div className={`font-semibold text-sm transition-colors ${
                          debt.disabled
                            ? colorMode === 'dark' ? 'text-neutral-500 line-through' : 'text-neutral-400 line-through'
                            : colorMode === 'dark' ? 'text-neutral-100' : 'text-neutral-700'
                        }`}>{debt.name}</div>
                        <div className={`text-xs transition-colors ${colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-500'}`}>
                          ${debt.balance.toLocaleString()} @ {debt.apr}% • Min: ${debt.minPayment}
                        </div>
                      </div>
                      <button onClick={() => removeDebt(debt.id)} className={`transition-colors ${
                        colorMode === 'dark' ? 'text-neutral-600 hover:text-red-400' : 'text-neutral-300 hover:text-red-500'
                      }`}><Trash2 size={16} /></button>
                    </div>
                    {debt.disabled && (
                      <div className={`ml-7 pl-3 border-l-2 transition-colors ${
                        colorMode === 'dark' ? 'border-yellow-600/50' : 'border-yellow-600/30'
                      }`}>
                        <label className="flex items-center gap-2 text-xs cursor-pointer group/snowball">
                          <input type="checkbox" checked={debt.paymentToSnowball || false} onChange={() => togglePaymentToSnowball(debt.id)}
                            className="w-3.5 h-3.5 rounded focus:ring-2 focus:ring-yellow-500 cursor-pointer accent-yellow-600" />
                          <span className={`group-hover/snowball:text-yellow-600 transition-colors ${
                            colorMode === 'dark' ? 'text-neutral-300' : 'text-neutral-700'
                          }`}>Add ${debt.minPayment}/mo to snowball (simulates paying off)</span>
                        </label>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </section>
          </div>
        )}

        {/* SETTINGS (Controls View) */}
        {sidebarView === 'controls' && (
          <div className={`p-6 border-t flex-shrink-0 transition-colors ${
            colorMode === 'dark' ? 'border-neutral-700' : 'border-neutral-100'
          }`}>
            <section className="space-y-4">
              {/* Additional Payment */}
              <div>
                <label className={`block text-xs font-bold uppercase mb-1 transition-colors ${
                  colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-500'
                }`}>Additional Monthly Payment</label>
                <div className={`relative ${colorMode === 'dark' ? 'text-neutral-300' : 'text-neutral-600'}`}>
                  <span className={`absolute left-3 top-2 ${colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-400'}`}>$</span>
                  <input type="number" value={additionalPayment} onChange={e => setAdditionalPayment(parseFloat(e.target.value) || 0)}
                    className={`w-full pl-6 p-2 border rounded text-sm transition-colors ${
                      colorMode === 'dark' ? 'bg-neutral-700 border-neutral-600 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
                    }`} />
                </div>
                {debts.some(d => d.disabled && d.paymentToSnowball) && (
                  <div className={`mt-2 p-2 border rounded text-xs transition-colors ${
                    colorMode === 'dark' ? 'bg-yellow-900/20 border-yellow-600/30' : 'bg-yellow-50 border-yellow-200'
                  }`}>
                    <div className={`flex justify-between items-center ${colorMode === 'dark' ? 'text-yellow-400' : 'text-yellow-700'}`}>
                      <span>From paid-off debts:</span>
                      <span className="font-bold">+${debts.filter(d => d.disabled && d.paymentToSnowball).reduce((sum, d) => sum + d.minPayment, 0)}</span>
                    </div>
                    <div className={`flex justify-between items-center font-bold mt-1 pt-1 border-t ${
                      colorMode === 'dark' ? 'text-yellow-300 border-yellow-600/30' : 'text-yellow-800 border-yellow-200'
                    }`}>
                      <span>Total Snowball:</span>
                      <span>${additionalPayment + debts.filter(d => d.disabled && d.paymentToSnowball).reduce((sum, d) => sum + d.minPayment, 0)}</span>
                    </div>
                  </div>
                )}
              </div>

              {/* Strategy Selector */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className={`text-xs font-bold uppercase transition-colors ${
                    colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-500'
                  }`}>Strategy</label>
                  <button
                    onClick={() => setShowStrategyInfo(true)}
                    className={`transition-colors ${
                      colorMode === 'dark' ? 'text-neutral-500 hover:text-yellow-400' : 'text-neutral-400 hover:text-yellow-600'
                    }`}
                    title="How strategies work"
                  ><Info size={14} /></button>
                </div>

                <div className={`grid grid-cols-3 gap-1.5 p-1 rounded mb-2 transition-colors ${
                  colorMode === 'dark' ? 'bg-neutral-700' : 'bg-neutral-100'
                }`}>
                  <button
                    onClick={() => setStrategy('QUICKEST')}
                    className={`py-1.5 text-xs rounded font-medium transition-all ${
                      strategy === 'QUICKEST'
                        ? colorMode === 'dark' ? 'bg-neutral-800 shadow text-yellow-500' : 'bg-white shadow text-yellow-600'
                        : colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-500'
                    }`}
                  >Quickest</button>
                  <button
                    onClick={() => setStrategy('SAFEST')}
                    className={`py-1.5 text-xs rounded font-medium transition-all ${
                      strategy === 'SAFEST'
                        ? colorMode === 'dark' ? 'bg-neutral-800 shadow text-green-400' : 'bg-white shadow text-green-600'
                        : colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-500'
                    }`}
                  >Safest</button>
                  <button
                    onClick={() => setStrategy('HEAVY_HITTER')}
                    className={`py-1.5 text-xs rounded font-medium transition-all ${
                      strategy === 'HEAVY_HITTER'
                        ? colorMode === 'dark' ? 'bg-neutral-800 shadow text-purple-400' : 'bg-white shadow text-purple-600'
                        : colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-500'
                    }`}
                  >Heavy Hitter</button>
                </div>

                {/* Safest Sub-Strategy selector — only when SAFEST is active */}
                {strategy === 'SAFEST' && (
                  <div className={`mb-2 p-2 rounded border transition-colors ${
                    colorMode === 'dark' ? 'bg-green-900/15 border-green-800/30' : 'bg-green-50 border-green-200'
                  }`}>
                    <div className={`text-xs font-semibold mb-1.5 ${colorMode === 'dark' ? 'text-green-400' : 'text-green-700'}`}>
                      High-APR Payoff Order
                    </div>
                    <div className={`grid grid-cols-3 gap-1 p-0.5 rounded ${
                      colorMode === 'dark' ? 'bg-neutral-700' : 'bg-white'
                    }`}>
                      <button
                        onClick={() => setSafestSub('SMALLEST_FIRST')}
                        className={`py-1 text-xs rounded transition-all ${
                          safestSub === 'SMALLEST_FIRST'
                            ? colorMode === 'dark' ? 'bg-green-900/40 text-green-300 shadow' : 'bg-green-100 text-green-800 shadow'
                            : colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-500'
                        }`}
                      >Smallest</button>
                      <button
                        onClick={() => setSafestSub('HIGHEST_APR_FIRST')}
                        className={`py-1 text-xs rounded transition-all ${
                          safestSub === 'HIGHEST_APR_FIRST'
                            ? colorMode === 'dark' ? 'bg-green-900/40 text-green-300 shadow' : 'bg-green-100 text-green-800 shadow'
                            : colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-500'
                        }`}
                      >Highest APR</button>
                      <button
                        onClick={() => setSafestSub('MOST_COSTLY_FIRST')}
                        className={`py-1 text-xs rounded transition-all ${
                          safestSub === 'MOST_COSTLY_FIRST'
                            ? colorMode === 'dark' ? 'bg-green-900/40 text-green-300 shadow' : 'bg-green-100 text-green-800 shadow'
                            : colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-500'
                        }`}
                      >Most Costly</button>
                    </div>
                  </div>
                )}

                {/* Priority Dropdown */}
                <select value={priority} onChange={(e) => setPriority(e.target.value as PriorityType)}
                  className={`w-full p-2 border rounded text-xs transition-colors ${
                    colorMode === 'dark' ? 'bg-neutral-700 border-neutral-600 text-neutral-100' : 'bg-white border-neutral-300 text-neutral-900'
                  }`}>
                  <option value="NONE">No Priority</option>
                  <option value="HIGH_APR">High APR First</option>
                  <option value="CREDIT_CARD">Credit Cards First</option>
                  <option value="PERSONAL_LOAN">Personal Loans First</option>
                  <option value="STUDENT_LOAN">Student Loans First</option>
                  <option value="MEDICAL_BILL">Medical Bills First</option>
                </select>
              </div>
            </section>
          </div>
        )}

        {/* FOOTER (Controls View) */}
        {sidebarView === 'controls' && (
          <div className={`p-6 border-t flex-shrink-0 transition-colors space-y-3 ${
            colorMode === 'dark' ? 'bg-neutral-900 border-neutral-700' : 'bg-neutral-50 border-neutral-100'
          }`}>
            <button onClick={runSimulation}
              className="w-full py-3 bg-yellow-600 hover:bg-yellow-700 text-white rounded-lg font-bold shadow-lg shadow-yellow-900/20 flex items-center justify-center gap-2 transition-all transform hover:-translate-y-0.5">
              <PlayCircle size={18} /> Generate Plan
            </button>
            {bestPathIds.length > 0 && (
              <button onClick={expandFullPath}
                className={`w-full py-2 rounded-lg font-semibold text-sm flex items-center justify-center gap-2 transition-all ${
                  colorMode === 'dark' ? 'bg-neutral-700 hover:bg-neutral-600 text-yellow-400' : 'bg-neutral-200 hover:bg-neutral-300 text-yellow-700'
                }`}>
                <Trophy size={16} /> Expand Best Path
              </button>
            )}
          </div>
        )}
      </div>

      {/* ===== STRATEGY INFO MODAL ===== */}
      {showStrategyInfo && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowStrategyInfo(false)}>
          <div className={`p-6 rounded-xl shadow-2xl w-full mx-4 transition-colors ${
            colorMode === 'dark' ? 'bg-neutral-800 border border-neutral-700' : 'bg-white'
          }`} style={{ maxWidth: '720px' }} onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-start mb-4">
              <h3 className={`text-lg font-bold ${colorMode === 'dark' ? 'text-neutral-100' : 'text-neutral-800'}`}>How Strategies Work</h3>
              <button onClick={() => setShowStrategyInfo(false)} className="text-neutral-400 hover:text-neutral-600 transition-colors">✕</button>
            </div>
            <div className="grid grid-cols-3 gap-3">
              {(['QUICKEST', 'SAFEST', 'HEAVY_HITTER'] as Strategy[]).map((key) => {
                const info = STRATEGY_INFO[key];
                const titleColor = colorMode === 'dark'
                  ? (info.color === 'yellow' ? 'text-yellow-400' : info.color === 'green' ? 'text-green-400' : 'text-purple-400')
                  : (info.color === 'yellow' ? 'text-yellow-600' : info.color === 'green' ? 'text-green-600' : 'text-purple-600');
                const boxBg = colorMode === 'dark'
                  ? (info.color === 'yellow' ? 'bg-yellow-900/20 border-yellow-700/40' : info.color === 'green' ? 'bg-green-900/20 border-green-700/40' : 'bg-purple-900/20 border-purple-700/40')
                  : (info.color === 'yellow' ? 'bg-yellow-50 border-yellow-200' : info.color === 'green' ? 'bg-green-50 border-green-200' : 'bg-purple-50 border-purple-200');
                return (
                  <div key={key} className="flex flex-col gap-2">
                    <div className={`font-bold text-sm ${titleColor}`}>{info.title}</div>
                    <div className={`text-xs ${colorMode === 'dark' ? 'text-neutral-300' : 'text-neutral-600'}`}>{info.description}</div>
                    <div className={`p-2.5 rounded-lg border text-xs leading-relaxed flex-1 ${boxBg} ${colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-500'}`}>
                      <div className={`font-bold mb-1 uppercase tracking-wide text-xs ${titleColor}`}>How it works</div>
                      {info.how}
                      {info.subStrategies && (
                        <div className="flex flex-col gap-1.5 mt-2.5">
                          {info.subStrategies.map((sub, i) => {
                            const subBorder = i === 0 ? 'border-green-500' : i === 1 ? 'border-emerald-500' : 'border-teal-500';
                            const subTitle = colorMode === 'dark'
                              ? (i === 0 ? 'text-green-400' : i === 1 ? 'text-emerald-400' : 'text-teal-400')
                              : (i === 0 ? 'text-green-700' : i === 1 ? 'text-emerald-700' : 'text-teal-700');
                            const subBg = colorMode === 'dark'
                              ? (i === 0 ? 'bg-green-900/20' : i === 1 ? 'bg-emerald-900/20' : 'bg-teal-900/20')
                              : (i === 0 ? 'bg-green-50' : i === 1 ? 'bg-emerald-50' : 'bg-teal-50');
                            return (
                              <div key={i} className={`border-l-2 ${subBorder} ${subBg} rounded-r-md px-2.5 py-2`}>
                                <div className={`font-bold text-xs mb-0.5 ${subTitle}`}>{sub.title}</div>
                                <div className={`leading-relaxed ${colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-500'}`}>{sub.description}</div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ===== CSV HELP MODAL ===== */}
      {showCsvHelp && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setShowCsvHelp(false)}>
          <div className={`p-6 rounded-xl shadow-2xl max-w-lg w-full mx-4 transition-colors ${
            colorMode === 'dark' ? 'bg-neutral-800 border border-neutral-700' : 'bg-white'
          }`} onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between items-start mb-4">
              <h3 className={`text-lg font-bold ${colorMode === 'dark' ? 'text-yellow-400' : 'text-yellow-600'}`}>CSV Format Guide</h3>
              <button onClick={() => setShowCsvHelp(false)} className="text-neutral-400 hover:text-neutral-600 transition-colors">✕</button>
            </div>
            <div className="space-y-4">
              <div>
                <p className={`text-sm mb-3 ${colorMode === 'dark' ? 'text-neutral-300' : 'text-neutral-700'}`}>
                  Your CSV file should have these columns: <span className="font-semibold">Name, Balance, Payment, APR, Type</span>
                </p>
                <div className={`relative rounded p-3 font-mono text-xs ${colorMode === 'dark' ? 'bg-neutral-900 text-neutral-300' : 'bg-neutral-100 text-neutral-800'}`}>
                  <pre className="whitespace-pre overflow-x-auto pr-8">{CSV_EXAMPLE}</pre>
                  <button
                    onClick={() => { navigator.clipboard.writeText(CSV_EXAMPLE); }}
                    className={`absolute top-2 right-2 p-2 rounded transition-colors ${
                      colorMode === 'dark' ? 'bg-neutral-800 hover:bg-neutral-700 text-neutral-300' : 'bg-white hover:bg-neutral-200 text-neutral-700'
                    }`}
                    title="Copy to clipboard"
                  ><Copy size={14} /></button>
                </div>
                <button
                  onClick={() => {
                    const blob = new Blob([CSV_DOWNLOAD], { type: 'text/csv' });
                    const url = URL.createObjectURL(blob);
                    const a = document.createElement('a');
                    a.href = url; a.download = 'example-debts.csv'; a.click();
                    URL.revokeObjectURL(url);
                  }}
                  className={`mt-2 w-full py-2 rounded text-xs font-semibold flex items-center justify-center gap-2 transition-colors ${
                    colorMode === 'dark' ? 'bg-yellow-900/30 text-yellow-400 hover:bg-yellow-900/50 border border-yellow-700/40' : 'bg-yellow-50 text-yellow-700 hover:bg-yellow-100 border border-yellow-300'
                  }`}>
                  <Download size={13} /> Download Example CSV
                </button>
              </div>
              <div className={`text-xs space-y-2 ${colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-600'}`}>
                <p className="font-semibold">How to create a CSV file:</p>
                <ol className="list-decimal list-inside space-y-1 ml-2">
                  <li>Copy the example text above</li>
                  <li>Open a text editor (Notepad, TextEdit, etc.)</li>
                  <li>Paste the text</li>
                  <li>Add your own debts following the same format</li>
                  <li>Save the file with a <span className="font-mono font-semibold">.csv</span> extension (e.g., "my-debts.csv")</li>
                  <li>Import the file using the "Import CSV" button</li>
                </ol>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ===== RIGHT SIDE: CANVAS ===== */}
      <div className={`flex-1 relative transition-colors ${colorMode === 'dark' ? 'bg-neutral-900' : 'bg-neutral-100'}`}>
        {nodes.length === 0 ? (
          <div className={`absolute inset-0 flex items-center justify-center flex-col gap-4 ${
            colorMode === 'dark' ? 'text-neutral-500' : 'text-neutral-400'
          }`}>
            <div className={`p-6 rounded-xl shadow-sm border text-center max-w-sm ${
              colorMode === 'dark' ? 'bg-neutral-800 border-neutral-700' : 'bg-white border-neutral-200'
            }`}>
              <FileSpreadsheet className="mx-auto mb-3 text-yellow-600" size={48} />
              <h3 className={`font-bold mb-2 ${colorMode === 'dark' ? 'text-neutral-100' : 'text-neutral-800'}`}>Ready to Plan?</h3>
              <p className={`text-sm mb-4 ${colorMode === 'dark' ? 'text-neutral-400' : 'text-neutral-600'}`}>
                Add your debts manually or upload a CSV file with columns:<br />
                <span className={`font-mono p-1 rounded ${colorMode === 'dark' ? 'bg-neutral-700 text-neutral-300' : 'bg-neutral-100 text-neutral-700'}`}>Name, Balance, Payment, APR</span>.
              </p>
            </div>
          </div>
        ) : (
          <div className={colorMode === 'dark' ? 'react-flow__dark' : ''} style={{ width: '100%', height: '100%' }}>
            <ReactFlow
              nodes={nodes} edges={edges}
              onNodesChange={onNodesChange} onEdgesChange={onEdgesChange}
              nodeTypes={nodeTypes} fitView
            >
              <Background color={colorMode === 'dark' ? '#404040' : '#cbd5e1'} gap={20} />
              <Controls />
            </ReactFlow>
          </div>
        )}

        {nodes.length > 0 && (
          <>
            {/* Legend */}
            <div className={`absolute top-4 right-20 backdrop-blur p-3 rounded-lg shadow-sm border text-xs space-y-1 ${
              colorMode === 'dark' ? 'bg-neutral-800/90 border-neutral-700 text-neutral-300' : 'bg-white/90 border-neutral-200 text-neutral-600'
            }`}>
              <div className="flex items-center gap-2"><div className="w-3 h-3 bg-yellow-500 rounded-full"></div> Best Path</div>
              <div className="flex items-center gap-2">
                <div className={`w-3 h-3 border rounded-full ${colorMode === 'dark' ? 'bg-neutral-800 border-red-400' : 'bg-white border-red-400'}`}></div>
                Dangerous ({'>'}{DANGEROUS_APR}%)
              </div>
            </div>

            {/* Final Best Path Card */}
            {(() => {
              const finalNode = getFinalBestPathNode();
              if (!finalNode) return null;
              return (
                <div className={`absolute bottom-4 right-4 backdrop-blur p-4 rounded-xl shadow-xl border-2 w-72 ${
                  colorMode === 'dark' ? 'bg-neutral-800/95 border-yellow-500/50' : 'bg-white/95 border-yellow-500/50'
                }`}>
                  <div className="flex items-center gap-2 mb-3 pb-2 border-b border-yellow-500/30">
                    <Trophy size={16} className="text-yellow-500" />
                    <span className={`font-bold text-xs ${colorMode === 'dark' ? 'text-yellow-400' : 'text-yellow-600'}`}>BEST PATH FINAL DESTINATION</span>
                  </div>
                  {finalNode.remainingDebts === 0 ? (
                    <div className="space-y-2 text-sm">
                      <div className={`flex items-center gap-2 ${colorMode === 'dark' ? 'text-green-400' : 'text-green-600'}`}>
                        <CheckCircle2 size={16} /><span className="font-bold">DEBT FREE!</span>
                      </div>
                      <div className={`flex justify-between items-center ${colorMode === 'dark' ? 'text-neutral-300' : 'text-neutral-700'}`}>
                        <span className="flex items-center gap-1"><Clock size={14} /> Total Time:</span>
                        <span className="font-mono font-bold text-yellow-600">{finalNode.totalMonths} months</span>
                      </div>
                      <div className={`flex justify-between items-center pt-2 border-t ${
                        colorMode === 'dark' ? 'border-neutral-700 text-neutral-300' : 'border-neutral-100 text-neutral-700'
                      }`}>
                        <span className="flex items-center gap-1"><DollarSign size={14} /> Final Snowball:</span>
                        <span className="font-mono font-bold text-yellow-600">${finalNode.snowball}</span>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-2 text-sm">
                      <div className={`font-semibold ${colorMode === 'dark' ? 'text-neutral-100' : 'text-neutral-800'}`}>Last: {finalNode.debtName}</div>
                      <div className={`flex justify-between items-center ${colorMode === 'dark' ? 'text-neutral-300' : 'text-neutral-700'}`}>
                        <span className="flex items-center gap-1"><Clock size={14} /> Total Time:</span>
                        <span className="font-mono font-bold text-yellow-600">{finalNode.totalMonths} months</span>
                      </div>
                      <div className={`flex justify-between items-center ${colorMode === 'dark' ? 'text-neutral-300' : 'text-neutral-700'}`}>
                        <span>Remaining:</span>
                        <span className="font-bold">{finalNode.remainingDebts} debt{finalNode.remainingDebts !== 1 ? 's' : ''}</span>
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </>
        )}
      </div>

      {/* TOAST */}
      {toast && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 z-50 flex items-center gap-3 px-5 py-3 rounded-xl shadow-lg bg-neutral-800 text-white text-sm font-medium">
          <CheckCircle2 size={18} className="text-green-400 flex-shrink-0" />
          {toast}
        </div>
      )}
    </div>
  );
}