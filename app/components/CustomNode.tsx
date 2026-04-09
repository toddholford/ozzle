// app/components/CustomNode.tsx
import React, { memo, useCallback } from 'react';
import { Handle, Position, NodeProps, useReactFlow } from 'reactflow';
import { AlertTriangle, CheckCircle2, DollarSign, Clock, Trophy, GripVertical } from 'lucide-react';
import { clsx } from 'clsx';

type NodeData = {
  debtName: string;
  monthsTaken: number;
  totalMonths: number;
  newSnowball: number;
  isDangerous: boolean;
  remainingCount: number;
  onExpand: () => void;
  isExpanded: boolean;
  debtPaid: string;
  isBestPath?: boolean;
  extraDebtsPayedOff?: { name: string; minPayment: number }[];
  // Payment equation data
  debtMinPayment: number;
  snowballBefore: number;
};

const CustomNode = ({ id, data, isConnectable }: NodeProps<NodeData>) => {
  const isGold = data.isBestPath;
  const { setViewport, getNode } = useReactFlow();

  const handleBodyClick = useCallback(() => {
    const node = getNode(id);
    if (!node) return;
    setViewport(
      { x: -node.position.x + 400, y: -node.position.y + 100, zoom: 1.4 },
      { duration: 500 }
    );
  }, [id, getNode, setViewport]);

  const handleBodyMouseDown = useCallback((e: React.MouseEvent) => {
    e.stopPropagation();
  }, []);

  // Derived payment equation values
  const totalPayment = data.debtMinPayment + data.snowballBefore;

  return (
    <div className={clsx(
      "w-72 shadow-xl rounded-xl border-2 transition-all duration-200 relative",
      isGold ? "border-yellow-500 shadow-yellow-900/20 ring-4 ring-yellow-500/20 bg-white dark:bg-neutral-800" :
      data.remainingCount === 0 ? "border-green-500 bg-green-50 dark:bg-green-900/20" :
      data.isDangerous ? "border-red-400 bg-white dark:bg-neutral-800" : "border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800"
    )}>

      {/* Best Path Badge */}
      {isGold && (
        <div className="absolute -top-4 -right-3 bg-yellow-500 text-white px-3 py-1 rounded-full text-xs font-bold shadow-sm flex items-center gap-1 z-50">
          <Trophy size={12} fill="white" /> BEST PATH
        </div>
      )}

      <Handle type="target" position={Position.Top} isConnectable={isConnectable} className="bg-neutral-400 dark:bg-neutral-600" />

      {/* Header — drag handle */}
      <div
        className={clsx(
          "p-3 border-b flex justify-between items-center rounded-t-xl cursor-grab active:cursor-grabbing select-none",
          isGold ? "bg-yellow-50 text-yellow-900 dark:bg-yellow-900/30 dark:text-yellow-400 dark:border-yellow-700/30" :
          data.isDangerous ? "bg-red-50 text-red-800 dark:bg-red-900/30 dark:text-red-400 dark:border-red-700/30" :
          "bg-neutral-50 text-neutral-700 dark:bg-neutral-900 dark:text-neutral-300 dark:border-neutral-700",
          data.remainingCount === 0 && "bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-400"
        )}
      >
        <span className="font-bold flex items-center gap-2">
          <GripVertical size={14} className="opacity-40" />
          {data.remainingCount === 0 ? <CheckCircle2 size={16} /> : null}
          {data.debtPaid === 'ROOT' ? 'Start' : data.debtName}
        </span>
        {data.isDangerous && <AlertTriangle size={16} className="text-red-500 dark:text-red-400" />}
      </div>

      {/* Extra debts paid off in same period */}
      {data.extraDebtsPayedOff && data.extraDebtsPayedOff.length > 0 && (
        <div className="border-b border-neutral-200 dark:border-neutral-700">
          {data.extraDebtsPayedOff.map((extra, i) => (
            <div
              key={i}
              className={clsx(
                "px-3 py-1.5 flex items-center gap-2 text-xs font-semibold",
                isGold
                  ? "bg-yellow-50/70 text-yellow-800 dark:bg-yellow-900/20 dark:text-yellow-500"
                  : "bg-green-50/70 text-green-700 dark:bg-green-900/20 dark:text-green-400"
              )}
            >
              <CheckCircle2 size={12} />
              {extra.name} <span className="opacity-60 font-normal">(also paid off)</span>
            </div>
          ))}
        </div>
      )}

      {/* Body — click zooms in */}
      <div
        className="p-4 space-y-3 text-sm text-neutral-600 dark:text-neutral-400 cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-700/40 transition-colors"
        onClick={handleBodyClick}
        onMouseDown={handleBodyMouseDown}
      >
        {/* Payment Equation — only on non-root nodes */}
        {data.debtPaid !== 'ROOT' && (
          <div className={clsx(
            "rounded-lg p-2.5 text-xs",
            isGold
              ? "bg-yellow-50 dark:bg-yellow-900/20 border border-yellow-200 dark:border-yellow-800/40"
              : "bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700"
          )}>
            <div className={clsx(
              "text-center font-semibold mb-1.5 tracking-wide uppercase",
              isGold ? "text-yellow-700 dark:text-yellow-500" : "text-neutral-500 dark:text-neutral-400"
            )}>
              Monthly Payment
            </div>

            {/* Main debt equation: minPay + snowball = total */}
            <div className="flex items-center justify-center gap-1.5 flex-wrap">
              <span className={clsx(
                "inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono font-bold text-xs",
                isGold
                  ? "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300"
                  : "bg-neutral-200 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200"
              )}>
                <DollarSign size={10} />{data.debtMinPayment}
              </span>
              <span className="text-neutral-400 dark:text-neutral-500 font-bold">+</span>
              <span className={clsx(
                "inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono font-bold text-xs",
                "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300"
              )}>
                <DollarSign size={10} />{data.snowballBefore}
              </span>
              <span className="text-neutral-400 dark:text-neutral-500 font-bold">=</span>
              <span className={clsx(
                "inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-mono font-bold text-xs shadow-sm",
                isGold
                  ? "bg-yellow-500 text-white dark:bg-yellow-600"
                  : "bg-neutral-700 text-white dark:bg-neutral-600"
              )}>
                <DollarSign size={10} />{totalPayment}
              </span>
            </div>
            <div className="flex justify-center gap-4 mt-1.5">
              <span className={clsx("text-xs", isGold ? "text-yellow-600 dark:text-yellow-500" : "text-neutral-400 dark:text-neutral-500")}>Min Pay</span>
              <span className="text-yellow-600 dark:text-yellow-500 text-xs">Snowball</span>
              <span className={clsx("text-xs font-semibold", isGold ? "text-yellow-700 dark:text-yellow-400" : "text-neutral-600 dark:text-neutral-300")}>Total</span>
            </div>

            {/* Extra debts paid off same month — one equation each */}
            {data.extraDebtsPayedOff && data.extraDebtsPayedOff.length > 0 && data.extraDebtsPayedOff.map((extra, i) => (
              <div key={i} className={clsx(
                "mt-2 pt-2 border-t",
                isGold ? "border-yellow-200 dark:border-yellow-800/40" : "border-neutral-200 dark:border-neutral-700"
              )}>
                <div className={clsx(
                  "text-center font-semibold mb-1 tracking-wide",
                  isGold ? "text-yellow-600 dark:text-yellow-500" : "text-neutral-400 dark:text-neutral-500"
                )}>
                  {extra.name}
                </div>
                <div className="flex items-center justify-center gap-1.5 flex-wrap">
                  <span className={clsx(
                    "inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-mono font-bold text-xs",
                    isGold
                      ? "bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-300"
                      : "bg-neutral-200 text-neutral-700 dark:bg-neutral-700 dark:text-neutral-200"
                  )}>
                    <DollarSign size={10} />{extra.minPayment}
                  </span>
                  <span className={clsx(
                    "text-xs font-normal opacity-60",
                    isGold ? "text-yellow-700 dark:text-yellow-500" : "text-neutral-500 dark:text-neutral-400"
                  )}>
                    → added to snowball
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Duration */}
        {data.debtPaid !== 'ROOT' && (
          <div className="flex justify-between items-center">
            <span className="flex items-center gap-2"><Clock size={14} /> Duration:</span>
            <span className="font-mono font-medium text-neutral-900 dark:text-neutral-100">{data.monthsTaken} months</span>
          </div>
        )}

        {/* Total Time */}
        <div className="flex justify-between items-center">
          <span className="flex items-center gap-2 text-yellow-600 dark:text-yellow-500"><Clock size={14} /> Total Time:</span>
          <span className="font-mono font-bold text-yellow-700 dark:text-yellow-400">{data.totalMonths} months</span>
        </div>

        {/* New Snowball */}
        <div className="flex justify-between items-center pt-2 border-t border-neutral-100 dark:border-neutral-700">
          <span className="flex items-center gap-2"><DollarSign size={14} /> New Snowball:</span>
          <span className="font-mono font-bold text-yellow-600 dark:text-yellow-500">+${data.newSnowball}</span>
        </div>
      </div>

      {/* Footer */}
      {data.remainingCount > 0 && (
        <button
          onClick={data.onExpand}
          onMouseDown={(e) => e.stopPropagation()}
          className={clsx(
            "w-full py-2 text-xs font-semibold uppercase tracking-wider rounded-b-xl border-t transition-colors",
            isGold ? "bg-yellow-50 text-yellow-700 hover:bg-yellow-100 dark:bg-yellow-900/30 dark:text-yellow-400 dark:hover:bg-yellow-900/50" :
            "text-neutral-500 hover:bg-neutral-100 hover:text-yellow-600 dark:text-neutral-400 dark:hover:bg-neutral-700 dark:hover:text-yellow-500"
          )}
        >
          {data.isExpanded ? "Collapse Choices" : "Show Next Choices"}
        </button>
      )}

      <Handle type="source" position={Position.Bottom} isConnectable={isConnectable} className="bg-neutral-400 dark:bg-neutral-600" />
    </div>
  );
};

export default memo(CustomNode);