import type { ChartPoint, ChartTimeframe, MarketAsset, MarketId, MarketIndex } from '../types/market.ts';

export const DEFAULT_USD_INR_RATE = 84.85;

export const DEMO_INDIA_INDICES: MarketIndex[] = [
  {
    indexId: 'india_index_NIFTY50',
    assetId: 'india_INDEX_NIFTY50',
    symbol: 'NIFTY50',
    name: 'NIFTY 50',
    exchange: 'NSE',
    value: 24619.00,
    pointsChange: 142.35,
    changePercent: 0.58,
    dayHigh: 24685.40,
    dayLow: 24452.10,
    prevClose: 24476.65,
    dataSource: 'demo',
    quoteStatus: 'demo',
    isSimulatedIndex: true,
  },
  {
    indexId: 'india_index_SENSEX',
    assetId: 'india_INDEX_SENSEX',
    symbol: 'SENSEX',
    name: 'SENSEX',
    exchange: 'BSE',
    value: 81526.14,
    pointsChange: -108.45,
    changePercent: -0.13,
    dayHigh: 81740.80,
    dayLow: 81395.20,
    prevClose: 81634.59,
    dataSource: 'demo',
    quoteStatus: 'demo',
    isSimulatedIndex: true,
  },
  {
    indexId: 'india_index_NIFTY100',
    assetId: 'india_INDEX_NIFTY100',
    symbol: 'NIFTY100',
    name: 'NIFTY 100',
    exchange: 'NSE',
    value: 25642.80,
    pointsChange: 164.20,
    changePercent: 0.64,
    dayHigh: 25710.00,
    dayLow: 25460.50,
    prevClose: 25478.60,
    dataSource: 'demo',
    quoteStatus: 'demo',
    isSimulatedIndex: true,
  },
  {
    indexId: 'india_index_NIFTY500',
    assetId: 'india_INDEX_NIFTY500',
    symbol: 'NIFTY500',
    name: 'NIFTY 500',
    exchange: 'NSE',
    value: 23184.45,
    pointsChange: -46.85,
    changePercent: -0.20,
    dayHigh: 23275.00,
    dayLow: 23110.20,
    prevClose: 23231.30,
    dataSource: 'demo',
    quoteStatus: 'demo',
    isSimulatedIndex: true,
  },
];

export const DEMO_US_INDICES: MarketIndex[] = [
  {
    indexId: 'us_index_NASDAQ',
    assetId: 'us_INDEX_NASDAQ',
    symbol: 'NASDAQ',
    name: 'NASDAQ Composite',
    market: 'us',
    nativeCurrency: 'USD',
    exchange: 'NASDAQ',
    value: 19622.40,
    pointsChange: 184.60,
    changePercent: 0.95,
    dayHigh: 19690.10,
    dayLow: 19450.25,
    prevClose: 19437.80,
    dataSource: 'demo',
    quoteStatus: 'demo',
    isSimulatedIndex: true,
  },
  {
    indexId: 'us_index_SP500',
    assetId: 'us_INDEX_SP500',
    symbol: 'SP500',
    name: 'S&P 500',
    market: 'us',
    nativeCurrency: 'USD',
    exchange: 'S&P',
    value: 6042.15,
    pointsChange: 28.40,
    changePercent: 0.47,
    dayHigh: 6058.80,
    dayLow: 6012.30,
    prevClose: 6013.75,
    dataSource: 'demo',
    quoteStatus: 'demo',
    isSimulatedIndex: true,
  },
  {
    indexId: 'us_index_DOWJONES',
    assetId: 'us_INDEX_DOWJONES',
    symbol: 'DOWJONES',
    name: 'DOW JONES',
    market: 'us',
    nativeCurrency: 'USD',
    exchange: 'NYSE',
    value: 43812.65,
    pointsChange: -94.20,
    changePercent: -0.21,
    dayHigh: 43940.00,
    dayLow: 43710.40,
    prevClose: 43906.85,
    dataSource: 'demo',
    quoteStatus: 'demo',
    isSimulatedIndex: true,
  },
];

function makeIndiaStock(
  symbol: string,
  name: string,
  exchange: 'NSE' | 'BSE',
  sectorOrCategory: string,
  price: number,
  changePct: number,
  volumeLabel: string,
  marketCapLabel: string
): MarketAsset {
  const cleanSym = symbol.replace(/[^a-zA-Z0-9]/g, '_');
  const prevClose = Number((price / (1 + changePct / 100)).toFixed(2));
  const changeValue = Number((price - prevClose).toFixed(2));
  return {
    assetId: `india_${cleanSym}_${exchange}`,
    symbol,
    name,
    market: 'india',
    exchange,
    sectorOrCategory,
    nativeCurrency: 'INR',
    priceNative: price,
    priceInr: price,
    changeValue,
    changePercent: changePct,
    dayHigh: Number((Math.max(price, prevClose) * 1.012).toFixed(2)),
    dayLow: Number((Math.min(price, prevClose) * 0.989).toFixed(2)),
    prevClose,
    volumeLabel,
    marketCapLabel,
    week52High: Number((price * 1.18).toFixed(2)),
    week52Low: Number((price * 0.74).toFixed(2)),
    lotOrUnitLabel: 'Shares',
    dataSource: 'demo',
  };
}

export const DEMO_INDIA_STOCKS: MarketAsset[] = [
  makeIndiaStock('RELIANCE', 'Reliance Industries Ltd', 'NSE', 'Energy & Infra', 1284.50, 1.45, '7.42M', '₹17.38L Cr'),
  makeIndiaStock('TCS', 'Tata Consultancy Services Ltd', 'NSE', 'IT & Tech', 4186.25, 1.31, '1.88M', '₹15.14L Cr'),
  makeIndiaStock('HDFCBANK', 'HDFC Bank Ltd', 'NSE', 'Banking & Finance', 1812.80, -0.53, '9.15M', '₹13.84L Cr'),
  makeIndiaStock('BHARTIARTL', 'Bharti Airtel Ltd', 'NSE', 'Telecom & Media', 1648.90, 1.36, '3.92M', '₹9.41L Cr'),
  makeIndiaStock('ICICIBANK', 'ICICI Bank Ltd', 'NSE', 'Banking & Finance', 1326.40, 1.08, '8.04M', '₹9.36L Cr'),
  makeIndiaStock('INFY', 'Infosys Ltd', 'NSE', 'IT & Tech', 1942.60, 1.40, '4.63M', '₹8.06L Cr'),
  makeIndiaStock('SBIN', 'State Bank of India', 'NSE', 'Banking & Finance', 848.75, -0.74, '11.2M', '₹7.57L Cr'),
  makeIndiaStock('ITC', 'ITC Ltd', 'NSE', 'FMCG & Consumer', 472.30, 0.82, '10.6M', '₹5.91L Cr'),
  makeIndiaStock('LT', 'Larsen & Toubro Ltd', 'NSE', 'Energy & Infra', 3842.10, 1.15, '1.95M', '₹5.28L Cr'),
  makeIndiaStock('HINDUNILVR', 'Hindustan Unilever Ltd', 'NSE', 'FMCG & Consumer', 2418.40, -0.42, '1.44M', '₹5.68L Cr'),
  makeIndiaStock('AXISBANK', 'Axis Bank Ltd', 'NSE', 'Banking & Finance', 1154.60, 0.94, '6.31M', '₹3.57L Cr'),
  makeIndiaStock('KOTAKBANK', 'Kotak Mahindra Bank Ltd', 'NSE', 'Banking & Finance', 1788.20, 0.45, '3.18M', '₹3.55L Cr'),
  makeIndiaStock('BAJFINANCE', 'Bajaj Finance Ltd', 'NSE', 'Banking & Finance', 6945.00, 1.88, '940K', '₹4.30L Cr'),
  makeIndiaStock('TATAMOTORS', 'Tata Motors Ltd', 'NSE', 'Auto & EV', 792.40, -1.24, '12.4M', '₹2.92L Cr'),
  makeIndiaStock('MARUTI', 'Maruti Suzuki India Ltd', 'NSE', 'Auto & EV', 11345.00, 1.06, '410K', '₹3.56L Cr'),
  makeIndiaStock('M&M', 'Mahindra & Mahindra Ltd', 'NSE', 'Auto & EV', 3064.50, 1.72, '2.25M', '₹3.81L Cr'),
  makeIndiaStock('SUNPHARMA', 'Sun Pharmaceutical Industries', 'NSE', 'Pharma & Healthcare', 1832.15, -0.62, '1.78M', '₹4.39L Cr'),
  makeIndiaStock('CIPLA', 'Cipla Ltd', 'NSE', 'Pharma & Healthcare', 1488.90, 0.68, '1.31M', '₹1.20L Cr'),
  makeIndiaStock('DRREDDY', 'Dr. Reddys Laboratories Ltd', 'NSE', 'Pharma & Healthcare', 1246.30, 0.51, '1.65M', '₹1.04L Cr'),
  makeIndiaStock('WIPRO', 'Wipro Ltd', 'NSE', 'IT & Tech', 298.60, 1.42, '6.80M', '₹3.12L Cr'),
  makeIndiaStock('HCLTECH', 'HCL Technologies Ltd', 'NSE', 'IT & Tech', 1924.80, 1.19, '2.10M', '₹5.22L Cr'),
  makeIndiaStock('TECHM', 'Tech Mahindra Ltd', 'NSE', 'IT & Tech', 1756.40, -0.38, '1.52M', '₹1.71L Cr'),
  makeIndiaStock('TATASTEEL', 'Tata Steel Ltd', 'NSE', 'Metals & Materials', 146.85, -0.92, '24.5M', '₹1.83L Cr'),
  makeIndiaStock('JSWSTEEL', 'JSW Steel Ltd', 'NSE', 'Metals & Materials', 984.20, 0.74, '2.14M', '₹2.40L Cr'),
  makeIndiaStock('NTPC', 'NTPC Ltd', 'NSE', 'Energy & Infra', 362.40, 0.89, '11.8M', '₹3.51L Cr'),
  makeIndiaStock('POWERGRID', 'Power Grid Corporation of India', 'NSE', 'Energy & Infra', 324.15, 0.62, '9.40M', '₹3.01L Cr'),
  makeIndiaStock('ADANIPORTS', 'Adani Ports and SEZ Ltd', 'NSE', 'Energy & Infra', 1248.60, 1.54, '3.12M', '₹2.70L Cr'),
  makeIndiaStock('TITAN', 'Titan Company Ltd', 'NSE', 'FMCG & Consumer', 3482.00, 0.91, '1.08M', '₹3.09L Cr'),
  makeIndiaStock('ASIANPAINT', 'Asian Paints Ltd', 'NSE', 'FMCG & Consumer', 2410.75, -1.15, '1.64M', '₹2.31L Cr'),
  makeIndiaStock('ZOMATO', 'Zomato Ltd', 'NSE', 'Consumer Tech', 284.30, 2.34, '34.2M', '₹2.51L Cr'),
  // Remaining Nifty 50 & major NSE/BSE listed companies
  makeIndiaStock('ADANIENT', 'Adani Enterprises Ltd', 'NSE', 'Energy & Infra', 2412.60, 1.18, '2.84M', '₹2.78L Cr'),
  makeIndiaStock('APOLLOHOSP', 'Apollo Hospitals Enterprise', 'NSE', 'Pharma & Healthcare', 6845.20, 0.92, '420K', '₹98.4K Cr'),
  makeIndiaStock('BAJAJ-AUTO', 'Bajaj Auto Ltd', 'NSE', 'Auto & EV', 8920.50, 0.76, '610K', '₹2.49L Cr'),
  makeIndiaStock('BAJAJFINSV', 'Bajaj Finserv Ltd', 'NSE', 'Banking & Finance', 1642.80, 1.04, '1.92M', '₹2.62L Cr'),
  makeIndiaStock('BEL', 'Bharat Electronics Ltd', 'NSE', 'Defence & PSU', 298.40, 2.12, '18.5M', '₹2.18L Cr'),
  makeIndiaStock('BPCL', 'Bharat Petroleum Corp Ltd', 'NSE', 'Energy & Infra', 294.75, -0.45, '8.20M', '₹1.28L Cr'),
  makeIndiaStock('BRITANNIA', 'Britannia Industries Ltd', 'NSE', 'FMCG & Consumer', 4912.30, 0.38, '340K', '₹1.18L Cr'),
  makeIndiaStock('COALINDIA', 'Coal India Ltd', 'NSE', 'Metals & Materials', 402.85, 0.64, '7.45M', '₹2.48L Cr'),
  makeIndiaStock('EICHERMOT', 'Eicher Motors Ltd', 'NSE', 'Auto & EV', 4892.00, 1.21, '540K', '₹1.34L Cr'),
  makeIndiaStock('GRASIM', 'Grasim Industries Ltd', 'NSE', 'Metals & Materials', 2584.40, 0.57, '720K', '₹1.75L Cr'),
  makeIndiaStock('HAL', 'Hindustan Aeronautics Ltd', 'NSE', 'Defence & PSU', 4285.90, 1.84, '2.15M', '₹2.86L Cr'),
  makeIndiaStock('HDFCLIFE', 'HDFC Life Insurance Co Ltd', 'NSE', 'Banking & Finance', 628.40, -0.32, '3.40M', '₹1.35L Cr'),
  makeIndiaStock('HEROMOTOCO', 'Hero MotoCorp Ltd', 'NSE', 'Auto & EV', 4412.60, 0.68, '680K', '₹88.2K Cr'),
  makeIndiaStock('HINDALCO', 'Hindalco Industries Ltd', 'NSE', 'Metals & Materials', 632.80, -0.88, '5.62M', '₹1.42L Cr'),
  makeIndiaStock('INDUSINDBK', 'IndusInd Bank Ltd', 'NSE', 'Banking & Finance', 984.20, -1.14, '6.18M', '₹76.7K Cr'),
  makeIndiaStock('IRCTC', 'IRCTC Ltd', 'NSE', 'Consumer Tech', 814.50, 0.96, '2.95M', '₹65.1K Cr'),
  makeIndiaStock('JIOFIN', 'Jio Financial Services Ltd', 'NSE', 'Banking & Finance', 312.65, 1.48, '14.2M', '₹1.98L Cr'),
  makeIndiaStock('LTIM', 'LTIMindtree Ltd', 'NSE', 'IT & Tech', 5812.40, 0.85, '490K', '₹1.72L Cr'),
  makeIndiaStock('NESTLEIND', 'Nestle India Ltd', 'NSE', 'FMCG & Consumer', 2248.90, 0.41, '820K', '₹2.17L Cr'),
  makeIndiaStock('ONGC', 'Oil & Natural Gas Corp Ltd', 'NSE', 'Energy & Infra', 256.30, -0.62, '16.4M', '₹3.22L Cr'),
  makeIndiaStock('SBILIFE', 'SBI Life Insurance Co Ltd', 'NSE', 'Banking & Finance', 1468.20, 0.53, '1.12M', '₹1.47L Cr'),
  makeIndiaStock('SHRIRAMFIN', 'Shriram Finance Ltd', 'NSE', 'Banking & Finance', 2964.80, 1.32, '1.24M', '₹1.11L Cr'),
  makeIndiaStock('TATACONSUM', 'Tata Consumer Products Ltd', 'NSE', 'FMCG & Consumer', 942.50, 0.72, '1.56M', '₹93.2K Cr'),
  makeIndiaStock('TRENT', 'Trent Ltd', 'NSE', 'FMCG & Consumer', 6894.00, 2.04, '980K', '₹2.45L Cr'),
  makeIndiaStock('ULTRACEMCO', 'UltraTech Cement Ltd', 'NSE', 'Metals & Materials', 11420.00, 0.89, '290K', '₹3.30L Cr'),
  makeIndiaStock('VEDL', 'Vedanta Ltd', 'NSE', 'Metals & Materials', 462.15, -0.58, '9.84M', '₹1.80L Cr'),
  makeIndiaStock('PNB', 'Punjab National Bank', 'NSE', 'Banking & Finance', 102.40, 0.94, '22.8M', '₹1.17L Cr'),
  makeIndiaStock('BANKBARODA', 'Bank of Baroda', 'NSE', 'Banking & Finance', 244.80, 0.61, '11.4M', '₹1.26L Cr'),
  makeIndiaStock('PIDILITIND', 'Pidilite Industries Ltd', 'NSE', 'FMCG & Consumer', 3012.50, 0.48, '430K', '₹1.53L Cr'),
  makeIndiaStock('DLF', 'DLF Ltd', 'NSE', 'Energy & Infra', 842.60, 1.15, '4.12M', '₹2.08L Cr'),
  makeIndiaStock('SUZLON', 'Suzlon Energy Ltd', 'NSE', 'Energy & Infra', 64.25, 2.45, '42.6M', '₹87.6K Cr'),
  makeIndiaStock('YESBANK', 'Yes Bank Ltd', 'NSE', 'Banking & Finance', 20.85, -0.48, '64.2M', '₹65.4K Cr'),
  makeIndiaStock('PAYTM', 'One 97 Communications (Paytm)', 'NSE', 'Consumer Tech', 942.80, 1.62, '5.84M', '₹60.1K Cr'),
  makeIndiaStock('DMART', 'Avenue Supermarts (DMart)', 'NSE', 'FMCG & Consumer', 3684.00, -0.74, '610K', '₹2.40L Cr'),
  makeIndiaStock('INDIGO', 'InterGlobe Aviation (IndiGo)', 'NSE', 'Auto & EV', 4328.50, 1.38, '890K', '₹1.67L Cr'),
  makeIndiaStock('SIEMENS', 'Siemens Ltd', 'NSE', 'Energy & Infra', 6912.00, 0.91, '310K', '₹2.46L Cr'),
  makeIndiaStock('RELIANCE.BO', 'Reliance Industries Ltd (BSE)', 'BSE', 'Energy & Infra', 1284.10, 1.43, '842K', '₹17.38L Cr'),
  makeIndiaStock('TCS.BO', 'Tata Consultancy Services (BSE)', 'BSE', 'IT & Tech', 4185.60, 1.30, '215K', '₹15.14L Cr'),
  makeIndiaStock('HDFCBANK.BO', 'HDFC Bank Ltd (BSE)', 'BSE', 'Banking & Finance', 1812.40, -0.55, '690K', '₹13.84L Cr'),
  makeIndiaStock('INFY.BO', 'Infosys Ltd (BSE)', 'BSE', 'IT & Tech', 1942.10, 1.38, '420K', '₹8.06L Cr'),
  makeIndiaStock('ICICIBANK.BO', 'ICICI Bank Ltd (BSE)', 'BSE', 'Banking & Finance', 1326.10, 1.05, '510K', '₹9.36L Cr'),
  makeIndiaStock('SBIN.BO', 'State Bank of India (BSE)', 'BSE', 'Banking & Finance', 848.50, -0.76, '910K', '₹7.57L Cr'),
  makeIndiaStock('WIPRO.BO', 'Wipro Ltd (BSE)', 'BSE', 'IT & Tech', 298.45, 1.41, '1.12M', '₹3.12L Cr'),
  makeIndiaStock('SUNPHARMA.BO', 'Sun Pharmaceutical (BSE)', 'BSE', 'Pharma & Healthcare', 1832.15, -0.62, '340K', '₹4.39L Cr'),
  makeIndiaStock('MARUTI.BO', 'Maruti Suzuki India (BSE)', 'BSE', 'Auto & EV', 11340.00, 1.06, '92K', '₹3.56L Cr'),
  makeIndiaStock('ITC.BO', 'ITC Ltd (BSE)', 'BSE', 'FMCG & Consumer', 472.15, 0.79, '1.24M', '₹5.91L Cr'),
  makeIndiaStock('LT.BO', 'Larsen & Toubro Ltd (BSE)', 'BSE', 'Energy & Infra', 3841.50, 1.13, '165K', '₹5.28L Cr'),
  makeIndiaStock('BAJFINANCE.BO', 'Bajaj Finance Ltd (BSE)', 'BSE', 'Banking & Finance', 6942.00, 1.85, '118K', '₹4.30L Cr'),
  makeIndiaStock('AXISBANK.BO', 'Axis Bank Ltd (BSE)', 'BSE', 'Banking & Finance', 1154.20, 0.92, '420K', '₹3.57L Cr'),
  makeIndiaStock('KOTAKBANK.BO', 'Kotak Mahindra Bank (BSE)', 'BSE', 'Banking & Finance', 1788.00, 0.44, '290K', '₹3.55L Cr'),
  makeIndiaStock('BHARTIARTL.BO', 'Bharti Airtel Ltd (BSE)', 'BSE', 'Telecom & Media', 1648.50, 1.34, '310K', '₹9.41L Cr'),
  makeIndiaStock('M&M.BO', 'Mahindra & Mahindra (BSE)', 'BSE', 'Auto & EV', 3064.10, 1.70, '245K', '₹3.81L Cr'),
  makeIndiaStock('TATAMOTORS.BO', 'Tata Motors Ltd (BSE)', 'BSE', 'Auto & EV', 792.10, -1.21, '1.42M', '₹2.92L Cr'),
  makeIndiaStock('HCLTECH.BO', 'HCL Technologies Ltd (BSE)', 'BSE', 'IT & Tech', 1924.20, 1.16, '180K', '₹5.22L Cr'),
  makeIndiaStock('NTPC.BO', 'NTPC Ltd (BSE)', 'BSE', 'Energy & Infra', 362.20, 0.87, '920K', '₹3.51L Cr'),
  makeIndiaStock('TITAN.BO', 'Titan Company Ltd (BSE)', 'BSE', 'FMCG & Consumer', 3481.20, 0.90, '115K', '₹3.09L Cr'),
  makeIndiaStock('ULTRACEMCO.BO', 'UltraTech Cement Ltd (BSE)', 'BSE', 'Metals & Materials', 11418.00, 0.88, '48K', '₹3.30L Cr'),
  makeIndiaStock('ZOMATO.BO', 'Zomato Ltd (BSE)', 'BSE', 'Consumer Tech', 284.15, 2.31, '2.40M', '₹2.51L Cr'),
];

function makeUsStock(
  symbol: string,
  name: string,
  exchange: 'NASDAQ' | 'NYSE',
  sectorOrCategory: string,
  price: number,
  changePct: number,
  volumeLabel: string,
  marketCapLabel: string
): MarketAsset {
  const prevClose = Number((price / (1 + changePct / 100)).toFixed(2));
  const changeValue = Number((price - prevClose).toFixed(2));
  return {
    assetId: `us_${symbol.replace(/[^a-zA-Z0-9]/g, '_')}`,
    symbol,
    name,
    market: 'us',
    exchange,
    sectorOrCategory,
    nativeCurrency: 'USD',
    priceNative: price,
    priceUsd: price,
    priceInr: price * DEFAULT_USD_INR_RATE,
    changeValue,
    changePercent: changePct,
    dayHigh: Number((Math.max(price, prevClose) * 1.014).toFixed(2)),
    dayLow: Number((Math.min(price, prevClose) * 0.986).toFixed(2)),
    prevClose,
    volumeLabel,
    marketCapLabel,
    week52High: Number((price * 1.15).toFixed(2)),
    week52Low: Number((price * 0.68).toFixed(2)),
    lotOrUnitLabel: 'Shares',
    dataSource: 'demo',
  };
}

export const DEMO_US_STOCKS: MarketAsset[] = [
  makeUsStock('AAPL', 'Apple Inc.', 'NASDAQ', 'Technology', 246.80, 1.28, '41.2M', '$3.74T'),
  makeUsStock('MSFT', 'Microsoft Corporation', 'NASDAQ', 'Technology', 444.20, 1.24, '22.8M', '$3.30T'),
  makeUsStock('NVDA', 'NVIDIA Corporation', 'NASDAQ', 'AI & Semiconductors', 136.90, 1.94, '185.0M', '$3.35T'),
  makeUsStock('AMZN', 'Amazon.com, Inc.', 'NASDAQ', 'Consumer & Cloud', 226.40, 1.32, '35.6M', '$2.38T'),
  makeUsStock('GOOGL', 'Alphabet Inc. (Google)', 'NASDAQ', 'Technology', 191.35, 2.23, '29.1M', '$2.35T'),
  makeUsStock('META', 'Meta Platforms, Inc.', 'NASDAQ', 'Technology', 619.40, -0.51, '14.3M', '$1.56T'),
  makeUsStock('TSLA', 'Tesla, Inc.', 'NASDAQ', 'Auto & EV', 418.50, -1.84, '78.4M', '$1.34T'),
  makeUsStock('AVGO', 'Broadcom Inc.', 'NASDAQ', 'AI & Semiconductors', 184.20, 2.15, '24.6M', '$860B'),
  makeUsStock('NFLX', 'Netflix, Inc.', 'NASDAQ', 'Media & Streaming', 916.25, 1.23, '4.1M', '$392B'),
  makeUsStock('AMD', 'Advanced Micro Devices, Inc.', 'NASDAQ', 'AI & Semiconductors', 134.60, -0.95, '38.2M', '$218B'),
  makeUsStock('INTC', 'Intel Corporation', 'NASDAQ', 'AI & Semiconductors', 21.45, -1.38, '49.1M', '$92B'),
  makeUsStock('QCOM', 'Qualcomm Incorporated', 'NASDAQ', 'AI & Semiconductors', 162.80, 0.88, '7.9M', '$181B'),
  makeUsStock('ADBE', 'Adobe Inc.', 'NASDAQ', 'Technology', 474.10, 0.64, '3.2M', '$209B'),
  makeUsStock('CSCO', 'Cisco Systems, Inc.', 'NASDAQ', 'Technology', 58.90, 0.42, '15.4M', '$235B'),
  makeUsStock('COST', 'Costco Wholesale Corporation', 'NASDAQ', 'Consumer & Retail', 984.50, 0.77, '2.1M', '$437B'),
  makeUsStock('PEP', 'PepsiCo, Inc.', 'NASDAQ', 'Consumer & Retail', 158.30, -0.31, '4.8M', '$217B'),
  makeUsStock('PYPL', 'PayPal Holdings, Inc.', 'NASDAQ', 'Finance & Payments', 89.40, 1.59, '9.7M', '$90B'),
  makeUsStock('BRK.B', 'Berkshire Hathaway Inc.', 'NYSE', 'Finance & Payments', 462.10, 0.48, '3.6M', '$995B'),
  makeUsStock('JPM', 'JPMorgan Chase & Co.', 'NYSE', 'Finance & Payments', 244.80, 0.92, '8.4M', '$690B'),
  makeUsStock('V', 'Visa Inc.', 'NYSE', 'Finance & Payments', 314.20, 0.67, '6.1M', '$618B'),
  makeUsStock('MA', 'Mastercard Incorporated', 'NYSE', 'Finance & Payments', 528.40, 0.73, '2.4M', '$486B'),
  makeUsStock('WMT', 'Walmart Inc.', 'NYSE', 'Consumer & Retail', 94.15, 1.12, '16.2M', '$756B'),
  makeUsStock('JNJ', 'Johnson & Johnson', 'NYSE', 'Healthcare & Pharma', 148.90, -0.28, '6.8M', '$358B'),
  makeUsStock('UNH', 'UnitedHealth Group Inc.', 'NYSE', 'Healthcare & Pharma', 518.60, -1.12, '4.3M', '$477B'),
  makeUsStock('LLY', 'Eli Lilly and Company', 'NYSE', 'Healthcare & Pharma', 798.40, 1.44, '3.1M', '$758B'),
  makeUsStock('PG', 'Procter & Gamble Company', 'NYSE', 'Consumer & Retail', 171.25, 0.35, '5.9M', '$403B'),
  makeUsStock('XOM', 'Exxon Mobil Corporation', 'NYSE', 'Energy & Industrial', 112.40, -0.64, '14.1M', '$494B'),
  makeUsStock('CVX', 'Chevron Corporation', 'NYSE', 'Energy & Industrial', 156.80, -0.49, '7.4M', '$282B'),
  makeUsStock('KO', 'The Coca-Cola Company', 'NYSE', 'Consumer & Retail', 63.45, 0.24, '11.2M', '$273B'),
  makeUsStock('DIS', 'The Walt Disney Company', 'NYSE', 'Media & Streaming', 114.80, 0.86, '8.5M', '$208B'),
  makeUsStock('CRM', 'Salesforce, Inc.', 'NYSE', 'Technology', 352.90, 1.38, '5.7M', '$338B'),
  makeUsStock('ORCL', 'Oracle Corporation', 'NYSE', 'Technology', 176.40, 1.05, '9.1M', '$489B'),
  makeUsStock('GS', 'Goldman Sachs Group, Inc.', 'NYSE', 'Finance & Payments', 584.20, 1.18, '2.1M', '$184B'),
  makeUsStock('BA', 'The Boeing Company', 'NYSE', 'Energy & Industrial', 168.50, -0.82, '7.8M', '$125B'),
  makeUsStock('NKE', 'NIKE, Inc.', 'NYSE', 'Consumer & Retail', 78.90, -0.54, '10.4M', '$117B'),
  makeUsStock('UBER', 'Uber Technologies, Inc.', 'NYSE', 'Consumer & Cloud', 64.30, 1.74, '21.3M', '$135B'),
];

function makeFxPair(
  symbol: string,
  name: string,
  category: 'Major Pair' | 'Minor Pair' | 'Exotic & INR',
  price: number,
  changePct: number,
  priceInr: number
): MarketAsset {
  const decimals = symbol.includes('JPY') || symbol.includes('INR') || symbol.includes('KRW') || symbol.includes('HUF') ? 2 : 4;
  const prevClose = Number((price / (1 + changePct / 100)).toFixed(decimals));
  const changeValue = Number((price - prevClose).toFixed(decimals));
  return {
    assetId: `forex_${symbol.replace(/[^a-zA-Z0-9]/g, '_')}`,
    symbol,
    name,
    market: 'forex',
    exchange: 'FX Spot',
    sectorOrCategory: category,
    nativeCurrency: 'FX',
    priceNative: Number(price.toFixed(decimals)),
    priceInr: Number(priceInr.toFixed(2)),
    changeValue,
    changePercent: changePct,
    dayHigh: Number((Math.max(price, prevClose) * 1.0028).toFixed(decimals)),
    dayLow: Number((Math.min(price, prevClose) * 0.9972).toFixed(decimals)),
    prevClose,
    volumeLabel: category === 'Major Pair' ? 'High Liquidity' : 'Active FX',
    marketCapLabel: category,
    lotOrUnitLabel: 'Units',
    dataSource: 'demo',
  };
}

export const DEMO_FOREX_PAIRS: MarketAsset[] = [
  makeFxPair('EUR/USD', 'Euro / US Dollar', 'Major Pair', 1.0518, 0.23, 1.0518 * DEFAULT_USD_INR_RATE),
  makeFxPair('GBP/USD', 'British Pound / US Dollar', 'Major Pair', 1.2642, -0.14, 1.2642 * DEFAULT_USD_INR_RATE),
  makeFxPair('USD/JPY', 'US Dollar / Japanese Yen', 'Major Pair', 152.64, 0.28, DEFAULT_USD_INR_RATE),
  makeFxPair('USD/INR', 'US Dollar / Indian Rupee', 'Exotic & INR', 84.85, 0.07, 84.85),
  makeFxPair('AUD/USD', 'Australian Dollar / US Dollar', 'Major Pair', 0.6384, 0.30, 0.6384 * DEFAULT_USD_INR_RATE),
  makeFxPair('USD/CAD', 'US Dollar / Canadian Dollar', 'Major Pair', 1.4182, 0.19, DEFAULT_USD_INR_RATE),
  makeFxPair('USD/CHF', 'US Dollar / Swiss Franc', 'Major Pair', 0.8912, -0.24, DEFAULT_USD_INR_RATE),
  makeFxPair('NZD/USD', 'New Zealand Dollar / US Dollar', 'Major Pair', 0.5812, 0.16, 0.5812 * DEFAULT_USD_INR_RATE),
  makeFxPair('EUR/GBP', 'Euro / British Pound', 'Minor Pair', 0.8320, 0.37, 1.0518 * DEFAULT_USD_INR_RATE),
  makeFxPair('EUR/JPY', 'Euro / Japanese Yen', 'Minor Pair', 160.54, 0.51, 1.0518 * DEFAULT_USD_INR_RATE),
  makeFxPair('GBP/JPY', 'British Pound / Japanese Yen', 'Minor Pair', 192.96, 0.14, 1.2642 * DEFAULT_USD_INR_RATE),
  makeFxPair('AUD/JPY', 'Australian Dollar / Japanese Yen', 'Minor Pair', 97.45, 0.58, 0.6384 * DEFAULT_USD_INR_RATE),
  makeFxPair('EUR/CHF', 'Euro / Swiss Franc', 'Minor Pair', 0.9374, -0.02, 1.0518 * DEFAULT_USD_INR_RATE),
  makeFxPair('EUR/AUD', 'Euro / Australian Dollar', 'Minor Pair', 1.6475, -0.07, 1.0518 * DEFAULT_USD_INR_RATE),
  makeFxPair('GBP/CAD', 'British Pound / Canadian Dollar', 'Minor Pair', 1.7928, 0.05, 1.2642 * DEFAULT_USD_INR_RATE),
  makeFxPair('CHF/JPY', 'Swiss Franc / Japanese Yen', 'Minor Pair', 171.27, 0.52, (1 / 0.8912) * DEFAULT_USD_INR_RATE),
  makeFxPair('EUR/INR', 'Euro / Indian Rupee', 'Exotic & INR', 89.24, 0.29, 89.24),
  makeFxPair('GBP/INR', 'British Pound / Indian Rupee', 'Exotic & INR', 107.26, -0.11, 107.26),
  makeFxPair('JPY/INR', 'Japanese Yen / Indian Rupee', 'Exotic & INR', 0.56, -0.21, 0.56),
  makeFxPair('AUD/INR', 'Australian Dollar / Indian Rupee', 'Exotic & INR', 54.17, 0.37, 54.17),
  makeFxPair('SGD/INR', 'Singapore Dollar / Indian Rupee', 'Exotic & INR', 63.04, 0.11, 63.04),
  makeFxPair('USD/SGD', 'US Dollar / Singapore Dollar', 'Exotic & INR', 1.3458, -0.04, DEFAULT_USD_INR_RATE),
  makeFxPair('USD/HKD', 'US Dollar / Hong Kong Dollar', 'Exotic & INR', 7.7785, 0.01, DEFAULT_USD_INR_RATE),
  makeFxPair('USD/CNY', 'US Dollar / Chinese Yuan', 'Exotic & INR', 7.2740, 0.08, DEFAULT_USD_INR_RATE),
  makeFxPair('USD/ZAR', 'US Dollar / South African Rand', 'Exotic & INR', 17.86, -0.45, DEFAULT_USD_INR_RATE),
  makeFxPair('USD/MXN', 'US Dollar / Mexican Peso', 'Exotic & INR', 20.14, 0.32, DEFAULT_USD_INR_RATE),
  makeFxPair('USD/BRL', 'US Dollar / Brazilian Real', 'Exotic & INR', 6.04, 0.41, DEFAULT_USD_INR_RATE),
];

export const DEMO_BITCOIN: MarketAsset = {
  assetId: 'bitcoin_BTC',
  symbol: 'BTC',
  name: 'Bitcoin',
  market: 'bitcoin',
  exchange: 'Global Spot',
  sectorOrCategory: 'Layer 1',
  nativeCurrency: 'USD',
  priceNative: 98420.00,
  priceInr: 98420.00 * DEFAULT_USD_INR_RATE,
  priceUsd: 98420.00,
  changeValue: 1840.50,
  changePercent: 1.91,
  dayHigh: 99650.00,
  dayLow: 96120.00,
  prevClose: 96579.50,
  volumeLabel: '$46.8B',
  marketCapLabel: '$1.95T',
  week52High: 103900.00,
  week52Low: 38505.00,
  lotOrUnitLabel: 'BTC',
  coinGeckoId: 'bitcoin',
  dataSource: 'demo',
};

function makeCryptoCoin(
  symbol: string,
  name: string,
  coinGeckoId: string,
  category: 'Layer 1' | 'DeFi & Exchange' | 'Layer 2 & Scaling' | 'Payments & Meme',
  priceUsd: number,
  changePct: number,
  volumeLabel: string,
  marketCapLabel: string
): MarketAsset {
  const prevClose = Number((priceUsd / (1 + changePct / 100)).toFixed(6));
  return {
    assetId: `crypto_${symbol.replace(/[^a-zA-Z0-9]/g, '_')}`,
    symbol,
    name,
    market: 'crypto',
    exchange: 'Global Spot',
    sectorOrCategory: category,
    nativeCurrency: 'USD',
    priceNative: priceUsd,
    priceUsd,
    priceInr: priceUsd * DEFAULT_USD_INR_RATE,
    changeValue: Number((priceUsd - prevClose).toFixed(6)),
    changePercent: changePct,
    dayHigh: Number((Math.max(priceUsd, prevClose) * 1.02).toFixed(6)),
    dayLow: Number((Math.min(priceUsd, prevClose) * 0.98).toFixed(6)),
    prevClose,
    volumeLabel,
    marketCapLabel,
    lotOrUnitLabel: symbol,
    coinGeckoId,
    dataSource: 'demo',
  };
}

export const DEMO_CRYPTO_LIST: MarketAsset[] = [
  makeCryptoCoin('ETH', 'Ethereum', 'ethereum', 'Layer 1', 3845.20, 2.19, '$24.1B', '$463B'),
  makeCryptoCoin('SOL', 'Solana', 'solana', 'Layer 1', 224.80, -1.81, '$5.8B', '$107B'),
  makeCryptoCoin('XRP', 'XRP (Ripple)', 'ripple', 'Payments & Meme', 2.38, 4.85, '$7.2B', '$136B'),
  makeCryptoCoin('BNB', 'BNB', 'binancecoin', 'DeFi & Exchange', 712.40, 1.37, '$2.1B', '$102B'),
  makeCryptoCoin('DOGE', 'Dogecoin', 'dogecoin', 'Payments & Meme', 0.402, 3.61, '$3.4B', '$59B'),
  makeCryptoCoin('ADA', 'Cardano', 'cardano', 'Layer 1', 1.08, -1.82, '$1.4B', '$38B'),
  makeCryptoCoin('TRX', 'TRON', 'tron', 'Layer 1', 0.278, 1.45, '$1.2B', '$24B'),
  makeCryptoCoin('AVAX', 'Avalanche', 'avalanche-2', 'Layer 1', 49.60, 2.84, '$890M', '$20B'),
  makeCryptoCoin('LINK', 'Chainlink', 'chainlink', 'DeFi & Exchange', 28.40, 3.12, '$1.1B', '$17.8B'),
  makeCryptoCoin('TON', 'Toncoin', 'the-open-network', 'Layer 1', 6.18, -0.74, '$340M', '$15.7B'),
  makeCryptoCoin('DOT', 'Polkadot', 'polkadot', 'Layer 1', 8.92, 1.95, '$420M', '$13.5B'),
  makeCryptoCoin('SUI', 'Sui', 'sui', 'Layer 1', 4.32, 4.10, '$1.5B', '$12.6B'),
  makeCryptoCoin('XLM', 'Stellar', 'stellar', 'Payments & Meme', 0.435, 2.60, '$620M', '$13.1B'),
  makeCryptoCoin('SHIB', 'Shiba Inu', 'shiba-inu', 'Payments & Meme', 0.000028, 1.40, '$780M', '$16.5B'),
  makeCryptoCoin('LTC', 'Litecoin', 'litecoin', 'Payments & Meme', 118.40, 0.92, '$810M', '$8.9B'),
  makeCryptoCoin('UNI', 'Uniswap', 'uniswap', 'DeFi & Exchange', 17.25, 2.30, '$510M', '$10.4B'),
  makeCryptoCoin('NEAR', 'NEAR Protocol', 'near', 'Layer 1', 6.84, -1.15, '$480M', '$8.3B'),
  makeCryptoCoin('APT', 'Aptos', 'aptos', 'Layer 1', 13.45, 1.65, '$390M', '$7.5B'),
  makeCryptoCoin('POL', 'Polygon (POL)', 'matic-network', 'Layer 2 & Scaling', 0.614, 3.02, '$410M', '$5.1B'),
  makeCryptoCoin('ARB', 'Arbitrum', 'arbitrum', 'Layer 2 & Scaling', 1.04, 1.85, '$430M', '$4.2B'),
  makeCryptoCoin('OP', 'Optimism', 'optimism', 'Layer 2 & Scaling', 2.48, 2.15, '$320M', '$3.3B'),
  makeCryptoCoin('AAVE', 'Aave', 'aave', 'DeFi & Exchange', 356.80, 4.20, '$620M', '$5.3B'),
  makeCryptoCoin('ATOM', 'Cosmos Hub', 'cosmos', 'Layer 1', 8.64, -0.68, '$215M', '$3.4B'),
];

export function getDemoCatalogForMarket(marketId: MarketId): MarketAsset[] {
  switch (marketId) {
    case 'india':
      return DEMO_INDIA_STOCKS;
    case 'us':
      return DEMO_US_STOCKS;
    case 'forex':
      return DEMO_FOREX_PAIRS;
    case 'bitcoin':
      return [DEMO_BITCOIN];
    case 'crypto':
    default:
      return DEMO_CRYPTO_LIST;
  }
}

export function generateDeterministicSeries(
  symbol: string,
  currentPrice: number,
  changePercent: number,
  timeframe: ChartTimeframe
): ChartPoint[] {
  const countMap: Record<ChartTimeframe, number> = {
    '1m': 60,
    '3m': 60,
    '5m': 60,
    '15m': 60,
    '30m': 60,
    '1h': 60,
    '4h': 60,
    '1D': 60,
    '1W': 52,
    '1M': 48,
    '3M': 60,
    '1Y': 52,
  };
  const stepMsMap: Record<ChartTimeframe, number> = {
    '1m': 60 * 1000,
    '3m': 3 * 60 * 1000,
    '5m': 5 * 60 * 1000,
    '15m': 15 * 60 * 1000,
    '30m': 30 * 60 * 1000,
    '1h': 60 * 60 * 1000,
    '4h': 4 * 60 * 60 * 1000,
    '1D': 24 * 60 * 60 * 1000,
    '1W': 7 * 24 * 60 * 60 * 1000,
    '1M': 30 * 24 * 60 * 60 * 1000,
    '3M': 24 * 60 * 60 * 1000,
    '1Y': 7 * 24 * 60 * 60 * 1000,
  };

  const count = countMap[timeframe];
  const stepMs = stepMsMap[timeframe];
  const now = Date.now();

  let seed = 0;
  for (let i = 0; i < symbol.length; i++) {
    seed = (seed * 31 + symbol.charCodeAt(i)) % 100000;
  }
  const volatility =
    timeframe === '1m' || timeframe === '3m' || timeframe === '5m' || timeframe === '15m' || timeframe === '30m' || timeframe === '1h' || timeframe === '4h'
      ? 0.008
      : timeframe === '1D'
        ? 0.015
        : timeframe === '1W'
          ? 0.025
          : timeframe === '1M'
            ? 0.045
            : timeframe === '3M'
              ? 0.065
              : 0.11;
  const startFactor = 1 - (changePercent / 100) * (timeframe === '1D' ? 1 : 1.8);
  const startPrice = currentPrice * Math.max(0.45, Math.min(1.55, startFactor));

  const rawCloses: number[] = [];
  for (let i = 0; i < count; i++) {
    const progress = i / (count - 1);
    const wave =
      Math.sin((i + seed * 0.13) * 0.65) * 0.45 +
      Math.cos((i + seed * 0.27) * 1.15) * 0.35 +
      Math.sin((i + seed * 0.05) * 2.1) * 0.2;
    const envelope = Math.sin(progress * Math.PI);
    const base = startPrice + (currentPrice - startPrice) * progress;
    const val = i === count - 1 ? currentPrice : base * (1 + wave * volatility * (0.4 + 0.6 * envelope));
    rawCloses.push(Math.max(val, currentPrice * 0.15));
  }

  const isIntraday = timeframe === '1m' || timeframe === '3m' || timeframe === '5m' || timeframe === '15m' || timeframe === '30m' || timeframe === '1h' || timeframe === '4h';
  const points: ChartPoint[] = [];
  for (let i = 0; i < count; i++) {
    const ts = now - (count - 1 - i) * stepMs;
    const d = new Date(ts);
    const label = isIntraday
      ? d.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
      : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' });
    const close = rawCloses[i];
    const open = i === 0 ? startPrice : rawCloses[i - 1];
    const spread = Math.abs(close - open) + close * (volatility * 0.16);
    const high = Math.max(open, close) + spread * 0.45;
    const low = Math.max(0.000001, Math.min(open, close) - spread * 0.45);
    points.push({
      timestamp: ts,
      label,
      open,
      high,
      low,
      close,
    });
  }
  return points;
}
