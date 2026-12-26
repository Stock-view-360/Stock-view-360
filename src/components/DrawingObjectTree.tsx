import React from 'react';
import { Bell, BellOff, Eye, EyeOff, Layers, Lock, Trash2, Unlock, X } from 'lucide-react';
import type { ChartDrawing } from '../types/chartTools.ts';
import { BREAKOUT_ALERT_TOOLS, getDrawingDisplayName } from '../utils/advancedDrawings.ts';

interface DrawingObjectTreeProps {
  drawings: ChartDrawing[];
  selectedId: string | null;
  darkTerminal: boolean;
  onSelect: (id: string) => void;
  onToggleHide: (id: string) => void;
  onToggleLock: (id: string) => void;
  onToggleAlert: (id: string) => void;
  onDelete: (id: string) => void;
  onClose: () => void;
}

/**
 * Compact TradingView-style Object Tree / Layer manager for chart drawings:
 * Show/Hide, Lock/Unlock, Trendline Breakout Alert toggle, and Delete.
 */
export const DrawingObjectTree: React.FC<DrawingObjectTreeProps> = ({
  drawings,
  selectedId,
  darkTerminal,
  onSelect,
  onToggleHide,
  onToggleLock,
  onToggleAlert,
  onDelete,
  onClose,
}) => {
  return (
    <div
      className={`absolute top-12 end-2 z-40 w-64 max-h-72 rounded-xl border shadow-2xl overflow-hidden flex flex-col ${
        darkTerminal
          ? 'bg-[#151922]/98 border-[#2B3139] text-slate-100'
          : 'bg-white/98 border-slate-200 text-slate-900'
      }`}
    >
      <div className="px-3 py-2 border-b border-slate-500/20 flex items-center justify-between">
        <span className="inline-flex items-center gap-1.5 text-xs font-extrabold">
          <Layers className="w-3.5 h-3.5 text-blue-500" />
          Object Tree ({drawings.length})
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close object tree"
          className="p-0.5 rounded-md hover:bg-slate-500/20"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-1.5 space-y-1">
        {drawings.length === 0 ? (
          <div className="text-[11px] text-slate-400 text-center py-5">
            No drawings yet on this chart.
          </div>
        ) : (
          drawings.map((dr) => {
            const active = dr.id === selectedId;
            const canAlert = BREAKOUT_ALERT_TOOLS.has(dr.tool);
            return (
              <div
                key={dr.id}
                className={`rounded-lg px-2 py-1.5 flex items-center gap-1.5 text-[11px] border transition-colors ${
                  active
                    ? 'border-blue-500/60 bg-blue-500/15'
                    : 'border-transparent hover:bg-slate-500/10'
                }`}
              >
                <button
                  type="button"
                  onClick={() => onSelect(dr.id)}
                  className="flex items-center gap-1.5 flex-1 min-w-0 text-start"
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: dr.color, opacity: dr.hidden ? 0.35 : 1 }}
                  />
                  <span className={`truncate font-semibold ${dr.hidden ? 'line-through opacity-55' : ''}`}>
                    {dr.text ? dr.text : getDrawingDisplayName(dr.tool)}
                  </span>
                </button>

                {canAlert && (
                  <button
                    type="button"
                    onClick={() => onToggleAlert(dr.id)}
                    title={dr.alertOnCross ? 'Disable cross alert' : 'Alert when price crosses'}
                    className={`p-1 rounded-md hover:bg-slate-500/20 ${
                      dr.alertOnCross ? 'text-amber-400' : 'opacity-50'
                    }`}
                  >
                    {dr.alertOnCross ? <Bell className="w-3 h-3" /> : <BellOff className="w-3 h-3" />}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onToggleHide(dr.id)}
                  title={dr.hidden ? 'Show drawing' : 'Hide drawing'}
                  className="p-1 rounded-md hover:bg-slate-500/20 opacity-80"
                >
                  {dr.hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                </button>

                <button
                  type="button"
                  onClick={() => onToggleLock(dr.id)}
                  title={dr.locked ? 'Unlock drawing' : 'Lock drawing'}
                  className={`p-1 rounded-md hover:bg-slate-500/20 ${
                    dr.locked ? 'text-blue-400' : 'opacity-70'
                  }`}
                >
                  {dr.locked ? <Lock className="w-3 h-3" /> : <Unlock className="w-3 h-3" />}
                </button>

                <button
                  type="button"
                  onClick={() => onDelete(dr.id)}
                  title="Delete drawing"
                  className="p-1 rounded-md hover:bg-red-500/20 text-red-400"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
