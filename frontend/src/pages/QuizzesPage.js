import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { quizAPI } from '../services/api';
import StudentLayout from '../layouts/StudentLayout';
import PageHeader from '../components/layout/PageHeader';
import { 
  ClipboardList, 
  Search, 
  Clock, 
  HelpCircle,
  Award,
  Lock,
  Crown,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Sparkles,
  BookOpen,
  Trophy
} from 'lucide-react';
import { motion } from 'framer-motion';
import SubscriptionPaywallModal from '../components/subscription/SubscriptionPaywallModal';
import LiveClassBanner from '../components/dashboard/LiveClassBanner';
import {
  ALL_SUBJECTS,
  ALLOWED_SUBJECT_KEYS,
  SUBJECT_META,
  subjectsMatch
} from '../constants/subjects';

const QuizzesPage = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const loginType = localStorage.getItem('loginType');
  const isQuizOnlyLogin = loginType === 'quiz';

  // Component States
  const [quizzes, setQuizzes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState('all');
  const [selectedSubject, setSelectedSubject] = useState(() => {
    if (isQuizOnlyLogin) return 'All';
    const subjectParam = searchParams.get('subject');
    if (subjectParam) {
      const match = ALL_SUBJECTS.find((s) => subjectsMatch(s, subjectParam));
      if (match) return match;
    }
    return null;
  });
  const [paywallQuiz, setPaywallQuiz] = useState(null);

  const [activePlan, setActivePlan] = useState(() => localStorage.getItem('activePlan') || 'Free Trial');
  const [subscribedList, setSubscribedList] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('subscribedSubjects') || '[]');
    } catch {
      return [];
    }
  });
  const isFreeTrial = activePlan === 'Free Trial' || activePlan === 'free' || activePlan === 'Expired';
  const isPaidSubscriber = isQuizOnlyLogin || (!isFreeTrial && subscribedList.length > 0);

  useEffect(() => {
    if (isQuizOnlyLogin) return;
    const subjectParam = searchParams.get('subject');
    const matchedSubject = subjectParam
      ? ALL_SUBJECTS.find((s) => subjectsMatch(s, subjectParam)) || null
      : null;
    setSelectedSubject(matchedSubject);
  }, [searchParams, isQuizOnlyLogin]);

  const isSubjectSubscribed = useCallback(
    (subject) =>
      isQuizOnlyLogin ||
      (isPaidSubscriber && subscribedList.some((s) => subjectsMatch(s, subject))),
    [isQuizOnlyLogin, isPaidSubscriber, subscribedList]
  );

  const isQuizLocked = useCallback(
    (quiz) => {
      if (isQuizOnlyLogin) return false;
      if (typeof quiz?.is_locked === 'boolean') return quiz.is_locked;
      const vis = String(quiz?.visibility || '').trim().toLowerCase();
      if (vis === 'public' || vis === 'free' || vis === 'public (free)') return false;
      return !isSubjectSubscribed(quiz?.subject);
    },
    [isQuizOnlyLogin, isSubjectSubscribed]
  );

  const competitiveSubjects = useMemo(
    () => ['All', ...new Set(quizzes.map((q) => q.subject).filter(Boolean))],
    [quizzes]
  );

  const fetchQuizzes = useCallback(async () => {
    try {
      setLoading(true);
      const response = await quizAPI.getQuizzes();

      const filteredRaw = (response.data || []).filter((q) => {
        if (isQuizOnlyLogin) {
          return q.is_competitive;
        }
        // In course login, strictly do not show competitive quizzes
        if (q.is_competitive) {
          return false;
        }
        return ALLOWED_SUBJECT_KEYS.includes(q.subject?.toUpperCase());
      });

      setQuizzes(filteredRaw);
      return filteredRaw;
    } catch (error) {
      console.error('Failed to fetch quizzes:', error);
      return [];
    } finally {
      setLoading(false);
    }
  }, [isQuizOnlyLogin]);

  useEffect(() => {
    fetchQuizzes();
  }, [fetchQuizzes]);

  const subjectStats = useMemo(() => {
    const stats = {};
    ALL_SUBJECTS.forEach((sub) => {
      const subItems = quizzes.filter((q) => subjectsMatch(sub, q.subject));
      const completedCount = subItems.filter((q) => !isQuizLocked(q) && q.attempt).length;
      const unlockedCount = subItems.filter((q) => !isQuizLocked(q)).length;
      stats[sub] = {
        totalQuizzes: subItems.length,
        completedCount,
        unlockedCount
      };
    });
    return stats;
  }, [quizzes, isQuizLocked]);

  const filteredQuizzes = useMemo(() => {
    if (!isQuizOnlyLogin && !selectedSubject) return [];

    let filtered = quizzes;
    if (selectedSubject && selectedSubject !== 'All') {
      filtered = filtered.filter((q) => subjectsMatch(q.subject, selectedSubject));
    }

    if (selectedFilter === 'short') {
      filtered = filtered.filter((q) => q.time_limit_minutes <= 15);
    } else if (selectedFilter === 'long') {
      filtered = filtered.filter((q) => q.time_limit_minutes > 15);
    }

    const q = searchQuery.trim().toLowerCase();
    if (q !== '') {
      filtered = filtered.filter(
        (quiz) =>
          (quiz.title || '').toLowerCase().includes(q) ||
          (quiz.description && quiz.description.toLowerCase().includes(q))
      );
    }

    return filtered;
  }, [quizzes, selectedSubject, selectedFilter, searchQuery, isQuizOnlyLogin]);

  const handleSelectSubject = (subject) => {
    setSelectedSubject(subject);
    setSelectedFilter('all');
    setSearchQuery('');
    setSearchParams({ subject });
  };

  const handleBackToSubjects = () => {
    setSelectedSubject(null);
    setSelectedFilter('all');
    setSearchQuery('');
    setSearchParams({});
  };

  const handleOpenQuiz = (quiz) => {
    if (isQuizLocked(quiz)) {
      setPaywallQuiz(quiz);
      return;
    }
    navigate(`/student/quiz/${quiz.id}`);
  };

  const handleSubscribedSuccess = async ({ activePlan: nextPlan, subscribedSubjects: nextSubjects, item }) => {
    if (nextPlan) setActivePlan(nextPlan);
    if (Array.isArray(nextSubjects)) setSubscribedList(nextSubjects);
    setPaywallQuiz(null);
    await fetchQuizzes();
    if (item?.id) {
      navigate(`/student/quiz/${item.id}`);
    }
  };

  const handleSearch = (e) => {
    setSearchQuery(e.target.value);
  };

  const handleSubjectChange = (subject) => {
    setSelectedSubject(subject);
  };

  const handleStatusChange = (status) => {
    setSelectedFilter(status);
  };

  const containerVariants = {
    hidden: {},
    show: {
      transition: { staggerChildren: 0.05 }
    }
  };

  const cardVariants = {
    hidden: { opacity: 0, y: 15 },
    show: { opacity: 1, y: 0, transition: { type: 'spring', stiffness: 80 } }
  };

  const getSubjectColor = (sub) => {
    const activeColors = {
      'All': 'bg-indigo-600 text-white shadow-indigo-600/30',
      'Telugu': 'bg-amber-500 text-white shadow-amber-500/30',
      'Hindi': 'bg-rose-500 text-white shadow-rose-500/30',
      'English': 'bg-blue-500 text-white shadow-blue-500/30',
      'Maths': 'bg-purple-500 text-white shadow-purple-500/30',
      'Physics': 'bg-cyan-500 text-white shadow-cyan-500/30',
      'Chemistry': 'bg-emerald-500 text-white shadow-emerald-500/30',
      'Biology': 'bg-green-500 text-white shadow-green-500/30',
      'Social': 'bg-fuchsia-500 text-white shadow-fuchsia-500/30'
    };
    
    if (selectedSubject === sub) {
      return activeColors[sub] || 'bg-slate-800 text-white shadow-slate-800/30';
    }
    
    return 'bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200/80 dark:border-slate-800';
  };

  const activeSubjectMeta = !isQuizOnlyLogin && selectedSubject ? SUBJECT_META[selectedSubject] : null;
  const activeSubjectLabel = activeSubjectMeta?.label || selectedSubject || '';
  const ActiveSubjectIcon = activeSubjectMeta?.Icon || BookOpen;
  const activeSubjectStats = !isQuizOnlyLogin && selectedSubject
    ? subjectStats[selectedSubject] || { totalQuizzes: 0, completedCount: 0, unlockedCount: 0 }
    : null;
  const isActiveSubjectSubscribed = !isQuizOnlyLogin && selectedSubject
    ? isSubjectSubscribed(selectedSubject)
    : false;

  const totalCatalogQuizzes = useMemo(
    () => ALL_SUBJECTS.reduce((sum, sub) => sum + (subjectStats[sub]?.totalQuizzes || 0), 0),
    [subjectStats]
  );
  const totalCompletedQuizzes = useMemo(
    () => ALL_SUBJECTS.reduce((sum, sub) => sum + (subjectStats[sub]?.completedCount || 0), 0),
    [subjectStats]
  );

  return (
    <StudentLayout>
      {!isQuizOnlyLogin && !selectedSubject ? (
        <div className="space-y-7">
          {/* Engaging Student Hero Banner */}
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-700 text-white p-6 sm:p-8 shadow-xl shadow-indigo-500/15">
            <div className="absolute -top-16 -right-12 w-64 h-64 rounded-full bg-white/15 blur-3xl pointer-events-none" />
            <div className="absolute -bottom-20 left-1/3 w-64 h-64 rounded-full bg-cyan-300/20 blur-3xl pointer-events-none" />
            <Trophy className="hidden md:block absolute right-8 -bottom-4 w-44 h-44 text-white/10 -rotate-12 pointer-events-none" />

            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-2.5 max-w-xl">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-[11px] font-bold tracking-wide text-white">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  Practice &amp; Assessments
                </span>
                <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight leading-tight">
                  Test Your Knowledge
                </h1>
                <p className="text-sm text-indigo-100 font-medium leading-relaxed">
                  Pick any subject card to take auto-graded chapter tests, track your accuracy, and boost your score.
                </p>
              </div>

              <div className="flex flex-wrap md:flex-col lg:flex-row items-start md:items-end lg:items-center gap-2.5 shrink-0">
                <div className="px-4 py-2.5 rounded-2xl bg-white/15 backdrop-blur-md border border-white/20 text-center min-w-[96px]">
                  <div className="text-xl font-black leading-none">{ALL_SUBJECTS.length}</div>
                  <div className="text-[11px] font-semibold text-indigo-100 mt-1">Subjects</div>
                </div>
                <div className="px-4 py-2.5 rounded-2xl bg-white/15 backdrop-blur-md border border-white/20 text-center min-w-[96px]">
                  <div className="text-xl font-black leading-none">
                    {loading ? '—' : totalCatalogQuizzes}
                  </div>
                  <div className="text-[11px] font-semibold text-indigo-100 mt-1">Tests</div>
                </div>
                {!loading && totalCompletedQuizzes > 0 && (
                  <div className="px-4 py-2.5 rounded-2xl bg-emerald-500/90 backdrop-blur-md border border-emerald-300/40 text-center min-w-[96px] shadow-md">
                    <div className="text-xl font-black leading-none">{totalCompletedQuizzes}</div>
                    <div className="text-[11px] font-semibold text-emerald-50 mt-1">Done</div>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Vibrant & Clean Subject Cards Grid */}
          <motion.div
            variants={containerVariants}
            initial="hidden"
            animate="show"
            className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5"
          >
            {ALL_SUBJECTS.map((sub) => {
              const meta = SUBJECT_META[sub];
              const SubjectIcon = meta.Icon;
              const stats = subjectStats[sub] || {
                totalQuizzes: 0,
                completedCount: 0,
                unlockedCount: 0
              };
              const subscribed = isSubjectSubscribed(sub);

              return (
                <motion.button
                  key={sub}
                  type="button"
                  variants={cardVariants}
                  whileHover={{ y: -6 }}
                  whileTap={{ scale: 0.98 }}
                  onClick={() => handleSelectSubject(sub)}
                  className={`relative text-left bg-gradient-to-br ${meta.cardBg} rounded-3xl border border-slate-200/80 ${meta.borderHover} shadow-sm hover:shadow-xl ${meta.glowHover} overflow-hidden transition-all duration-300 flex flex-col justify-between p-5 min-h-[235px] group cursor-pointer focus:outline-none focus:ring-4 focus:ring-indigo-500/20`}
                >
                  <SubjectIcon className={`absolute -right-5 -bottom-5 w-32 h-32 ${meta.watermark} -rotate-12 pointer-events-none transition-transform duration-500 group-hover:scale-110 group-hover:rotate-0`} />

                  <div className="relative z-10 w-full">
                    <div className="flex items-start justify-between gap-3">
                      <div className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${meta.iconGradient} text-white shadow-lg flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3`}>
                        <SubjectIcon className="w-7 h-7 stroke-[2]" />
                      </div>

                      {subscribed ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700 bg-white/90 border border-emerald-200/80 px-2.5 py-1 rounded-full shadow-sm shrink-0">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Active
                        </span>
                      ) : stats.unlockedCount > 0 ? (
                        <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 bg-white/90 border border-sky-200/80 px-2.5 py-1 rounded-full shadow-sm shrink-0">
                          Free
                        </span>
                      ) : (
                        <span className="w-8 h-8 rounded-full bg-white/90 border border-slate-200 text-slate-400 flex items-center justify-center shadow-sm shrink-0" title="Subscription required">
                          <Lock className="w-3.5 h-3.5" />
                        </span>
                      )}
                    </div>

                    <div className="mt-5 space-y-1">
                      <h3 className={`text-xl font-black text-slate-900 tracking-tight leading-tight transition-colors ${meta.titleHover}`}>
                        {meta.label}
                      </h3>
                      <p className="text-xs font-semibold text-slate-500">
                        {meta.tagline}
                      </p>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center gap-1.5">
                      {loading ? (
                        <span className="h-6 w-24 rounded-full bg-slate-200/70 skeleton-pulse inline-block" />
                      ) : (
                        <>
                          <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full border ${meta.pillBg}`}>
                            <ClipboardList className="w-3 h-3" />
                            {stats.totalQuizzes === 0
                              ? 'Coming soon'
                              : `${stats.totalQuizzes} ${stats.totalQuizzes === 1 ? 'Test' : 'Tests'}`}
                          </span>
                          {stats.completedCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200/80">
                              <CheckCircle2 className="w-3 h-3" />
                              {stats.completedCount} done
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <div className={`relative z-10 mt-5 w-full py-2.5 px-4 rounded-2xl bg-white/90 border border-slate-200/80 flex items-center justify-between text-xs font-extrabold text-slate-700 shadow-sm transition-all duration-300 ${meta.ctaHover}`}>
                    <span>Explore Tests</span>
                    <ArrowRight className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-1" />
                  </div>
                </motion.button>
              );
            })}
          </motion.div>
        </div>
      ) : (
        <div className="space-y-6">
          {isQuizOnlyLogin ? (
            <>
              {/* Page Header for Competitive Quiz Login */}
              <PageHeader
                title="Competitive Quizzes"
                subtitle="Challenge yourself with our online competitive mock exams, test your accuracy, and rank on the leaderboard."
              />

              {/* Filter Toolbar for Competitive Quiz Login */}
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-800 shadow-saas space-y-5">
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                  <div className="relative flex-grow max-w-md">
                    <Search className="absolute top-1/2 left-3.5 w-4.5 h-4.5 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={handleSearch}
                      placeholder="Search mock exams, quiz subjects, concepts..."
                      className="w-full pl-10 pr-4 py-2.5 text-xs rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-indigo-500/10 transition-smooth"
                    />
                  </div>

                  <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-slate-100 border border-slate-200 overflow-x-auto max-w-full no-scrollbar shrink-0 self-start md:self-auto">
                    <button
                      onClick={() => handleStatusChange('all')}
                      className={`py-2 px-4 rounded-xl text-xs font-bold transition-smooth whitespace-nowrap ${
                        selectedFilter === 'all' ? 'bg-white text-slate-800 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      All Quizzes
                    </button>
                    <button
                      onClick={() => handleStatusChange('short')}
                      className={`py-2 px-4 rounded-xl text-xs font-bold transition-smooth whitespace-nowrap ${
                        selectedFilter === 'short' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-indigo-600'
                      }`}
                    >
                      ⚡ Quick (&le;15 min)
                    </button>
                    <button
                      onClick={() => handleStatusChange('long')}
                      className={`py-2 px-4 rounded-xl text-xs font-bold transition-smooth whitespace-nowrap ${
                        selectedFilter === 'long' ? 'bg-white text-rose-600 shadow-sm' : 'text-slate-500 hover:text-rose-600'
                      }`}
                    >
                      📖 Comprehensive
                    </button>
                  </div>
                </div>

                {competitiveSubjects.length > 1 && (
                  <div className="flex flex-wrap gap-2 py-1">
                    {competitiveSubjects.map((sub) => (
                      <button
                        key={sub}
                        onClick={() => handleSubjectChange(sub)}
                        className={`inline-flex items-center gap-1.5 py-2 px-4 rounded-full text-xs font-bold border transition-smooth shadow-sm tracking-wide ${getSubjectColor(sub)}`}
                      >
                        {sub === 'Social' ? 'Social Studies' : sub}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <>
              {/* Clean Back Link */}
              <button
                type="button"
                onClick={handleBackToSubjects}
                className="inline-flex items-center gap-2 py-2 px-3.5 rounded-xl bg-white border border-slate-200/90 text-xs font-bold text-slate-600 hover:text-indigo-600 hover:border-indigo-200 shadow-sm transition-all"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to Subjects
              </button>

              {/* Vibrant Subject Header Banner with Embedded Search */}
              <div className={`relative overflow-hidden rounded-3xl bg-gradient-to-r ${activeSubjectMeta?.heroBg || 'from-indigo-600 to-purple-600'} text-white shadow-xl p-6 sm:p-7`}>
                <div className="absolute -top-12 -right-10 w-52 h-52 rounded-full bg-white/15 blur-2xl pointer-events-none" />
                <ActiveSubjectIcon className="hidden md:block absolute right-10 -bottom-6 w-40 h-40 text-white/10 -rotate-12 pointer-events-none" />

                <div className="relative z-10 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-16 h-16 rounded-2xl bg-white/20 backdrop-blur-md border border-white/30 flex items-center justify-center shrink-0 shadow-lg">
                      <ActiveSubjectIcon className="w-8 h-8 stroke-[2] text-white" />
                    </div>
                    <div className="min-w-0 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-2xl sm:text-3xl font-black text-white tracking-tight truncate">
                          {activeSubjectLabel}
                        </h2>
                        {isActiveSubjectSubscribed ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-900 bg-emerald-300/95 px-2.5 py-0.5 rounded-full shadow-sm">
                            <CheckCircle2 className="w-3 h-3" />
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-900 bg-amber-300/95 px-2.5 py-0.5 rounded-full shadow-sm">
                            <Lock className="w-3 h-3" />
                            {activeSubjectStats?.unlockedCount > 0 ? 'Free Preview' : 'Locked'}
                          </span>
                        )}
                      </div>
                      <p className="text-xs sm:text-sm font-medium text-white/90">
                        {loading
                          ? 'Loading tests...'
                          : `${activeSubjectStats?.totalQuizzes || 0} ${activeSubjectStats?.totalQuizzes === 1 ? 'test' : 'tests'}${
                              activeSubjectStats?.completedCount > 0 ? ` · ${activeSubjectStats.completedCount} completed` : ''
                            } · ${activeSubjectMeta?.tagline || 'Auto-graded assessments'}`}
                      </p>
                    </div>
                  </div>

                  <div className="relative w-full lg:w-72 shrink-0">
                    <Search className="absolute top-1/2 left-3.5 w-4 h-4 -translate-y-1/2 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={handleSearch}
                      placeholder={`Search ${activeSubjectLabel} tests...`}
                      className="w-full pl-10 pr-4 py-2.5 text-xs font-semibold rounded-2xl border border-white/30 bg-white/95 text-slate-800 placeholder-slate-400 focus:outline-none focus:bg-white focus:ring-4 focus:ring-white/30 shadow-md transition-all"
                    />
                  </div>
                </div>
              </div>

              {/* Active Subject Google Meet Live Class Banner */}
              <LiveClassBanner subject={selectedSubject} />

              {/* Slim Duration Filter Bar */}
              <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/80 overflow-x-auto max-w-full">
                <button
                  onClick={() => handleStatusChange('all')}
                  className={`py-1.5 px-3.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                    selectedFilter === 'all' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  All Tests
                </button>
                <button
                  onClick={() => handleStatusChange('short')}
                  className={`py-1.5 px-3.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                    selectedFilter === 'short' ? 'bg-white text-indigo-600 shadow-sm' : 'text-slate-500 hover:text-indigo-600'
                  }`}
                >
                  ⚡ Quick (&le;15 min)
                </button>
                <button
                  onClick={() => handleStatusChange('long')}
                  className={`py-1.5 px-3.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                    selectedFilter === 'long' ? 'bg-white text-rose-600 shadow-sm' : 'text-slate-500 hover:text-rose-600'
                  }`}
                >
                  📖 Comprehensive
                </button>
              </div>
            </>
          )}

          {/* Main Quizzes List Grid */}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="bg-white dark:bg-slate-900 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-saas h-[220px] skeleton-pulse" />
              ))}
            </div>
          ) : filteredQuizzes.length === 0 ? (
            /* Empty / Locked State */
            !isQuizOnlyLogin && !isPaidSubscriber && (activeSubjectStats?.totalQuizzes || 0) === 0 ? (
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-10 md:p-12 text-center shadow-saas max-w-lg mx-auto">
                <div className="w-16 h-16 rounded-2xl bg-amber-50 dark:bg-amber-955/30 border border-amber-200 dark:border-amber-900/40 flex items-center justify-center text-amber-500 mx-auto mb-4 shadow-sm">
                  <Lock className="w-8 h-8 stroke-2" />
                </div>
                <div className="inline-block px-3 py-1 rounded-full bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-400 font-extrabold text-[10px] uppercase tracking-wider mb-2">
                  Subscription Required
                </div>
                <h4 className="font-black text-slate-850 dark:text-white text-xl leading-tight font-sans">
                  Mock Tests are for Subscribed Students Only
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-2.5 leading-relaxed max-w-md mx-auto">
                  You are currently on the Free Trial. Auto-graded chapter tests, mock diagnostic exams, and accuracy reports are exclusive to students with an active paid subscription.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2 mt-6">
                  <button
                    type="button"
                    onClick={handleBackToSubjects}
                    className="inline-flex items-center gap-1.5 py-3 px-5 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs tracking-wide transition-smooth"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to Subjects
                  </button>
                  <button
                    onClick={() => navigate('/student/subscription')}
                    className="inline-flex items-center gap-2 py-3 px-7 rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-black text-xs tracking-wide transition-smooth shadow-lg shadow-indigo-600/20"
                  >
                    Upgrade Subscription
                  </button>
                </div>
              </div>
            ) : (
              <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-12 text-center shadow-saas max-w-md mx-auto">
                <div className="w-16 h-16 rounded-full bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 flex items-center justify-center text-slate-400 mx-auto mb-4">
                  <HelpCircle className="w-8 h-8 stroke-1.5" />
                </div>
                <h4 className="font-extrabold text-slate-800 dark:text-white text-lg leading-tight">
                  {isQuizOnlyLogin
                    ? 'No Competitive Quizzes'
                    : `No ${activeSubjectLabel} Tests Found`}
                </h4>
                <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                  {isQuizOnlyLogin
                    ? 'There are currently no competitive quizzes posted by the admin.'
                    : `There are no ${activeSubjectLabel} tests matching your current filter or search. Try clearing the search or choose another subject.`}
                </p>
                {!isQuizOnlyLogin && (
                  <button
                    type="button"
                    onClick={handleBackToSubjects}
                    className="inline-flex items-center gap-1.5 mt-5 py-2.5 px-5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs tracking-wide transition-smooth"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Back to Subjects
                  </button>
                )}
              </div>
            )
          ) : (
        <motion.div 
          variants={containerVariants}
          initial="hidden"
          animate="show"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
        >
          {filteredQuizzes.map((quiz) => {
            const locked = isQuizLocked(quiz);
            return (
            <motion.div
              key={quiz.id}
              variants={cardVariants}
              whileHover={{ y: -6, boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.05), 0 8px 10px -6px rgba(0, 0, 0, 0.05)' }}
              className={`bg-white dark:bg-slate-900 rounded-3xl border shadow-saas p-6 transition-smooth flex flex-col justify-between h-[235px] group cursor-pointer ${
                locked
                  ? 'border-amber-200/80 dark:border-amber-900/50 hover:border-amber-400'
                  : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
              }`}
              onClick={() => handleOpenQuiz(quiz)}
            >
              <div className="space-y-3">
                {/* Subject badge and question counts */}
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-[9px] font-extrabold uppercase tracking-wider bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/50 text-indigo-500 dark:text-indigo-400 px-2 py-0.5 rounded-md">
                      {quiz.subject === 'Social' ? 'Social Studies' : quiz.subject}
                    </span>
                    {locked ? (
                      <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider bg-[#101214] text-[#44EDE0] px-2 py-0.5 rounded-md border border-[#44EDE0]/40">
                        <Crown className="w-2.5 h-2.5 fill-[#44EDE0]" />
                        Premium
                      </span>
                    ) : quiz.is_premium === false && (
                      <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900/50 text-emerald-600 dark:text-emerald-400 px-2 py-0.5 rounded-md">
                        Free
                      </span>
                    )}
                    {quiz.is_competitive && (
                      <span className="text-[9px] font-black uppercase tracking-wider bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900/50 text-amber-600 dark:text-amber-400 px-2 py-0.5 rounded-md shadow-sm">
                        🏆 Competitive
                      </span>
                    )}
                    {!locked && quiz.attempt && (
                      <span className="inline-flex items-center gap-0.5 text-[9.5px] font-black uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-100 dark:border-emerald-900/50 text-emerald-600 dark:text-emerald-450 px-2 py-0.5 rounded-md shadow-sm">
                        ✓ Completed
                      </span>
                    )}
                  </div>
                  <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 shrink-0">
                    {quiz.total_questions || 5} Questions
                  </span>
                </div>

                <div className="space-y-1">
                  <h4 className="font-extrabold text-slate-800 dark:text-white text-base leading-snug line-clamp-1 group-hover:text-indigo-600 dark:group-hover:text-indigo-455 transition-smooth font-sans">
                    {quiz.title}
                  </h4>
                  <p className="text-xs text-slate-400 dark:text-slate-500 font-semibold leading-normal line-clamp-2">
                    {quiz.description || "A standard diagnostic test evaluating conceptual knowledge of formulas and reasoning queries."}
                  </p>
                </div>
              </div>

              {/* Bottom specs and Start / Unlock button */}
              <div className="flex items-center justify-between border-t border-slate-50 dark:border-slate-800 pt-4 mt-2 gap-2">
                <div className="flex items-center gap-3 text-[10px] font-black text-slate-500 dark:text-slate-500 uppercase tracking-wide">
                  <span className="flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                    {quiz.time_limit_minutes || 15} Mins
                  </span>
                  <span className="flex items-center gap-1">
                    <Award className="w-3.5 h-3.5 text-slate-400 dark:text-slate-500" />
                    Min {quiz.passing_score || 50}%
                  </span>
                </div>

                {locked ? (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenQuiz(quiz);
                    }}
                    className="inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl bg-[#101214] hover:bg-[#1B1F24] text-[#44EDE0] border border-[#44EDE0]/30 font-bold text-xs tracking-wide transition-smooth shrink-0"
                  >
                    <Lock className="w-3.5 h-3.5" />
                    Unlock Quiz
                  </button>
                ) : quiz.attempt ? (
                  <a 
                    href={`/student/quiz/${quiz.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="py-2 px-4 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 group-hover:bg-emerald-600 group-hover:text-white text-emerald-600 dark:text-emerald-400 font-bold text-xs tracking-wide transition-smooth shrink-0"
                  >
                    View Results
                  </a>
                ) : (
                  <a 
                    href={`/student/quiz/${quiz.id}`}
                    onClick={(e) => e.stopPropagation()}
                    className="py-2 px-4 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 group-hover:bg-indigo-600 group-hover:text-white text-indigo-600 dark:text-indigo-400 font-bold text-xs tracking-wide transition-smooth shrink-0"
                  >
                    Start Quiz
                  </a>
                )}
              </div>
            </motion.div>
            );
          })}
        </motion.div>
      )}
        </div>
      )}

      <SubscriptionPaywallModal
        isOpen={Boolean(paywallQuiz)}
        onClose={() => setPaywallQuiz(null)}
        item={paywallQuiz}
        itemType="quiz"
        onSubscribed={handleSubscribedSuccess}
      />
    </StudentLayout>
  );
};

export default QuizzesPage;
