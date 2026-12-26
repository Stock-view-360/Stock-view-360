import React, { useState } from 'react';
import {
  ArrowRight,
  Bell,
  CandlestickChart,
  Check,
  ShieldCheck,
  Sparkles,
  TrendingUp,
  X,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext.tsx';

export const ONBOARDING_STORAGE_KEY = 'sv360_onboarding_done_v1';

export function hasCompletedOnboarding(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_STORAGE_KEY) === '1';
  } catch {
    return true;
  }
}

export function markOnboardingDone(): void {
  try {
    localStorage.setItem(ONBOARDING_STORAGE_KEY, '1');
  } catch {
    // Ignore restricted storage errors
  }
}

interface OnboardingGuideModalProps {
  onClose: () => void;
}

export const OnboardingGuideModal: React.FC<OnboardingGuideModalProps> = ({ onClose }) => {
  const { language } = useLanguage();
  const isHindi = language === 'hi';
  const [step, setStep] = useState(0);

  const slides = isHindi
    ? [
        {
          icon: TrendingUp,
          accent: 'bg-blue-600 text-white',
          badge: 'स्टेप 1 / 3',
          title: '5 बाज़ार, 100% सुरक्षित डेमो प्रैक्टिस',
          body: 'India (NSE/BSE), US Stocks, Bitcoin, Crypto और Forex — सभी एक ऐप में। वर्चुअल बैलेंस से बिना किसी असली पैसों के जोखिम के ट्रेडिंग सीखें।',
          tips: ['लाइव व वेरिफ़ाइड मार्केट भाव', 'असली पैसों का कोई लेन-देन नहीं'],
        },
        {
          icon: CandlestickChart,
          accent: 'bg-indigo-600 text-white',
          badge: 'स्टेप 2 / 3',
          title: 'प्रो चार्ट, अलर्ट और ट्रेड जर्नल',
          body: 'चार्ट पर ड्राइंग, RSI, Supertrend, Replay प्रैक्टिस और प्राइस अलर्ट लगाएँ। Trade Journal में अपना विन-रेट और AI ट्रेड्स का प्रदर्शन देखें।',
          tips: ['1-टैप प्राइस अलर्ट व साउंड', 'Portfolio → Journal में पूरी रिपोर्ट'],
        },
        {
          icon: Sparkles,
          accent: 'bg-emerald-600 text-white',
          badge: 'स्टेप 3 / 3',
          title: 'AI Signals आपके कंट्रोल में',
          body: 'AI Smart Buy & Sell Signals डिफ़ॉल्ट रूप से OFF रहता है। चालू करने पर चार्ट पर Entry, SL, T1 व T2 लाइन्स दिखती हैं — यह अपने आप कोई ट्रेड नहीं लगाता।',
          tips: ['Normal / Strict मोड स्विच', 'Apply SL/T1 बटन केवल फ़ॉर्म भरता है'],
        },
      ]
    : [
        {
          icon: TrendingUp,
          accent: 'bg-blue-600 text-white',
          badge: 'Step 1 of 3',
          title: '5 Markets, Risk-Free Demo Practice',
          body: 'Explore India (NSE/BSE), US Stocks, Bitcoin, Crypto, and Forex in one app. Practice buying and selling with virtual balance — zero real money risk.',
          tips: ['Verified live & closing prices', 'Purely educational simulation'],
        },
        {
          icon: CandlestickChart,
          accent: 'bg-indigo-600 text-white',
          badge: 'Step 2 of 3',
          title: 'Pro Charts, Alerts & Trade Journal',
          body: 'Use drawing tools, RSI, Supertrend, Replay practice, and custom price alerts. Track your Win Rate, Equity Curve, and AI-assisted trades in Trade Journal.',
          tips: ['1-tap price alerts with chime', 'Full breakdown inside Portfolio → Journal'],
        },
        {
          icon: Sparkles,
          accent: 'bg-emerald-600 text-white',
          badge: 'Step 3 of 3',
          title: 'AI Signals Strictly Under Your Control',
          body: 'AI Smart Buy & Sell Signals starts OFF by default. When enabled, Entry, SL, T1 & T2 reference lines appear on the chart — it never auto-executes trades.',
          tips: ['Normal / Strict confluence switch', 'Apply SL/T1 only prefills the order box'],
        },
      ];

  const current = slides[step];
  const Icon = current.icon;
  const isLast = step === slides.length - 1;

  const finish = () => {
    markOnboardingDone();
    onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={isHindi ? 'Stock View 360 गाइड' : 'Stock View 360 Quick Guide'}
      className="fixed inset-0 z-[90] bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4"
    >
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white shadow-2xl overflow-hidden">
        <div className="px-5 pt-4 pb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-mono font-bold text-slate-500">{current.badge}</span>
          <button
            type="button"
            onClick={finish}
            aria-label={isHindi ? 'गाइड बंद करें' : 'Skip guide'}
            className="text-xs font-semibold text-slate-500 hover:text-slate-800 inline-flex items-center gap-1"
          >
            <span>{isHindi ? 'छोड़ें' : 'Skip'}</span>
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="px-6 py-4 space-y-4">
          <div className={`w-12 h-12 rounded-2xl flex items-center justify-center shadow-sm ${current.accent}`}>
            <Icon className="w-6 h-6" />
          </div>

          <div className="space-y-2">
            <h2 className="text-lg font-extrabold text-slate-900 leading-snug">{current.title}</h2>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{current.body}</p>
          </div>

          <div className="space-y-2 pt-1">
            {current.tips.map((tip) => (
              <div
                key={tip}
                className="flex items-center gap-2 rounded-xl bg-slate-50 border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700"
              >
                <Check className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span>{tip}</span>
              </div>
            ))}
          </div>

          {step === 1 && (
            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              <Bell className="w-3.5 h-3.5 text-blue-600 shrink-0" />
              <span>
                {isHindi
                  ? 'बैकग्राउंड अलर्ट के लिए Settings में जाकर नोटिफिकेशन चालू करें।'
                  : 'Turn on notifications in Settings anytime for background price alerts.'}
              </span>
            </div>
          )}

          {step === 2 && (
            <div className="flex items-center gap-2 text-[11px] text-slate-500">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
              <span>
                {isHindi
                  ? 'आप इस गाइड को Settings से कभी भी दोबारा खोल सकते हैं।'
                  : 'You can reopen this quick guide anytime from Settings.'}
              </span>
            </div>
          )}
        </div>

        <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            {slides.map((_, idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Slide ${idx + 1}`}
                onClick={() => setStep(idx)}
                className={`h-2 rounded-full transition-all ${
                  idx === step ? 'w-6 bg-blue-600' : 'w-2 bg-slate-300'
                }`}
              />
            ))}
          </div>

          <button
            type="button"
            onClick={() => (isLast ? finish() : setStep((s) => s + 1))}
            className="min-h-[40px] px-4 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 transition-colors"
          >
            <span>
              {isLast
                ? isHindi
                  ? 'शुरू करें'
                  : 'Get Started'
                : isHindi
                  ? 'आगे'
                  : 'Next'}
            </span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};
