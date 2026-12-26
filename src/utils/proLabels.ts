export interface ProLabels {
  proOn: string;
  proOff: string;
  proLab: string;
  replay: string;
  split2x: string;
  alert: string;
  alertsTitle: string;
  openChart: string;
  onChart: string;
  journalTab: string;
  journalReadyTitle: string;
  journalReadyDesc: string;
  closedTryReplay: string;
  proSuiteTitle: string;
  masterSwitchTitle: string;
  masterSwitchDesc: string;
  on: string;
  off: string;
  manageAlerts: string;
  cloudSynced: string;
  localOnly: string;
  enableOsAlerts: string;
  osAlertsActive: string;
  osAlertsBlocked: string;
  replayTitle: string;
  practiceBuy: string;
  practiceSell: string;
  close: string;
  play: string;
  pause: string;
  splitTitle: string;
  splitSub: string;
  closeSplit: string;
  estChargesTitle: string;
  estChargesToggleOn: string;
  estChargesToggleOff: string;
  brokerage: string;
  taxesAndFees: string;
  estSpread: string;
  totalCharges: string;
  amoHint: string;
  lotHint: string;
  afterFeesNet: string;
  addAlert: string;
  savedAlerts: string;
  recentTriggers: string;
  clear: string;
  chimeOn: string;
  muted: string;
  winRate: string;
  netRealized: string;
  profitFactor: string;
  avgRR: string;
  maxDrawdown: string;
  expectancy: string;
  equityCurve: string;
  bestTrade: string;
  worstTrade: string;
  perfByMarket: string;
  tradeNotesTitle: string;
  editNote: string;
  addNote: string;
  cancel: string;
  save: string;
}

const EN_LABELS: ProLabels = {
  proOn: 'Pro ON',
  proOff: 'Pro OFF',
  proLab: 'Pro Lab',
  replay: 'Replay',
  split2x: 'Split 2x',
  alert: 'Alert',
  alertsTitle: 'Smart Price & % Alerts',
  openChart: 'Open Chart',
  onChart: 'On Chart ✓',
  journalTab: 'Journal & Report',
  journalReadyTitle: 'Trade Journal Ready',
  journalReadyDesc: 'Close at least one demo trade to unlock your Win Rate, Profit Factor, Equity Curve, Max Drawdown, and editable notes.',
  closedTryReplay: 'Closed · Try Replay Practice',
  proSuiteTitle: 'Pro Suite Controls',
  masterSwitchTitle: 'Master Pro Suite Switch',
  masterSwitchDesc: 'Turn all Pro tools ON or OFF with one tap.',
  on: 'ON',
  off: 'OFF',
  manageAlerts: 'Manage Smart Alerts',
  cloudSynced: 'Cloud Synced',
  localOnly: 'Saved on Device',
  enableOsAlerts: 'Enable Phone/Browser Alerts',
  osAlertsActive: 'OS Notifications ON',
  osAlertsBlocked: 'Notifications Blocked in Browser',
  replayTitle: 'Replay · Historical',
  practiceBuy: 'Practice BUY',
  practiceSell: 'Practice SELL',
  close: 'Close',
  play: 'Play',
  pause: 'Pause',
  splitTitle: 'Split 2x Multi-Chart Terminal',
  splitSub: 'Side-by-side live comparison with independent symbols & timeframes',
  closeSplit: 'Close Split',
  estChargesTitle: 'Est. Charges, Tax & Spread',
  estChargesToggleOn: 'Included',
  estChargesToggleOff: 'Hidden',
  brokerage: 'Brokerage',
  taxesAndFees: 'STT/GST/Stamp/Reg.',
  estSpread: 'Est. Spread',
  totalCharges: 'Total Est. Cost',
  amoHint: 'Market is currently closed — this executes as a practice AMO-style demo fill on the last real closing price.',
  lotHint: 'Ref. F&O / Contract Lot',
  afterFeesNet: 'After Est. Fees',
  addAlert: '+ Add Alert',
  savedAlerts: 'Saved Alerts',
  recentTriggers: 'Recent Triggers',
  clear: 'Clear',
  chimeOn: 'Chime ON',
  muted: 'Muted',
  winRate: 'Win Rate',
  netRealized: 'Net Realized',
  profitFactor: 'Profit Factor',
  avgRR: 'Avg Risk:Reward',
  maxDrawdown: 'Max Drawdown',
  expectancy: 'Expectancy / Trade',
  equityCurve: 'Cumulative Equity Curve',
  bestTrade: 'Best Trade',
  worstTrade: 'Worst Trade',
  perfByMarket: 'Performance by Market',
  tradeNotesTitle: 'Trade Notes & Discipline Tags',
  editNote: 'Edit Note',
  addNote: '+ Note',
  cancel: 'Cancel',
  save: 'Save',
};

const HI_LABELS: ProLabels = {
  proOn: 'प्रो चालू',
  proOff: 'प्रो बंद',
  proLab: 'प्रो लैब',
  replay: 'रिप्ले',
  split2x: 'स्प्लिट 2x',
  alert: 'अलर्ट',
  alertsTitle: 'स्मार्ट प्राइस व % अलर्ट',
  openChart: 'चार्ट खोलें',
  onChart: 'चार्ट पर ✓',
  journalTab: 'जर्नल व रिपोर्ट',
  journalReadyTitle: 'ट्रेड जर्नल तैयार है',
  journalReadyDesc: 'अपना विन-रेट, प्रॉफिट फैक्टर, इक्विटी कर्व, मैक्स ड्रॉडाउन और ट्रेड नोट्स देखने के लिए कम से कम एक डेमो ट्रेड बंद करें।',
  closedTryReplay: 'मार्केट बंद · रिप्ले प्रैक्टिस करें',
  proSuiteTitle: 'प्रो सूट कंट्रोल',
  masterSwitchTitle: 'मुख्य प्रो सूट स्विच',
  masterSwitchDesc: 'एक टैप में सभी प्रो टूल्स चालू या बंद करें।',
  on: 'चालू',
  off: 'बंद',
  manageAlerts: 'स्मार्ट अलर्ट देखें',
  cloudSynced: 'क्लाउड से सिंक',
  localOnly: 'डिवाइस में सेव',
  enableOsAlerts: 'फोन/ब्राउज़र अलर्ट चालू करें',
  osAlertsActive: 'OS नोटिफिकेशन चालू',
  osAlertsBlocked: 'ब्राउज़र में नोटिफिकेशन ब्लॉक है',
  replayTitle: 'रिप्ले · पुराना डेटा',
  practiceBuy: 'प्रैक्टिस खरीदें',
  practiceSell: 'प्रैक्टिस बेचें',
  close: 'बंद करें',
  play: 'चलाएँ',
  pause: 'रोकें',
  splitTitle: 'स्प्लिट 2x मल्टी-चार्ट टर्मिनल',
  splitSub: 'दो अलग-अलग चार्ट व टाइमफ्रेम एक साथ आमने-सामने देखें',
  closeSplit: 'स्प्लिट बंद करें',
  estChargesTitle: 'अनुमानित चार्ज, टैक्स व स्प्रेड',
  estChargesToggleOn: 'शामिल',
  estChargesToggleOff: 'छुपा',
  brokerage: 'ब्रोकरेज',
  taxesAndFees: 'STT / GST / स्टैम्प / फीस',
  estSpread: 'अनुमानित स्प्रेड',
  totalCharges: 'कुल अनुमानित खर्च',
  amoHint: 'मार्केट अभी बंद है — यह पिछले असली क्लोज़िंग भाव पर प्रैक्टिस (AMO-स्टाइल) ऑर्डर के रूप में पूरा होगा।',
  lotHint: 'रेफरेंस F&O / लॉट साइज',
  afterFeesNet: 'अनुमानित चार्ज के बाद',
  addAlert: '+ अलर्ट जोड़ें',
  savedAlerts: 'सेव अलर्ट्स',
  recentTriggers: 'हाल में ट्रिगर हुए',
  clear: 'साफ़ करें',
  chimeOn: 'साउंड चालू',
  muted: 'म्यूट',
  winRate: 'विन-रेट',
  netRealized: 'शुद्ध लाभ/हानि',
  profitFactor: 'प्रॉफिट फैक्टर',
  avgRR: 'औसत रिस्क:रिवॉर्ड',
  maxDrawdown: 'मैक्स ड्रॉडाउन',
  expectancy: 'औसत / ट्रेड',
  equityCurve: 'कुल इक्विटी कर्व',
  bestTrade: 'सबसे अच्छा ट्रेड',
  worstTrade: 'सबसे कमजोर ट्रेड',
  perfByMarket: 'मार्केट के अनुसार प्रदर्शन',
  tradeNotesTitle: 'ट्रेड नोट्स और डिसिप्लिन टैग',
  editNote: 'नोट बदलें',
  addNote: '+ नोट',
  cancel: 'रद्द करें',
  save: 'सेव करें',
};

export function getProLabels(language?: string): ProLabels {
  return language === 'hi' ? HI_LABELS : EN_LABELS;
}
