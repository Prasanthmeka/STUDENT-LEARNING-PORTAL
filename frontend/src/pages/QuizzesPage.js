import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { quizAPI } from '../services/api';
import StudentLayout from '../layouts/StudentLayout';
import PageHeader from '../components/layout/PageHeader';
import GoBackButton from '../components/layout/GoBackButton';
import { 
  ClipboardList, 
  Search, 
  Clock, 
  HelpCircle,
  Award,
  Lock,
  Crown
} from 'lucide-react';
import { motion } from 'framer-motion';
import SubscriptionPaywallModal from '../components/subscription/SubscriptionPaywallModal';
import LiveClassBanner from '../components/dashboard/LiveClassBanner';

const ALL_SUBJECTS = ['Telugu', 'Hindi', 'English', 'Maths', 'Physics', 'Chemistry', 'Biology', 'Social'];

const subjectsMatch = (a, b) => {
  const aNorm = (a || '').toLowerCase().trim();
  const bNorm = (b || '').toLowerCase().trim();
  return (
    aNorm === bNorm ||
    ((aNorm === 'social' || aNorm === 'social studies') &&
      (bNorm === 'social' || bNorm === 'social studies'))
  );
};

const QuizzesPage = () => {
  const navigate = useNavigate();
  const loginType = localStorage.getItem('loginType');

  // Component States
  const [quizzes, setQuizzes] = useState([]);
  const [filteredQuizzes, setFilteredQuizzes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState('all');
  const [selectedSubject, setSelectedSubject] = useState('All');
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
  const isPaidSubscriber = loginType === 'quiz' || (!isFreeTrial && subscribedList.length > 0);

  const isSubjectSubscribed = (subject) =>
    loginType === 'quiz' || (isPaidSubscriber && subscribedList.some((s) => subjectsMatch(s, subject)));

  const isQuizLocked = (quiz) => {
    if (loginType === 'quiz') return false;
    if (typeof quiz?.is_locked === 'boolean') return quiz.is_locked;
    const vis = String(quiz?.visibility || '').trim().toLowerCase();
    if (vis === 'public' || vis === 'free' || vis === 'public (free)') return false;
    return !isSubjectSubscribed(quiz?.subject);
  };

  const subjects = loginType === 'quiz'
    ? ['All', ...new Set(quizzes.map((q) => q.subject).filter(Boolean))]
    : ['All', ...ALL_SUBJECTS];

  useEffect(() => {
    fetchQuizzes();
  }, []);

  const fetchQuizzes = async () => {
    try {
      setLoading(true);
      const response = await quizAPI.getQuizzes();

      // Keep all published quizzes in the 8 standard subjects (locked ones show paywall on click)
      const allowed = ['TELUGU', 'HINDI', 'ENGLISH', 'SOCIAL', 'PHYSICS', 'CHEMISTRY', 'MATHS', 'BIOLOGY', 'SOCIAL STUDIES'];

      const filteredRaw = (response.data || []).filter((q) => {
        if (loginType === 'quiz') {
          return q.is_competitive;
        }
        // In course login, strictly do not show competitive quizzes
        if (q.is_competitive) {
          return false;
        }
        return allowed.includes(q.subject?.toUpperCase());
      });

      setQuizzes(filteredRaw);
      applyFilters(selectedFilter, selectedSubject, searchQuery, filteredRaw);
      return filteredRaw;
    } catch (error) {
      console.error('Failed to fetch quizzes:', error);
      return [];
    } finally {
      setLoading(false);
    }
  };

  const applyFilters = (status, subject, query, sourceList = quizzes) => {
    let filtered = sourceList;

    // Filter by status/duration type
    if (status === 'short') {
      filtered = filtered.filter((q) => q.time_limit_minutes <= 15);
    } else if (status === 'long') {
      filtered = filtered.filter((q) => q.time_limit_minutes > 15);
    }

    // Filter by subject
    if (subject !== 'All') {
      filtered = filtered.filter((q) => subjectsMatch(q.subject, subject));
    }

    // Filter by search query
    if (query.trim() !== '') {
      const q = query.toLowerCase();
      filtered = filtered.filter(
        (quiz) =>
          quiz.title.toLowerCase().includes(q) ||
          (quiz.description && quiz.description.toLowerCase().includes(q))
      );
    }

    setFilteredQuizzes(filtered);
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
    const val = e.target.value;
    setSearchQuery(val);
    applyFilters(selectedFilter, selectedSubject, val);
  };

  const handleSubjectChange = (subject) => {
    setSelectedSubject(subject);
    applyFilters(selectedFilter, subject, searchQuery);
  };

  const handleStatusChange = (status) => {
    setSelectedFilter(status);
    applyFilters(status, selectedSubject, searchQuery);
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

  return (
    <StudentLayout>
      {loginType !== 'quiz' && <GoBackButton />}

      {/* Page Header */}
      <PageHeader 
        title={loginType === 'quiz' ? "Competitive Quizzes" : "Course Tests & Assessments"}
        subtitle={loginType === 'quiz'
          ? "Challenge yourself with our online competitive mock exams, test your accuracy, and rank on the leaderboard."
          : "Complete auto-graded mock assessments for your subscribed courses and view your accuracy scores."}
        parentLabel={loginType === 'quiz' ? null : "Dashboard"}
        parentPath={loginType === 'quiz' ? null : "/student/dashboard"}
      />

      {/* Active Subject Google Meet Live Class Banner */}
      {loginType !== 'quiz' && (
        <LiveClassBanner subject={selectedSubject} className="mb-6" />
      )}

      {/* Mini Stats strip */}
      <div className="mb-8 max-w-xs">
        <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-saas flex items-center justify-between">
          <div className="overflow-hidden">
            <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wider block">
              {loginType === 'quiz' ? "Total Quizzes" : "Total Tests"}
            </span>
            <span className="text-xl font-black text-slate-800 dark:text-white leading-none">{quizzes.length}</span>
          </div>
          <div className="p-2.5 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900/50 text-indigo-500 dark:text-indigo-400 shrink-0">
            <ClipboardList className="w-4 h-4" />
          </div>
        </div>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-800 shadow-saas space-y-5 mb-8">
        
        {/* Search Input & Duration selector */}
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

          {/* Quick tab filters */}
          <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-955 border border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full no-scrollbar shrink-0 self-start md:self-auto">
            <button
              onClick={() => handleStatusChange('all')}
              className={`py-2 px-4 rounded-xl text-xs font-bold transition-smooth whitespace-nowrap ${
                selectedFilter === 'all' 
                  ? 'bg-white dark:bg-slate-900 text-slate-800 dark:text-white shadow-sm' 
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
              }`}
            >
              {loginType === 'quiz' ? 'All Quizzes' : 'All Tests'}
            </button>
            <button
              onClick={() => handleStatusChange('short')}
              className={`py-2 px-4 rounded-xl text-xs font-bold transition-smooth whitespace-nowrap ${
                selectedFilter === 'short' 
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm' 
                  : 'text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400'
              }`}
            >
              ⚡ Quick (&le;15 min)
            </button>
            <button
              onClick={() => handleStatusChange('long')}
              className={`py-2 px-4 rounded-xl text-xs font-bold transition-smooth whitespace-nowrap ${
                selectedFilter === 'long' 
                  ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-455 shadow-sm' 
                  : 'text-slate-500 hover:text-rose-600 dark:hover:text-rose-400'
              }`}
            >
              📖 Comprehensive
            </button>
          </div>
        </div>

        {/* Subject Pills list */}
        <div className="space-y-1.5">
          <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block mb-2 px-1">Filter by subject</span>
          <div className="flex flex-wrap gap-2 py-1 max-h-[85px] overflow-y-auto">
            {subjects.map((sub) => {
              const locked = loginType !== 'quiz' && sub !== 'All' && !isSubjectSubscribed(sub);
              return (
                <button
                  key={sub}
                  onClick={() => handleSubjectChange(sub)}
                  className={`inline-flex items-center gap-1.5 py-2 px-4 rounded-full text-xs font-bold border transition-smooth shadow-sm tracking-wide ${getSubjectColor(sub)}`}
                >
                  {locked && <Lock className="w-3 h-3 opacity-70" />}
                  {sub === 'Social' ? 'Social Studies' : sub}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Quizzes List Grid */}
      {loading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {[1, 2, 3].map((idx) => (
            <div key={idx} className="bg-white dark:bg-slate-900 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-saas h-[220px] skeleton-pulse" />
          ))}
        </div>
      ) : filteredQuizzes.length === 0 ? (
        /* Empty / Locked State */
        loginType !== 'quiz' && !isPaidSubscriber ? (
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
            <button
              onClick={() => navigate('/student/subscription')}
              className="inline-flex items-center gap-2 mt-6 py-3 px-8 rounded-2xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-700 hover:to-purple-700 text-white font-black text-xs tracking-wide transition-smooth shadow-lg shadow-indigo-600/20"
            >
              Upgrade Subscription to Unlock Tests
            </button>
          </div>
        ) : (
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-12 text-center shadow-saas max-w-md mx-auto">
            <div className="w-16 h-16 rounded-full bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 flex items-center justify-center text-slate-400 mx-auto mb-4">
              <HelpCircle className="w-8 h-8 stroke-1.5" />
            </div>
            <h4 className="font-extrabold text-slate-800 dark:text-white text-lg leading-tight">
              {loginType === 'quiz'
                ? 'No Competitive Quizzes'
                : 'No Assessments Found'}
            </h4>
            <p className="text-xs text-slate-400 mt-2 leading-relaxed">
              {loginType === 'quiz'
                ? 'There are currently no competitive quizzes posted by the admin.'
                : 'There are no quizzes matching your filters. When new tests are published for your subscribed subjects, they will appear here!'}
            </p>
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
