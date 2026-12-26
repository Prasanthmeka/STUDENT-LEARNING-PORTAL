import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { materialAPI } from '../services/api';
import StudentLayout from '../layouts/StudentLayout';
import MaterialViewerModal from '../components/MaterialViewerModal';
import LiveClassBanner from '../components/dashboard/LiveClassBanner';
import { 
  FileText, 
  Search, 
  Eye, 
  BookOpen,
  HelpCircle,
  FileCode,
  Files,
  Lock,
  Crown,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Sparkles,
  BookMarked
} from 'lucide-react';
import { motion } from 'framer-motion';
import SubscriptionPaywallModal from '../components/subscription/SubscriptionPaywallModal';
import {
  ALL_SUBJECTS,
  ALLOWED_SUBJECT_KEYS,
  SUBJECT_META,
  subjectsMatch
} from '../constants/subjects';

const StudentMaterials = () => {
  const [searchParams, setSearchParams] = useSearchParams();

  // Component States
  const [materials, setMaterials] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedFilter, setSelectedFilter] = useState('all');
  const [selectedSubject, setSelectedSubject] = useState(() => {
    const subjectParam = searchParams.get('subject');
    if (subjectParam) {
      const match = ALL_SUBJECTS.find((s) => subjectsMatch(s, subjectParam));
      if (match) return match;
    }
    return null;
  });
  const [activeMaterial, setActiveMaterial] = useState(null);
  const [paywallMaterial, setPaywallMaterial] = useState(null);
  const [subscribedList, setSubscribedList] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('subscribedSubjects') || '[]');
    } catch {
      return [];
    }
  });

  useEffect(() => {
    const subjectParam = searchParams.get('subject');
    const matchedSubject = subjectParam
      ? ALL_SUBJECTS.find((s) => subjectsMatch(s, subjectParam)) || null
      : null;
    setSelectedSubject(matchedSubject);
  }, [searchParams]);

  const isSubjectSubscribed = useCallback(
    (subject) => subscribedList.some((s) => subjectsMatch(s, subject)),
    [subscribedList]
  );

  const isMaterialLocked = useCallback(
    (material) => {
      if (typeof material?.is_locked === 'boolean') return material.is_locked;
      const vis = String(material?.visibility || '').trim().toLowerCase();
      if (vis === 'public' || vis === 'free' || vis === 'public (free)') return false;
      return !isSubjectSubscribed(material?.subject);
    },
    [isSubjectSubscribed]
  );

  const fetchMaterials = useCallback(async () => {
    try {
      setLoading(true);
      const response = await materialAPI.getMaterials();

      const filteredRaw = (response.data || []).filter((m) =>
        ALLOWED_SUBJECT_KEYS.includes(m.subject?.toUpperCase())
      );

      setMaterials(filteredRaw);
      return filteredRaw;
    } catch (error) {
      console.error('Failed to fetch materials:', error);
      return [];
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchMaterials();
  }, [fetchMaterials]);

  const subjectStats = useMemo(() => {
    const stats = {};
    ALL_SUBJECTS.forEach((sub) => {
      const subItems = materials.filter((m) => subjectsMatch(sub, m.subject));
      const pdfCount = subItems.filter((m) => m.file_type === 'pdf').length;
      const unlockedCount = subItems.filter((m) => !isMaterialLocked(m)).length;
      stats[sub] = {
        totalMaterials: subItems.length,
        pdfCount,
        unlockedCount
      };
    });
    return stats;
  }, [materials, isMaterialLocked]);

  const filteredMaterials = useMemo(() => {
    if (!selectedSubject) return [];
    let filtered = materials.filter((m) => subjectsMatch(selectedSubject, m.subject));

    if (selectedFilter !== 'all') {
      filtered = filtered.filter((m) => m.file_type === selectedFilter);
    }

    const q = searchQuery.trim().toLowerCase();
    if (q !== '') {
      filtered = filtered.filter(
        (m) =>
          (m.title || '').toLowerCase().includes(q) ||
          (m.description && m.description.toLowerCase().includes(q)) ||
          (m.file_name && m.file_name.toLowerCase().includes(q))
      );
    }

    return filtered;
  }, [materials, selectedSubject, selectedFilter, searchQuery]);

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

  const handleOpenMaterial = (material) => {
    if (isMaterialLocked(material)) {
      setPaywallMaterial(material);
      return;
    }
    setActiveMaterial(material);
  };

  const handleSubscribedSuccess = async ({ subscribedSubjects: nextSubjects, item }) => {
    if (Array.isArray(nextSubjects)) {
      setSubscribedList(nextSubjects);
    }
    setPaywallMaterial(null);
    const updatedList = await fetchMaterials();
    if (item?.id) {
      const unlocked = updatedList.find((m) => m.id === item.id);
      if (unlocked && !unlocked.is_locked) {
        setActiveMaterial(unlocked);
      }
    }
  };

  const handleSearch = (e) => {
    setSearchQuery(e.target.value);
  };

  const handleTypeChange = (type) => {
    setSelectedFilter(type);
  };

  const getSubjectColorBadge = (subject) => {
    const colors = {
      'Telugu': 'bg-amber-50 dark:bg-amber-955 text-amber-600 dark:text-amber-400 border-amber-100 dark:border-amber-900',
      'Hindi': 'bg-rose-50 dark:bg-rose-955 text-rose-600 dark:text-rose-400 border-rose-100 dark:border-rose-900',
      'English': 'bg-blue-50 dark:bg-blue-955 text-blue-600 dark:text-blue-400 border-blue-100 dark:border-blue-900',
      'Maths': 'bg-purple-50 dark:bg-purple-955 text-purple-600 dark:text-purple-400 border-purple-100 dark:border-purple-900',
      'Physics': 'bg-cyan-50 dark:bg-cyan-955 text-cyan-600 dark:text-cyan-400 border-cyan-100 dark:border-cyan-900',
      'Chemistry': 'bg-emerald-50 dark:bg-emerald-955 text-emerald-600 dark:text-emerald-400 border-emerald-100 dark:border-emerald-900',
      'Biology': 'bg-green-50 dark:bg-green-955 text-green-600 dark:text-green-400 border-green-100 dark:border-green-900',
      'Social Studies': 'bg-fuchsia-50 dark:bg-fuchsia-955 text-fuchsia-600 dark:text-fuchsia-400 border-fuchsia-100 dark:border-fuchsia-900',
      'Social': 'bg-fuchsia-50 dark:bg-fuchsia-955 text-fuchsia-600 dark:text-fuchsia-400 border-fuchsia-100 dark:border-fuchsia-900'
    };
    return colors[subject] || 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-100 dark:border-slate-800';
  };

  const getFileIcon = (fileType) => {
    if (fileType === 'pdf') {
      return <div className="w-12 h-12 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-rose-500 flex items-center justify-center shrink-0 shadow-sm"><FileText className="w-6 h-6" /></div>;
    }
    if (fileType === 'doc' || fileType === 'docx') {
      return <div className="w-12 h-12 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-blue-500 flex items-center justify-center shrink-0 shadow-sm"><BookOpen className="w-6 h-6" /></div>;
    }
    return <div className="w-12 h-12 rounded-2xl bg-purple-500/10 border border-purple-500/20 text-purple-500 flex items-center justify-center shrink-0 shadow-sm"><FileCode className="w-6 h-6" /></div>;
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

  const activeSubjectMeta = selectedSubject ? SUBJECT_META[selectedSubject] : null;
  const activeSubjectLabel = activeSubjectMeta?.label || selectedSubject || '';
  const ActiveSubjectIcon = activeSubjectMeta?.Icon || BookOpen;
  const activeSubjectStats = selectedSubject
    ? subjectStats[selectedSubject] || { totalMaterials: 0, pdfCount: 0, unlockedCount: 0 }
    : null;
  const isActiveSubjectSubscribed = selectedSubject ? isSubjectSubscribed(selectedSubject) : false;

  const totalCatalogMaterials = useMemo(
    () => ALL_SUBJECTS.reduce((sum, sub) => sum + (subjectStats[sub]?.totalMaterials || 0), 0),
    [subjectStats]
  );
  const totalCatalogPdfs = useMemo(
    () => ALL_SUBJECTS.reduce((sum, sub) => sum + (subjectStats[sub]?.pdfCount || 0), 0),
    [subjectStats]
  );

  return (
    <StudentLayout>
      {!selectedSubject ? (
        <div className="space-y-7">
          {/* Engaging Student Hero Banner */}
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-700 text-white p-6 sm:p-8 shadow-xl shadow-indigo-500/15">
            <div className="absolute -top-16 -right-12 w-64 h-64 rounded-full bg-white/15 blur-3xl pointer-events-none" />
            <div className="absolute -bottom-20 left-1/3 w-64 h-64 rounded-full bg-cyan-300/20 blur-3xl pointer-events-none" />
            <BookMarked className="hidden md:block absolute right-8 -bottom-4 w-44 h-44 text-white/10 -rotate-12 pointer-events-none" />

            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-2.5 max-w-xl">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-[11px] font-bold tracking-wide text-white">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  Study Library
                </span>
                <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight leading-tight">
                  Study Materials &amp; Notes
                </h1>
                <p className="text-sm text-indigo-100 font-medium leading-relaxed">
                  Pick any subject card to explore chapter PDFs, class notes, textbooks, and reference guides.
                </p>
              </div>

              <div className="flex flex-wrap md:flex-col lg:flex-row items-start md:items-end lg:items-center gap-2.5 shrink-0">
                <div className="px-4 py-2.5 rounded-2xl bg-white/15 backdrop-blur-md border border-white/20 text-center min-w-[96px]">
                  <div className="text-xl font-black leading-none">{ALL_SUBJECTS.length}</div>
                  <div className="text-[11px] font-semibold text-indigo-100 mt-1">Subjects</div>
                </div>
                <div className="px-4 py-2.5 rounded-2xl bg-white/15 backdrop-blur-md border border-white/20 text-center min-w-[96px]">
                  <div className="text-xl font-black leading-none">
                    {loading ? '—' : totalCatalogMaterials}
                  </div>
                  <div className="text-[11px] font-semibold text-indigo-100 mt-1">Materials</div>
                </div>
                {!loading && totalCatalogPdfs > 0 && (
                  <div className="px-4 py-2.5 rounded-2xl bg-white/15 backdrop-blur-md border border-white/20 text-center min-w-[96px]">
                    <div className="text-xl font-black leading-none">{totalCatalogPdfs}</div>
                    <div className="text-[11px] font-semibold text-indigo-100 mt-1">PDFs</div>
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
                totalMaterials: 0,
                pdfCount: 0,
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
                            <FileText className="w-3 h-3" />
                            {stats.totalMaterials === 0
                              ? 'Coming soon'
                              : `${stats.totalMaterials} ${stats.totalMaterials === 1 ? 'File' : 'Files'}`}
                          </span>
                          {stats.pdfCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-white/90 text-slate-600 border border-slate-200/80">
                              {stats.pdfCount} PDF
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  <div className={`relative z-10 mt-5 w-full py-2.5 px-4 rounded-2xl bg-white/90 border border-slate-200/80 flex items-center justify-between text-xs font-extrabold text-slate-700 shadow-sm transition-all duration-300 ${meta.ctaHover}`}>
                    <span>Explore Notes</span>
                    <ArrowRight className="w-4 h-4 transition-transform duration-300 group-hover:translate-x-1" />
                  </div>
                </motion.button>
              );
            })}
          </motion.div>
        </div>
      ) : (
        <div className="space-y-6">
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
                      ? 'Loading materials...'
                      : `${activeSubjectStats?.totalMaterials || 0} ${activeSubjectStats?.totalMaterials === 1 ? 'material' : 'materials'}${
                          activeSubjectStats?.pdfCount > 0 ? ` · ${activeSubjectStats.pdfCount} PDF` : ''
                        } · ${activeSubjectMeta?.tagline || 'Notes & reference guides'}`}
                  </p>
                </div>
              </div>

              <div className="relative w-full lg:w-72 shrink-0">
                <Search className="absolute top-1/2 left-3.5 w-4 h-4 -translate-y-1/2 text-slate-400" />
                <input 
                  type="text" 
                  value={searchQuery}
                  onChange={handleSearch}
                  placeholder={`Search ${activeSubjectLabel} notes...`} 
                  className="w-full pl-10 pr-4 py-2.5 text-xs font-semibold rounded-2xl border border-white/30 bg-white/95 text-slate-800 placeholder-slate-400 focus:outline-none focus:bg-white focus:ring-4 focus:ring-white/30 shadow-md transition-all"
                />
              </div>
            </div>
          </div>

          {/* Active Subject Google Meet Live Class Banner */}
          <LiveClassBanner subject={selectedSubject} />

          {/* Slim File Type Filter Bar */}
          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/80 overflow-x-auto max-w-full">
            <button
              onClick={() => handleTypeChange('all')}
              className={`flex items-center gap-1.5 py-1.5 px-3.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                selectedFilter === 'all' 
                  ? 'bg-white text-slate-900 shadow-sm' 
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Files className="w-3.5 h-3.5" />
              All
            </button>
            <button
              onClick={() => handleTypeChange('pdf')}
              className={`flex items-center gap-1.5 py-1.5 px-3.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                selectedFilter === 'pdf' 
                  ? 'bg-white text-indigo-600 shadow-sm' 
                  : 'text-slate-500 hover:text-indigo-600'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              PDFs
            </button>
            <button
              onClick={() => handleTypeChange('doc')}
              className={`flex items-center gap-1.5 py-1.5 px-3.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                selectedFilter === 'doc' 
                  ? 'bg-white text-indigo-600 shadow-sm' 
                  : 'text-slate-500 hover:text-indigo-600'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Docs
            </button>
            <button
              onClick={() => handleTypeChange('txt')}
              className={`flex items-center gap-1.5 py-1.5 px-3.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                selectedFilter === 'txt' 
                  ? 'bg-white text-indigo-600 shadow-sm' 
                  : 'text-slate-500 hover:text-indigo-600'
              }`}
            >
              <FileCode className="w-3.5 h-3.5" />
              Text/Code
            </button>
          </div>

          {/* Main Grid Content */}
          {loading ? (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="bg-white dark:bg-slate-900 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-saas h-[200px] skeleton-pulse" />
              ))}
            </div>
          ) : filteredMaterials.length === 0 ? (
            /* Empty State */
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-12 text-center shadow-saas max-w-md mx-auto">
              <div className="w-16 h-16 rounded-full bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 flex items-center justify-center text-slate-400 mx-auto mb-4">
                <HelpCircle className="w-8 h-8 stroke-1.5" />
              </div>
              <h4 className="font-extrabold text-slate-800 dark:text-white text-lg leading-tight">
                No {activeSubjectLabel} Materials Found
              </h4>
              <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                There are no {activeSubjectLabel} study notes matching your current filter or search. Try clearing the search or choose another subject.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 mt-5">
                <button
                  type="button"
                  onClick={handleBackToSubjects}
                  className="inline-flex items-center gap-1.5 py-2.5 px-5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs tracking-wide transition-smooth"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Back to Subjects
                </button>
                {subscribedList.length === 0 && (
                  <Link
                    to="/student/subscription"
                    className="inline-flex items-center gap-2 py-2.5 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs tracking-wide transition-smooth shadow-md shadow-indigo-600/10 shrink-0"
                  >
                    View Plans
                  </Link>
                )}
              </div>
            </div>
          ) : (
        <motion.div 
          variants={containerVariants}
          initial="hidden"
          animate="show"
          className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6"
        >
          {filteredMaterials.map((material) => {
            const locked = isMaterialLocked(material);
            return (
              <motion.div
                key={material.id}
                variants={cardVariants}
                whileHover={{ y: -6, boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.05), 0 8px 10px -6px rgba(0, 0, 0, 0.05)' }}
                onClick={() => handleOpenMaterial(material)}
                className={`bg-white dark:bg-slate-900 rounded-3xl border shadow-saas p-6 pb-7 transition-smooth flex flex-col justify-between h-[230px] group cursor-pointer relative overflow-hidden ${
                  locked
                    ? 'border-amber-200/80 dark:border-amber-900/50 hover:border-amber-400'
                    : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {/* Header section */}
                <div className="space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="relative shrink-0">
                        {getFileIcon(material.file_type)}
                        {locked && (
                          <span className="absolute -bottom-1 -right-1 w-5 h-5 rounded-full bg-[#101214] text-[#44EDE0] flex items-center justify-center shadow-md border border-[#44EDE0]/50">
                            <Lock className="w-2.5 h-2.5" />
                          </span>
                        )}
                      </div>
                      <div className="overflow-hidden">
                        <span className={`inline-flex px-2 py-0.5 rounded text-[9px] font-extrabold uppercase border ${getSubjectColorBadge(material.subject)}`}>
                          {material.subject === 'Social' ? 'Social Studies' : material.subject}
                        </span>
                        <span className="block text-[10px] font-black text-slate-400 dark:text-slate-500 truncate max-w-[130px] mt-1 font-sans">
                          {material.file_name}
                        </span>
                      </div>
                    </div>

                    {locked ? (
                      <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider bg-[#101214] text-[#44EDE0] py-1 px-2 rounded-lg border border-[#44EDE0]/40 shrink-0">
                        <Crown className="w-3 h-3 fill-[#44EDE0]" />
                        Premium
                      </span>
                    ) : material.is_premium === false ? (
                      <span className="inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/30 text-emerald-600 dark:text-emerald-400 py-1 px-2 rounded-lg border border-emerald-200 dark:border-emerald-900/50 shrink-0">
                        Free
                      </span>
                    ) : (
                      <span className="text-[10px] font-black text-slate-400 dark:text-slate-500 uppercase shrink-0">
                        {material.file_type?.toUpperCase()}
                      </span>
                    )}
                  </div>

                  <div className="space-y-1">
                    <h3 className="font-extrabold text-slate-800 dark:text-white text-sm leading-snug line-clamp-1 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-smooth font-sans">
                      {material.title}
                    </h3>
                    <p className="text-xs text-slate-400 dark:text-slate-500 font-semibold leading-normal line-clamp-2">
                      {material.description || "In-depth chapter notes, solutions, explanations, and workbook exercises compiled by teachers."}
                    </p>
                  </div>
                </div>

                {/* Footer view / unlock button (no download option) */}
                <div className="pt-3 border-t border-slate-50 dark:border-slate-800 mt-2 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenMaterial(material);
                    }}
                    className={`flex items-center justify-center gap-2 w-full py-2.5 rounded-xl font-bold text-xs tracking-wide transition-smooth shadow-md shrink-0 ${
                      locked
                        ? 'bg-[#101214] hover:bg-[#1B1F24] text-[#44EDE0] border border-[#44EDE0]/30'
                        : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-600/10'
                    }`}
                  >
                    {locked ? (
                      <>
                        <Lock className="w-3.5 h-3.5 shrink-0" />
                        Subscribe to View
                      </>
                    ) : (
                      <>
                        <Eye className="w-4 h-4 shrink-0" />
                        View Material
                      </>
                    )}
                  </button>
                </div>
              </motion.div>
            );
          })}
        </motion.div>
      )}
        </div>
      )}

      {activeMaterial && (
        <MaterialViewerModal
          material={activeMaterial}
          onClose={() => setActiveMaterial(null)}
        />
      )}

      <SubscriptionPaywallModal
        isOpen={Boolean(paywallMaterial)}
        onClose={() => setPaywallMaterial(null)}
        item={paywallMaterial}
        itemType="material"
        onSubscribed={handleSubscribedSuccess}
      />
    </StudentLayout>
  );
};

export default StudentMaterials;
