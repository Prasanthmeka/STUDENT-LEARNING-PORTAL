import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  X,
  Crown,
  Lock,
  MonitorPlay,
  Sparkles,
  Zap,
  Loader2,
  AlertCircle,
  CheckCircle2,
  FileText,
  ClipboardList
} from 'lucide-react';
import { subscriptionAPI } from '../../services/api';
import { getYoutubeThumbnail } from '../../utils/youtubeHelper';

const ALL_SUBJECTS = ['Telugu', 'Hindi', 'English', 'Maths', 'Physics', 'Chemistry', 'Biology', 'Social'];

const DEFAULT_PRICES = {
  monthly: 299,
  yearly: 2499,
  subject_prices_monthly: {
    Telugu: 30,
    Hindi: 30,
    English: 30,
    Maths: 50,
    Physics: 40,
    Chemistry: 40,
    Biology: 40,
    Social: 39
  },
  subject_prices_yearly: {
    Telugu: 250,
    Hindi: 250,
    English: 250,
    Maths: 450,
    Physics: 350,
    Chemistry: 350,
    Biology: 350,
    Social: 199
  }
};

function normalizeCanonicalSubject(subject) {
  const norm = String(subject || '').trim().toLowerCase();
  if (!norm) return null;
  if (norm === 'social' || norm === 'social studies') return 'Social';
  return ALL_SUBJECTS.find((item) => item.toLowerCase() === norm) || null;
}

function formatSubjectLabel(subject) {
  const canonical = normalizeCanonicalSubject(subject);
  if (canonical === 'Social') return 'Social Studies';
  return canonical || subject || 'Premium';
}

const SubscriptionPaywallModal = ({
  isOpen,
  onClose,
  video,
  item,
  itemType = 'video',
  onSubscribed,
  inline = false
}) => {
  const navigate = useNavigate();
  const targetItem = item || video;
  const resolvedType = itemType === 'material' || itemType === 'quiz' ? itemType : 'video';

  const typeCopy = {
    video: {
      heading: 'Subscribe to watch this video',
      defaultTitle: 'Premium Video Lecture',
      nounPlural: 'videos',
      firstFeatureTitle: 'Unlock All Premium Videos',
      firstFeatureSub: 'Stream instructor-led lectures with zero restrictions.',
      yearlyFirstTitle: 'All 8 Subjects & Live Classes',
      yearlyFirstSub: 'Watch every premium recorded lesson and live session.'
    },
    material: {
      heading: 'Subscribe to view this study material',
      defaultTitle: 'Premium Study Material',
      nounPlural: 'study materials',
      firstFeatureTitle: 'Unlock All Study Materials',
      firstFeatureSub: 'Read complete PDFs, notes, and chapter workbooks.',
      yearlyFirstTitle: 'All 8 Subjects & Study PDFs',
      yearlyFirstSub: 'Read every premium notebook, guide, and workbook.'
    },
    quiz: {
      heading: 'Subscribe to attempt this quiz',
      defaultTitle: 'Premium Mock Quiz',
      nounPlural: 'quizzes',
      firstFeatureTitle: 'Unlock All Mock Quizzes',
      firstFeatureSub: 'Practice auto-graded exams with instant solutions.',
      yearlyFirstTitle: 'All 8 Subjects & Mock Tests',
      yearlyFirstSub: 'Attempt unlimited chapter tests and full mock exams.'
    }
  }[resolvedType];

  // 'monthly' (Lite / Lime Green) | 'yearly' (Pro / Cyan Mint)
  const [tier, setTier] = useState('yearly');
  // 'single' (just this video's subject) | 'all' (all 8 subjects)
  const [selectedScope, setSelectedScope] = useState('all');
  const [prices, setPrices] = useState(DEFAULT_PRICES);
  const [loadingPrices, setLoadingPrices] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [error, setError] = useState('');
  const [statusMessage, setStatusMessage] = useState('');

  const canonicalSubject = normalizeCanonicalSubject(targetItem?.subject);
  const subjectLabel = formatSubjectLabel(targetItem?.subject);

  useEffect(() => {
    if (!isOpen && !inline) return;
    setError('');
    setStatusMessage('');

    let active = true;
    const fetchPrices = async () => {
      try {
        setLoadingPrices(true);
        const response = await subscriptionAPI.getPrices();
        if (!active || !response?.data) return;
        setPrices({
          monthly:
            response.data.subscription_monthly !== undefined && response.data.subscription_monthly !== null
              ? Number(response.data.subscription_monthly)
              : DEFAULT_PRICES.monthly,
          yearly:
            response.data.subscription_yearly !== undefined && response.data.subscription_yearly !== null
              ? Number(response.data.subscription_yearly)
              : DEFAULT_PRICES.yearly,
          subject_prices_monthly:
            response.data.subject_prices_monthly || DEFAULT_PRICES.subject_prices_monthly,
          subject_prices_yearly:
            response.data.subject_prices_yearly || DEFAULT_PRICES.subject_prices_yearly
        });
      } catch (err) {
        console.warn('Could not fetch latest subscription prices, using defaults:', err);
      } finally {
        if (active) setLoadingPrices(false);
      }
    };

    fetchPrices();
    return () => {
      active = false;
    };
  }, [isOpen, inline]);

  useEffect(() => {
    if (!canonicalSubject && selectedScope === 'single') {
      setSelectedScope('all');
    }
  }, [canonicalSubject, selectedScope]);

  const isYearly = tier === 'yearly';

  // Exact accents inspired by the reference image: Lime Green (Lite/Monthly) & Cyan Mint (Pro/Yearly)
  const accent = useMemo(
    () =>
      isYearly
        ? {
            solid: '#44EDE0',
            text: 'text-[#44EDE0]',
            bg: 'bg-[#44EDE0]',
            bgHover: 'hover:bg-[#5AF5E9]',
            border: 'border-[#44EDE0]',
            softBg: 'bg-[#44EDE0]/10',
            glow: 'shadow-[0_0_24px_rgba(68,237,224,0.18)]',
            ambient: 'from-[#44EDE0]/18 via-[#44EDE0]/5 to-transparent',
            iconColor: 'text-[#44EDE0]',
            badgeLabel: 'Pro Yearly',
            planName: 'Yearly Premium'
          }
        : {
            solid: '#63F25C',
            text: 'text-[#63F25C]',
            bg: 'bg-[#63F25C]',
            bgHover: 'hover:bg-[#76F770]',
            border: 'border-[#63F25C]',
            softBg: 'bg-[#63F25C]/10',
            glow: 'shadow-[0_0_24px_rgba(99,242,92,0.18)]',
            ambient: 'from-[#63F25C]/18 via-[#63F25C]/5 to-transparent',
            iconColor: 'text-[#63F25C]',
            badgeLabel: 'Monthly',
            planName: 'Monthly Premium'
          },
    [isYearly]
  );

  const singleSubjectPrice = useMemo(() => {
    if (!canonicalSubject) return null;
    const map = isYearly ? prices.subject_prices_yearly : prices.subject_prices_monthly;
    const raw = map?.[canonicalSubject];
    return raw !== undefined && raw !== null ? Number(raw) : null;
  }, [canonicalSubject, isYearly, prices]);

  const allSubjectsPrice = isYearly ? prices.yearly : prices.monthly;
  const periodLabel = isYearly ? 'year' : 'month';

  const yearlySavingsPercent = useMemo(() => {
    const monthlyAnnualized = Number(prices.monthly || 0) * 12;
    const yearlyVal = Number(prices.yearly || 0);
    if (monthlyAnnualized <= 0 || yearlyVal >= monthlyAnnualized) return 0;
    return Math.round(((monthlyAnnualized - yearlyVal) / monthlyAnnualized) * 100);
  }, [prices.monthly, prices.yearly]);

  const formatPrice = (val) => {
    if (val === null || val === undefined || Number.isNaN(Number(val))) return '—';
    const num = Number(val);
    if (num === 0) return 'Free';
    return `\u20B9${num.toLocaleString('en-IN')}`;
  };

  const features = isYearly
    ? [
        {
          icon: Lock,
          color: 'text-[#3B82F6]',
          title: typeCopy.yearlyFirstTitle,
          subtitle: typeCopy.yearlyFirstSub
        },
        {
          icon: MonitorPlay,
          color: 'text-[#44EDE0]',
          title: 'HD Video Playlists & Notes',
          subtitle: 'Complete chapter series with study materials & PDFs.'
        },
        {
          icon: Sparkles,
          color: 'text-[#44EDE0]',
          title: 'Unlimited Mock Quizzes',
          subtitle: 'Practice exams with instant results and explanations.'
        },
        {
          icon: Zap,
          color: 'text-[#44EDE0]',
          title: 'Priority AI Doubt Assistant',
          subtitle: 'Get step-by-step help across every chapter anytime.'
        }
      ]
    : [
        {
          icon: Lock,
          color: 'text-[#63F25C]',
          title: typeCopy.firstFeatureTitle,
          subtitle: typeCopy.firstFeatureSub
        },
        {
          icon: MonitorPlay,
          color: 'text-[#63F25C]',
          title: 'Full Chapter Study Materials',
          subtitle: 'Access curated notebooks, PDFs, and revision sheets.'
        },
        {
          icon: Sparkles,
          color: 'text-[#63F25C]',
          title: 'Interactive Quizzes & Tracking',
          subtitle: 'Measure accuracy and climb the student leaderboard.'
        },
        {
          icon: Zap,
          color: 'text-[#63F25C]',
          title: 'Instant Access After Checkout',
          subtitle: 'Start learning right away on any device.'
        }
      ];

  const handleSubscribe = async () => {
    try {
      setSubmitting(true);
      setError('');
      setStatusMessage('');

      const existingPlan = localStorage.getItem('activePlan') || 'Free Trial';
      const isPaidExisting = existingPlan !== 'Free Trial' && existingPlan !== 'Expired';
      const existingSubjects = isPaidExisting
        ? JSON.parse(localStorage.getItem('subscribedSubjects') || '[]')
        : [];

      const nextSubjects =
        selectedScope === 'single' && canonicalSubject
          ? Array.from(new Set([...existingSubjects, canonicalSubject])).sort(
              (a, b) => ALL_SUBJECTS.indexOf(a) - ALL_SUBJECTS.indexOf(b)
            )
          : [...ALL_SUBJECTS];

      const response = await subscriptionAPI.createSubscription({
        subscription_type: 'premium',
        plan_name: accent.planName,
        subjects: nextSubjects
      });

      const savedSub = response?.data?.subscription;
      const finalPlan = savedSub?.active_plan || accent.planName;
      const finalSubjects = savedSub?.subscribed_subjects || nextSubjects;

      localStorage.setItem('activePlan', finalPlan);
      localStorage.setItem('subscribedSubjects', JSON.stringify(finalSubjects));

      setStatusMessage(`Subscription activated! Unlocking ${resolvedType}...`);

      if (onSubscribed) {
        await onSubscribed({
          activePlan: finalPlan,
          subscribedSubjects: finalSubjects,
          video: targetItem,
          item: targetItem
        });
      } else if (onClose) {
        onClose();
      }
    } catch (err) {
      console.error('Failed to activate subscription:', err);
      setError(
        err.response?.data?.error || err.message || 'Unable to complete subscription. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleRestore = async () => {
    try {
      setRestoring(true);
      setError('');
      setStatusMessage('');
      const subResp = await subscriptionAPI.getMySubscription();
      const subData = subResp?.data;
      const subjects = subData?.subscribed_subjects || [];
      const plan = subData?.active_plan || 'Free Trial';

      localStorage.setItem('subscribedSubjects', JSON.stringify(subjects));
      localStorage.setItem('activePlan', plan);

      const hasSubject =
        canonicalSubject &&
        subjects.some((s) => normalizeCanonicalSubject(s) === canonicalSubject);

      if (hasSubject || (subjects.length > 0 && !canonicalSubject)) {
        setStatusMessage('Active subscription restored!');
        if (onSubscribed) {
          await onSubscribed({
            activePlan: plan,
            subscribedSubjects: subjects,
            video: targetItem,
            item: targetItem
          });
        }
      } else {
        setError('No active subscription found for this subject yet.');
      }
    } catch (err) {
      setError('Could not restore subscription right now. Please try again.');
    } finally {
      setRestoring(false);
    }
  };

  const cardBody = (
    <div
      style={{ border: '1px solid rgba(255, 255, 255, 0.10)' }}
      className="relative w-full max-w-[430px] rounded-[28px] bg-[#101214] text-white shadow-[0_30px_90px_rgba(0,0,0,0.65)] overflow-hidden"
    >
      {/* Ambient top glow */}
      <div className={`pointer-events-none absolute inset-x-0 top-0 h-44 bg-gradient-to-b ${accent.ambient}`} />

      <div
        style={{ padding: '22px 22px 20px' }}
        className="relative flex flex-col gap-5 max-h-[90vh] overflow-y-auto"
      >
        {/* Top Bar: Close X + Centered Segmented Pill Toggle */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: onClose ? '36px minmax(0, 1fr) 36px' : '1fr',
            alignItems: 'center',
            gap: '12px'
          }}
        >
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close subscription dialog"
              style={{
                width: 36,
                height: 36,
                padding: 0,
                border: '1px solid rgba(255, 255, 255, 0.12)'
              }}
              className="rounded-full bg-white/[0.08] hover:bg-white/[0.15] flex items-center justify-center text-white/80 hover:text-white transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          <div
            style={{
              padding: 4,
              border: '1px solid rgba(255, 255, 255, 0.10)',
              marginLeft: 'auto',
              marginRight: 'auto',
              width: '100%',
              maxWidth: 236,
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 4
            }}
            className="rounded-full bg-[#1C1F24]"
          >
            <button
              type="button"
              onClick={() => setTier('monthly')}
              style={{ padding: '7px 12px', border: 'none' }}
              className={`rounded-full text-xs font-bold tracking-wide transition-all whitespace-nowrap ${
                !isYearly
                  ? 'bg-[#2E333B] text-white shadow-sm'
                  : 'text-white/55 hover:text-white/85 bg-transparent'
              }`}
            >
              Monthly
            </button>
            <button
              type="button"
              onClick={() => setTier('yearly')}
              style={{ padding: '7px 12px', border: 'none' }}
              className={`rounded-full text-xs font-bold tracking-wide transition-all whitespace-nowrap ${
                isYearly
                  ? 'bg-[#2E333B] text-white shadow-sm'
                  : 'text-white/55 hover:text-white/85 bg-transparent'
              }`}
            >
              Yearly
            </button>
          </div>

          {onClose && <div style={{ width: 36, height: 36 }} aria-hidden="true" />}
        </div>

        {/* Brand Header + Crown Tier Badge */}
        <div className="space-y-2.5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className={`text-[26px] font-black tracking-tight leading-none ${isYearly ? accent.text : 'text-white'}`}>
              LearnoQube
            </span>
            <span
              style={{ padding: '4px 10px' }}
              className={`inline-flex items-center gap-1.5 rounded-lg text-[11px] font-black uppercase tracking-wide text-[#0D1110] ${accent.bg}`}
            >
              <Crown className="w-3.5 h-3.5 fill-[#0D1110]" />
              {accent.badgeLabel}
            </span>
          </div>

          <div className="space-y-1.5">
            <h2 className="text-lg font-extrabold text-white tracking-tight leading-snug">
              {typeCopy.heading}
            </h2>
            {targetItem && (
              <div
                style={{ padding: 10, border: '1px solid rgba(255, 255, 255, 0.08)' }}
                className="flex items-center gap-3 rounded-2xl bg-white/[0.05]"
              >
                {resolvedType === 'video' ? (
                  <div className="relative w-14 h-10 rounded-lg overflow-hidden shrink-0 bg-black">
                    <img
                      src={getYoutubeThumbnail(targetItem)}
                      alt={targetItem.title}
                      className="w-full h-full object-cover opacity-75"
                    />
                    <div className="absolute inset-0 flex items-center justify-center bg-black/40">
                      <Lock className="w-3.5 h-3.5 text-white" />
                    </div>
                  </div>
                ) : (
                  <div
                    style={{ border: `1px solid ${accent.solid}55` }}
                    className="relative w-11 h-11 rounded-xl shrink-0 bg-white/[0.06] flex items-center justify-center"
                  >
                    {resolvedType === 'material' ? (
                      <FileText className={`w-5 h-5 ${accent.text}`} />
                    ) : (
                      <ClipboardList className={`w-5 h-5 ${accent.text}`} />
                    )}
                    <span className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[#101214] flex items-center justify-center">
                      <Lock className="w-2.5 h-2.5 text-white/85" />
                    </span>
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-bold text-white line-clamp-1 mb-0">
                    {targetItem.title || typeCopy.defaultTitle}
                  </p>
                  <p className="text-[11px] text-white/55 font-semibold truncate mb-0">
                    {subjectLabel}
                    {resolvedType === 'video' && targetItem.duration_minutes
                      ? ` \u2022 ${targetItem.duration_minutes} mins`
                      : resolvedType === 'material' && targetItem.file_type
                      ? ` \u2022 ${String(targetItem.file_type).toUpperCase()}`
                      : resolvedType === 'quiz'
                      ? `${targetItem.total_questions ? ` \u2022 ${targetItem.total_questions} Qs` : ''}${targetItem.time_limit_minutes ? ` \u2022 ${targetItem.time_limit_minutes} mins` : ''}`
                      : ''}
                  </p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Real Dynamic Yearly Savings Strip (only shown when yearly saves money) */}
        {isYearly && yearlySavingsPercent > 0 && (
          <div
            style={{ padding: '8px 12px' }}
            className="flex items-center justify-center rounded-xl bg-[#EBC168] text-[#111315] text-xs font-black tracking-wide"
          >
            Save {yearlySavingsPercent}% with the Yearly Plan
          </div>
        )}

        {/* Feature List */}
        <ul style={{ paddingLeft: 0, marginBottom: 0, listStyle: 'none' }} className="space-y-3">
          {features.map(({ icon: Icon, color, title, subtitle }) => (
            <li key={title} className="flex items-start gap-3">
              <Icon className={`w-4 h-4 mt-0.5 shrink-0 ${color}`} />
              <div className="min-w-0">
                <p className="text-[13px] font-bold text-white leading-tight mb-0">{title}</p>
                <p className="text-[11px] text-[#8E94A0] leading-snug mt-0.5 mb-0">{subtitle}</p>
              </div>
            </li>
          ))}
        </ul>

        {/* Selectable Plan Cards with Radio Indicators */}
        <div className="space-y-2.5">
          {canonicalSubject && singleSubjectPrice !== null && (
            <button
              type="button"
              onClick={() => setSelectedScope('single')}
              style={{
                padding: '14px',
                border:
                  selectedScope === 'single'
                    ? `2px solid ${accent.solid}`
                    : '2px solid rgba(255, 255, 255, 0.14)'
              }}
              className={`w-full text-left rounded-2xl transition-all flex items-center justify-between gap-3 ${
                selectedScope === 'single'
                  ? `bg-white/[0.06] ${accent.glow}`
                  : 'bg-white/[0.02] hover:bg-white/[0.04]'
              }`}
            >
              <div className="min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[13px] font-extrabold text-white">
                    {subjectLabel} Plan
                  </span>
                  <span
                    style={{ padding: '2px 8px' }}
                    className="rounded-full bg-white/[0.12] text-[10px] font-bold text-white/85"
                  >
                    1 Subject
                  </span>
                </div>
                <p className="text-[11px] text-white/65 font-medium mb-0">
                  {loadingPrices
                    ? 'Loading price...'
                    : `Access ${subjectLabel} ${typeCopy.nounPlural} for ${formatPrice(singleSubjectPrice)} /${periodLabel}`}
                </p>
              </div>

              <span
                style={{
                  border:
                    selectedScope === 'single'
                      ? `2px solid ${accent.solid}`
                      : '2px solid rgba(255, 255, 255, 0.30)'
                }}
                className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors"
              >
                {selectedScope === 'single' && (
                  <span className={`w-2.5 h-2.5 rounded-full ${accent.bg}`} />
                )}
              </span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setSelectedScope('all')}
            style={{
              padding: '14px',
              border:
                selectedScope === 'all'
                  ? `2px solid ${accent.solid}`
                  : '2px solid rgba(255, 255, 255, 0.14)'
            }}
            className={`w-full text-left rounded-2xl transition-all flex items-center justify-between gap-3 ${
              selectedScope === 'all'
                ? `bg-white/[0.06] ${accent.glow}`
                : 'bg-white/[0.02] hover:bg-white/[0.04]'
            }`}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[13px] font-extrabold text-white">
                  {isYearly ? 'Yearly All-Access' : 'Monthly All-Access'}
                </span>
                <span
                  style={{ padding: '2px 8px' }}
                  className={`rounded-full text-[10px] font-black text-[#0D1110] ${accent.bg}`}
                >
                  Best Offer
                </span>
                <span
                  style={{ padding: '2px 8px' }}
                  className="rounded-full bg-white/[0.12] text-[10px] font-bold text-white/85"
                >
                  8 Subjects
                </span>
              </div>
              <p className="text-[11px] text-white/65 font-medium mb-0">
                {loadingPrices
                  ? 'Loading price...'
                  : `Full access for just ${formatPrice(allSubjectsPrice)} /${periodLabel}`}
              </p>
            </div>

            <span
              style={{
                border:
                  selectedScope === 'all'
                    ? `2px solid ${accent.solid}`
                    : '2px solid rgba(255, 255, 255, 0.30)'
              }}
              className="w-5 h-5 rounded-full flex items-center justify-center shrink-0 transition-colors"
            >
              {selectedScope === 'all' && (
                <span className={`w-2.5 h-2.5 rounded-full ${accent.bg}`} />
              )}
            </span>
          </button>
        </div>

        {/* Status / Error Feedback */}
        {error && (
          <div
            style={{ padding: '10px 12px', border: '1px solid rgba(244, 63, 94, 0.35)' }}
            className="flex items-center gap-2 rounded-xl bg-rose-500/15 text-rose-200 text-xs font-semibold"
          >
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}
        {statusMessage && (
          <div
            style={{ padding: '10px 12px', border: '1px solid rgba(16, 185, 129, 0.35)' }}
            className="flex items-center gap-2 rounded-xl bg-emerald-500/15 text-emerald-200 text-xs font-semibold"
          >
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}

        {/* Cancel Anytime + CTA Button */}
        <div className="space-y-2.5">
          <p className="text-center text-[11px] font-semibold text-white/50 mb-0">
            Cancel anytime
          </p>
          <button
            type="button"
            disabled={submitting}
            onClick={handleSubscribe}
            style={{ padding: '14px 18px', border: 'none' }}
            className={`w-full rounded-2xl font-extrabold text-sm text-[#0D1110] transition-all flex items-center justify-center gap-2 disabled:opacity-60 ${accent.bg} ${accent.bgHover} ${accent.glow}`}
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Activating Subscription...
              </>
            ) : (
              'Continue'
            )}
          </button>
        </div>

        {/* Footer Links */}
        <div className="flex items-center justify-around text-[11px] font-medium text-white/45">
          <button
            type="button"
            style={{ border: 'none', background: 'transparent', padding: '4px 6px' }}
            onClick={() => {
              if (onClose) onClose();
              navigate('/student/subscription');
            }}
            className="hover:text-white/80 underline-offset-2 hover:underline transition-colors text-white/45"
          >
            Customize Subjects
          </button>
          <button
            type="button"
            disabled={restoring}
            style={{ border: 'none', background: 'transparent', padding: '4px 6px' }}
            onClick={handleRestore}
            className="hover:text-white/80 underline-offset-2 hover:underline transition-colors disabled:opacity-50 text-white/45"
          >
            {restoring ? 'Restoring...' : 'Restore'}
          </button>
          <button
            type="button"
            style={{ border: 'none', background: 'transparent', padding: '4px 6px' }}
            onClick={() => {
              if (onClose) onClose();
              navigate('/student/subscription');
            }}
            className="hover:text-white/80 underline-offset-2 hover:underline transition-colors text-white/45"
          >
            All Plans
          </button>
        </div>
      </div>
    </div>
  );

  if (inline) {
    return cardBody;
  }

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          style={{ padding: 16 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 18 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 18 }}
            transition={{ type: 'spring', stiffness: 260, damping: 24 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-[430px]"
          >
            {cardBody}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};

export default SubscriptionPaywallModal;
