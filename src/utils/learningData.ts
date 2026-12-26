export const LEARNING_PROGRESS_KEY = 'sv360_learning_progress_v1';

export interface TradingLesson {
  id: string;
  titleEn: string;
  titleHi: string;
  summaryEn: string;
  summaryHi: string;
  questionEn: string;
  questionHi: string;
  optionsEn: string[];
  optionsHi: string[];
  correctIdx: number;
  explanationEn: string;
  explanationHi: string;
}

export const TRADING_LESSONS: TradingLesson[] = [
  {
    id: 'risk-1pct',
    titleEn: 'The 1% Risk Rule',
    titleHi: '1% रिस्क नियम',
    summaryEn:
      'Never risk more than 1–2% of your total capital on a single trade. Use a Stop-Loss to cap losses before entering.',
    summaryHi:
      'एक ट्रेड में अपनी कुल पूँजी के 1–2% से ज़्यादा का जोखिम न लें। ट्रेड लेने से पहले ही Stop-Loss तय करें।',
    questionEn: 'On ₹1,00,000 capital, what is a 1% max risk per trade?',
    questionHi: '₹1,00,000 की पूँजी पर प्रति ट्रेड 1% अधिकतम रिस्क कितना है?',
    optionsEn: ['₹100', '₹1,000', '₹10,000'],
    optionsHi: ['₹100', '₹1,000', '₹10,000'],
    correctIdx: 1,
    explanationEn: '1% of ₹1,00,000 equals ₹1,000. This protects your capital during losing streaks.',
    explanationHi: '₹1,00,000 का 1% = ₹1,000। इससे लगातार नुकसान में भी आपकी पूँजी सुरक्षित रहती है।',
  },
  {
    id: 'rsi-div',
    titleEn: 'RSI & Divergence',
    titleHi: 'RSI और डायवर्जेंस',
    summaryEn:
      'RSI above 70 can indicate overbought conditions; below 30 suggests oversold. Bullish divergence occurs when price makes a lower low while RSI makes a higher low.',
    summaryHi:
      'RSI 70 से ऊपर ओवरबॉट और 30 से नीचे ओवरसोल्ड माना जाता है। जब भाव नया लो बनाए पर RSI ऊपर लो बनाए, तो बुलिश डायवर्जेंस होता है।',
    questionEn: 'When price makes a lower low but RSI makes a higher low, it signals:',
    questionHi: 'जब भाव नया लो बनाए लेकिन RSI ऊँचा लो बनाए, तो यह क्या संकेत है?',
    optionsEn: ['Bullish Divergence', 'Bearish Breakdown', 'Zero Volatility'],
    optionsHi: ['बुलिश डायवर्जेंस', 'बेयरिश ब्रेकडाउन', 'शून्य उतार-चढ़ाव'],
    correctIdx: 0,
    explanationEn: 'Bullish divergence shows selling momentum is weakening and a reversal may follow.',
    explanationHi: 'बुलिश डायवर्जेंस दिखाता है कि बिकवाली की ताक़त कम हो रही है और उछाल आ सकता है।',
  },
  {
    id: 'adx-sideways',
    titleEn: 'ADX & Sideways Markets',
    titleHi: 'ADX और साइडवेज़ बाज़ार',
    summaryEn:
      'ADX measures trend strength (not direction). When ADX is below 20, the market is usually ranging/sideways where breakout signals often fail.',
    summaryHi:
      'ADX ट्रेंड की ताक़त बताता है (दिशा नहीं)। ADX 20 से नीचे होने पर बाज़ार अक्सर साइडवेज़ रहता है और ज़्यादातर सिग्नल फेल हो सकते हैं।',
    questionEn: 'What does an ADX reading below 20 typically mean?',
    questionHi: 'ADX 20 से नीचे होने का आमतौर पर क्या मतलब होता है?',
    optionsEn: ['Strong Uptrend', 'Weak / Sideways Market', 'Market Closed'],
    optionsHi: ['मज़बूत अपट्रेंड', 'कमज़ोर / साइडवेज़ बाज़ार', 'बाज़ार बंद'],
    correctIdx: 1,
    explanationEn: 'Low ADX indicates a weak trend; Strict AI Mode automatically filters out entries here.',
    explanationHi: 'कम ADX मतलब कमज़ोर ट्रेंड; Strict AI मोड ऐसे समय में HOLD दिखाता है।',
  },
  {
    id: 'greeks-theta',
    titleEn: 'Option Theta (Time Decay)',
    titleHi: 'ऑप्शन थीटा (समय की गिरावट)',
    summaryEn:
      'Theta shows how much an option premium loses per day as expiry gets closer. Buyers lose theta while option sellers benefit from it.',
    summaryHi:
      'Theta बताता है कि एक्सपायरी पास आने पर ऑप्शन प्रीमियम रोज़ कितना घटता है। इससे ऑप्शन ख़रीदने वाले को नुकसान और बेचने वाले को लाभ होता है।',
    questionEn: 'Which Option Greek measures daily time decay?',
    questionHi: 'कौन-सा ऑप्शन ग्रीक रोज़ाना समय की गिरावट (time decay) मापता है?',
    optionsEn: ['Delta', 'Theta', 'Vega'],
    optionsHi: ['Delta', 'Theta', 'Vega'],
    correctIdx: 1,
    explanationEn: 'Theta is typically negative for option buyers and accelerates close to expiry.',
    explanationHi: 'Theta ख़रीदार के लिए आमतौर पर नकारात्मक होता है और एक्सपायरी के पास तेज़ हो जाता है।',
  },
];

export interface LearningProgress {
  completedIds: string[];
  streakDays: number;
  lastDate: string;
}

export function loadLearningProgress(storage?: Pick<Storage, 'getItem'>): LearningProgress {
  const target =
    storage ??
    (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : null);
  const empty: LearningProgress = { completedIds: [], streakDays: 0, lastDate: '' };
  if (!target) return empty;
  try {
    const raw = target.getItem(LEARNING_PROGRESS_KEY);
    if (!raw) return empty;
    const p = JSON.parse(raw) as Partial<LearningProgress>;
    return {
      completedIds: Array.isArray(p.completedIds) ? p.completedIds : [],
      streakDays: typeof p.streakDays === 'number' ? p.streakDays : 0,
      lastDate: typeof p.lastDate === 'string' ? p.lastDate : '',
    };
  } catch {
    return empty;
  }
}

export function markLessonCompleted(
  current: LearningProgress,
  lessonId: string,
  todayIso = new Date().toISOString().slice(0, 10),
  storage?: Pick<Storage, 'setItem'>
): LearningProgress {
  const completedIds = current.completedIds.includes(lessonId)
    ? current.completedIds
    : [...current.completedIds, lessonId];
  let streakDays = current.streakDays;
  if (current.lastDate !== todayIso) {
    const yesterday = new Date(Date.parse(`${todayIso}T00:00:00Z`) - 86_400_000)
      .toISOString()
      .slice(0, 10);
    streakDays = current.lastDate === yesterday ? streakDays + 1 : 1;
  }
  const next: LearningProgress = { completedIds, streakDays, lastDate: todayIso };
  const target =
    storage ??
    (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
      ? window.localStorage
      : null);
  if (target) {
    try {
      target.setItem(LEARNING_PROGRESS_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  }
  return next;
}
