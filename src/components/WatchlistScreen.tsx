import React, { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, FolderPlus, Plus, Search, Star, StickyNote, Trash2 } from 'lucide-react';
import { useTrading } from '../context/TradingContext.tsx';
import { useLanguage } from '../context/LanguageContext.tsx';
import type { MarketAsset, MarketId } from '../types/market.ts';
import {
  formatNativeAssetPrice,
  formatSignedPercent,
  translateMarketName,
} from '../utils/formatters.ts';
import {
  createWatchlistFolder,
  loadWatchlistFolders,
  saveWatchlistFolders,
  toggleAssetInFolder,
  type WatchlistFolder,
} from '../utils/watchlistFolders.ts';
import { loadAssetNotes, type AssetNotesMap } from '../utils/assetNotes.ts';
import type { AppScreen } from './HomeDashboard.tsx';

interface WatchlistScreenProps {
  onNavigate: (screen: AppScreen) => void;
  onSelectAsset: (asset: MarketAsset) => void;
}

export const WatchlistScreen: React.FC<WatchlistScreenProps> = ({
  onSelectAsset,
}) => {
  const { watchlist, allAssetsMap, toggleWatchlist, isInWatchlist } = useTrading();
  const { t, language } = useLanguage();
  const isHindi = language === 'hi';
  const [filterMarket, setFilterMarket] = useState<'all' | MarketId>('all');
  const [folders, setFolders] = useState<WatchlistFolder[]>(() => loadWatchlistFolders());
  const [activeFolderId, setActiveFolderId] = useState<'all' | string>('all');
  const [addingFolder, setAddingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [showAddPanel, setShowAddPanel] = useState(false);
  const [addSearch, setAddSearch] = useState('');
  const [assetNotes, setAssetNotes] = useState<AssetNotesMap>(() => loadAssetNotes());

  React.useEffect(() => {
    saveWatchlistFolders(folders);
  }, [folders]);

  React.useEffect(() => {
    const syncNotes = () => setAssetNotes(loadAssetNotes());
    window.addEventListener('sv360:asset-notes-updated', syncNotes);
    window.addEventListener('sv360:user-signed-out', syncNotes);
    return () => {
      window.removeEventListener('sv360:asset-notes-updated', syncNotes);
      window.removeEventListener('sv360:user-signed-out', syncNotes);
    };
  }, []);

  const activeFolder = useMemo(
    () => (activeFolderId === 'all' ? null : folders.find((f) => f.id === activeFolderId) ?? null),
    [activeFolderId, folders]
  );

  const filteredWatchlist = useMemo(() => {
    return watchlist.filter((w) => {
      if (filterMarket !== 'all' && w.market !== filterMarket) return false;
      if (activeFolder && !activeFolder.assetIds.includes(w.assetId)) return false;
      return true;
    });
  }, [watchlist, filterMarket, activeFolder]);

  const availableToAdd = useMemo(() => {
    const q = addSearch.trim().toLowerCase();
    return Array.from(allAssetsMap.values()).filter((asset) => {
      if (!q) return true;
      return (
        asset.symbol.toLowerCase().includes(q) ||
        asset.name.toLowerCase().includes(q) ||
        asset.market.toLowerCase().includes(q)
      );
    });
  }, [allAssetsMap, addSearch]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{t('watchlistTitle')}</h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{t('watchlistSub')}</p>
        </div>

        <button
          type="button"
          onClick={() => setShowAddPanel((v) => !v)}
          className="min-h-[44px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          {showAddPanel ? t('doneAdding') : t('addInstruments')}
        </button>
      </div>

      {/* Inline Add Instruments Panel */}
      {showAddPanel && (
        <div className="rounded-2xl border border-blue-200 bg-blue-50/50 p-4 space-y-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute start-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={addSearch}
              onChange={(e) => setAddSearch(e.target.value)}
              placeholder={t('searchToPin')}
              className="w-full h-11 ps-10 pe-4 rounded-xl border border-slate-200 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>

          <div className="max-h-64 overflow-y-auto divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white">
            {availableToAdd.slice(0, 20).map((asset) => {
              const saved = isInWatchlist(asset.assetId);
              return (
                <div key={asset.assetId} className="px-4 py-2.5 flex items-center justify-between gap-3">
                  <div>
                    <div className="text-sm font-bold text-slate-900">
                      <span dir="ltr">{asset.symbol}</span>{' '}
                      <span className="text-xs font-normal text-slate-500">
                        · {translateMarketName(t, asset.market)} ({asset.exchange})
                      </span>
                    </div>
                    <div className="text-xs text-slate-500">{asset.name}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void toggleWatchlist(asset)}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap ${
                      saved
                        ? 'border-amber-300 bg-amber-50 text-amber-700'
                        : 'border-slate-200 bg-white text-blue-700 hover:bg-blue-50'
                    }`}
                  >
                    {saved ? t('savedStar') : t('addBtn')}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Custom Watchlist Folders */}
      <div className="flex flex-wrap items-center gap-1.5">
        <button
          type="button"
          onClick={() => setActiveFolderId('all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
            activeFolderId === 'all'
              ? 'bg-slate-900 border-slate-900 text-white'
              : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
          }`}
        >
          {isHindi ? 'सभी फ़ोल्डर' : 'All Lists'}
        </button>
        {folders.map((folder) => {
          const active = activeFolderId === folder.id;
          return (
            <button
              key={folder.id}
              type="button"
              onClick={() => setActiveFolderId(folder.id)}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
                active
                  ? 'bg-indigo-600 border-indigo-600 text-white'
                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
              }`}
            >
              {folder.name} ({folder.assetIds.length})
            </button>
          );
        })}
        {addingFolder ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!newFolderName.trim()) {
                setAddingFolder(false);
                return;
              }
              setFolders((prev) => createWatchlistFolder(prev, newFolderName));
              setNewFolderName('');
              setAddingFolder(false);
            }}
            className="inline-flex items-center gap-1"
          >
            <input
              type="text"
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder={isHindi ? 'फ़ोल्डर नाम…' : 'Folder name…'}
              maxLength={24}
              autoFocus
              className="h-8 w-32 px-2.5 rounded-lg border border-indigo-300 bg-white text-xs text-slate-900"
            />
            <button
              type="submit"
              className="h-8 px-2.5 rounded-lg bg-indigo-600 text-white text-xs font-bold"
            >
              {isHindi ? 'जोड़ें' : 'Add'}
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setAddingFolder(true)}
            className="px-2.5 py-1.5 rounded-lg border border-dashed border-slate-300 text-xs font-bold text-slate-600 hover:border-indigo-400 hover:text-indigo-700 inline-flex items-center gap-1"
          >
            <FolderPlus className="w-3.5 h-3.5" />
            <span>{isHindi ? 'नई लिस्ट' : 'New List'}</span>
          </button>
        )}
      </div>

      {/* Filter Tabs */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {(['all', 'india', 'us', 'forex', 'bitcoin', 'crypto'] as const).map((m) => (
          <button
            key={m}
            type="button"
            onClick={() => setFilterMarket(m)}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-colors whitespace-nowrap shrink-0 ${
              filterMarket === m
                ? 'bg-blue-600 text-white'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
          >
            {m === 'all' ? `${t('allMarkets')} (${watchlist.length})` : translateMarketName(t, m)}
          </button>
        ))}
      </div>

      {/* Watchlist Items */}
      {filteredWatchlist.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center space-y-3">
          <Star className="w-8 h-8 text-slate-300 mx-auto" />
          <h2 className="text-base font-bold text-slate-900">{t('noSavedWatchlist')}</h2>
          <p className="text-xs sm:text-sm text-slate-500 max-w-md mx-auto">
            {t('noSavedWatchlistSub')}
          </p>
        </div>
      ) : (
        <div className="rounded-2xl border border-slate-200 bg-white divide-y divide-slate-100 overflow-hidden">
          {filteredWatchlist.map((item) => {
            const live = allAssetsMap.get(item.assetId);
            const isSimulatedIndex = item.assetId.startsWith('india_INDEX_');
            const fallbackAsset: MarketAsset = live || {
              assetId: item.assetId,
              symbol: item.symbol,
              name: item.name,
              market: item.market,
              exchange: item.market === 'india' ? 'NSE' : item.market === 'us' ? 'NASDAQ' : 'Spot',
              sectorOrCategory: isSimulatedIndex ? 'Simulated Index' : 'Watchlist',
              nativeCurrency: item.market === 'india' ? 'INR' : item.market === 'forex' ? 'FX' : 'USD',
              priceNative: 0,
              priceInr: 0,
              changeValue: 0,
              changePercent: 0,
              dayHigh: 0,
              dayLow: 0,
              prevClose: 0,
              volumeLabel: '',
              marketCapLabel: '',
              lotOrUnitLabel: isSimulatedIndex ? 'Index Units (Simulated)' : 'Units',
              quotePending: true,
              dataSource: 'live',
              isSimulatedIndex,
            };
            const isUp = (live?.changePercent ?? 0) >= 0;

            return (
              <div
                key={item.assetId}
                className="p-4 hover:bg-slate-50 transition-colors flex flex-wrap items-center justify-between gap-3"
              >
                <button
                  type="button"
                  onClick={() => onSelectAsset(fallbackAsset)}
                  className="flex-1 min-w-[180px] text-start"
                >
                  <div className="flex items-center gap-2">
                    <span className="text-base font-bold text-slate-900" dir="ltr">
                      {item.symbol}
                    </span>
                    <span className="text-xs text-slate-500">
                      · {translateMarketName(t, item.market)}
                    </span>
                  </div>
                  <div className="text-xs text-slate-500 mt-0.5">{item.name}</div>
                  {assetNotes[item.assetId]?.note && (
                    <div className="mt-1 inline-flex items-center gap-1 max-w-full text-[11px] text-amber-800 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md truncate">
                      <StickyNote className="w-3 h-3 shrink-0 text-amber-600" />
                      <span className="truncate">{assetNotes[item.assetId].note}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center gap-1 mt-1.5">
                    {folders.slice(0, 6).map((f) => {
                      const inFolder = f.assetIds.includes(item.assetId);
                      return (
                        <button
                          key={f.id}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setFolders((prev) => toggleAssetInFolder(prev, f.id, item.assetId));
                          }}
                          className={`px-2 py-0.5 rounded text-[10px] font-bold border transition-colors ${
                            inFolder
                              ? 'bg-indigo-50 border-indigo-300 text-indigo-700'
                              : 'bg-white border-slate-200 text-slate-400 hover:text-slate-700'
                          }`}
                        >
                          {inFolder ? '✓ ' : '+ '}
                          {f.name}
                        </button>
                      );
                    })}
                  </div>
                </button>

                <div className="flex items-center gap-3">
                  {live && !live.quotePending && live.priceNative > 0 ? (
                    <button
                      type="button"
                      onClick={() => onSelectAsset(live)}
                      className="text-end font-mono tabular-nums"
                      dir="ltr"
                    >
                      <div className="text-sm sm:text-base font-bold text-slate-900">
                        {formatNativeAssetPrice(live)}
                      </div>
                      <div
                        className={`inline-flex items-center justify-end gap-0.5 text-xs font-semibold ${
                          isUp ? 'text-emerald-600' : 'text-red-600'
                        }`}
                      >
                        {isUp ? (
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        ) : (
                          <ArrowDownRight className="w-3.5 h-3.5" />
                        )}
                        {formatSignedPercent(live.changePercent)}
                      </div>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onSelectAsset(fallbackAsset)}
                      className="text-xs font-semibold text-blue-700 hover:underline"
                    >
                      {t('openQuote')}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (live) void toggleWatchlist(live);
                      else {
                        void toggleWatchlist({
                          assetId: item.assetId,
                          symbol: item.symbol,
                          name: item.name,
                          market: item.market,
                          exchange: '',
                          sectorOrCategory: '',
                          nativeCurrency: 'INR',
                          priceNative: 1,
                          priceInr: 1,
                          changeValue: 0,
                          changePercent: 0,
                          dayHigh: 1,
                          dayLow: 1,
                          prevClose: 1,
                          volumeLabel: '',
                          marketCapLabel: '',
                          lotOrUnitLabel: '',
                          dataSource: 'demo',
                        });
                      }
                    }}
                    aria-label={t('inWatchlist')}
                    className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 bg-white text-slate-500 hover:text-red-600 hover:border-red-200 flex items-center justify-center transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
