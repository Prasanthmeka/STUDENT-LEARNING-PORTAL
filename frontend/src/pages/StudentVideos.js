import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { videoAPI } from '../services/api';
import StudentLayout from '../layouts/StudentLayout';
import { 
  Play, 
  Tv, 
  Search, 
  User, 
  Video, 
  Radio, 
  HelpCircle,
  ListVideo,
  ArrowLeft,
  ArrowRight,
  ChevronRight,
  Layers,
  Lock,
  Crown,
  ExternalLink,
  BookOpen,
  CheckCircle2,
  Sparkles,
  GraduationCap
} from 'lucide-react';
import { motion } from 'framer-motion';
import {
  getPlaylistMetaFromVideo,
  getYoutubeThumbnail
} from '../utils/youtubeHelper';
import { getSafeGoogleMeetUrl } from '../utils/googleMeetHelper';
import LiveClassBanner from '../components/dashboard/LiveClassBanner';
import SubscriptionPaywallModal from '../components/subscription/SubscriptionPaywallModal';
import { ALL_SUBJECTS, ALLOWED_SUBJECT_KEYS, SUBJECT_META, subjectsMatch } from '../constants/subjects';

const StudentVideos = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const [subscribedList, setSubscribedList] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('subscribedSubjects') || '[]');
    } catch {
      return [];
    }
  });
  const [paywallVideo, setPaywallVideo] = useState(null);

  const isSubjectSubscribed = (subject) =>
    subscribedList.some((s) => subjectsMatch(s, subject));

  const isVideoLocked = React.useCallback(
    (video) => {
      if (typeof video?.is_locked === 'boolean') return video.is_locked;
      const vis = String(video?.visibility || '').trim().toLowerCase();
      if (vis === 'public' || vis === 'free' || vis === 'public (free)') return false;
      return !subscribedList.some((s) => subjectsMatch(s, video?.subject));
    },
    [subscribedList]
  );

  // Component States
  const [videos, setVideos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedType, setSelectedType] = useState(() => {
    const typeParam = (searchParams.get('type') || '').toLowerCase();
    return ['recorded', 'live'].includes(typeParam) ? typeParam : 'all';
  });
  const [selectedPlaylist, setSelectedPlaylist] = useState(() => searchParams.get('playlist') || 'All');
  const [selectedSubject, setSelectedSubject] = useState(() => {
    const subjectParam = searchParams.get('subject');
    if (subjectParam) {
      const match = ALL_SUBJECTS.find((s) => subjectsMatch(s, subjectParam));
      if (match) return match;
    }
    return null;
  });

  useEffect(() => {
    const subjectParam = searchParams.get('subject');
    const matchedSubject = subjectParam
      ? ALL_SUBJECTS.find((s) => subjectsMatch(s, subjectParam)) || null
      : null;
    setSelectedSubject(matchedSubject);

    const playlistParam = searchParams.get('playlist') || 'All';
    setSelectedPlaylist(matchedSubject ? playlistParam : 'All');
  }, [searchParams]);

  useEffect(() => {
    fetchVideos();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fetchVideos = async () => {
    try {
      setLoading(true);
      const response = await videoAPI.getVideos();
      
      // Keep all published videos in the 8 standard subjects (locked premium ones show paywall on click)
      const filteredRaw = (response.data || [])
        .filter((v) => v.video_type === 'live' || ALLOWED_SUBJECT_KEYS.includes(v.subject?.toUpperCase()))
        .map((v) => {
          const meta = getPlaylistMetaFromVideo(v);
          const playlistKey = meta.playlistId
            ? `${meta.playlistId}::${(v.subject || '').toLowerCase().trim()}`
            : null;
          return {
            ...v,
            playlistId: meta.playlistId,
            playlistKey,
            playlistIndex: meta.playlistIndex,
            playlistTitle: meta.playlistTitle,
            cleanDescription: meta.cleanDescription
          };
        });
      
      setVideos(filteredRaw);
    } catch (error) {
      console.error('Failed to fetch videos:', error);
    } finally {
      setLoading(false);
    }
  };

  const updatePlaylistSelection = (playlistKey) => {
    setSelectedPlaylist(playlistKey);
    const nextParams = new URLSearchParams(searchParams);
    if (playlistKey && playlistKey !== 'All') {
      nextParams.set('playlist', playlistKey);
    } else {
      nextParams.delete('playlist');
    }
    setSearchParams(nextParams, { replace: true });
  };

  const handleSearch = (e) => {
    setSearchQuery(e.target.value);
  };

  const handleSelectSubject = (subject) => {
    setSelectedSubject(subject);
    setSelectedPlaylist('All');
    setSearchQuery('');
    setSelectedType('all');
    setSearchParams({ subject });
  };

  const handleBackToSubjects = () => {
    setSelectedSubject(null);
    setSelectedPlaylist('All');
    setSearchQuery('');
    setSelectedType('all');
    setSearchParams({});
  };

  const handleTypeChange = (type) => {
    setSelectedType(type);
  };

  const handlePlaylistChange = (playlistKey) => {
    updatePlaylistSelection(playlistKey);
  };

  // Per-subject stats for the subject cards view
  const subjectStats = React.useMemo(() => {
    const stats = {};
    ALL_SUBJECTS.forEach((sub) => {
      const subVideos = videos.filter((v) => subjectsMatch(sub, v.subject));
      const playlistKeys = new Set(subVideos.map((v) => v.playlistKey).filter(Boolean));
      const liveCount = subVideos.filter((v) => v.video_type === 'live').length;
      const unlockedCount = subVideos.filter((v) => !isVideoLocked(v)).length;
      stats[sub] = {
        totalVideos: subVideos.length,
        playlistCount: playlistKeys.size,
        liveCount,
        unlockedCount
      };
    });
    return stats;
  }, [videos, isVideoLocked]);

  // Videos matching current type & subject filters (before playlist grouping/search)
  const typeAndSubjectVideos = React.useMemo(() => {
    if (!selectedSubject) return [];
    return videos.filter((v) => {
      if (selectedType !== 'all' && v.video_type !== selectedType) return false;
      if (!subjectsMatch(selectedSubject, v.subject)) return false;
      return true;
    });
  }, [videos, selectedType, selectedSubject]);

  // Unique playlists available under current type & subject filters
  const availablePlaylists = React.useMemo(() => {
    const map = new Map();
    typeAndSubjectVideos.forEach((v) => {
      if (!v.playlistKey) return;
      if (!map.has(v.playlistKey)) {
        map.set(v.playlistKey, {
          key: v.playlistKey,
          id: v.playlistId,
          title: v.playlistTitle || 'Course Playlist',
          subject: v.subject,
          videos: [v]
        });
      } else {
        map.get(v.playlistKey).videos.push(v);
      }
    });

    return Array.from(map.values()).map((pl) => {
      const sorted = [...pl.videos].sort(
        (a, b) => (a.playlistIndex || 999999) - (b.playlistIndex || 999999)
      );
      const first = sorted[0];
      const totalDuration = sorted.reduce(
        (acc, item) => acc + (Number(item.duration_minutes) || 0),
        0
      );
      const lockedCount = sorted.filter((item) => isVideoLocked(item)).length;
      return {
        ...pl,
        count: sorted.length,
        lockedCount,
        isAllLocked: sorted.length > 0 && lockedCount === sorted.length,
        videos: sorted,
        coverUrl: getYoutubeThumbnail(first),
        description:
          first?.cleanDescription ||
          `Complete ${pl.subject === 'Social' ? 'Social Studies' : pl.subject} lecture series with ${sorted.length} videos.`,
        totalDuration
      };
    });
  }, [typeAndSubjectVideos, isVideoLocked]);

  const activePlaylist = React.useMemo(() => {
    if (selectedPlaylist === 'All') return null;
    return availablePlaylists.find((pl) => pl.key === selectedPlaylist) || null;
  }, [availablePlaylists, selectedPlaylist]);

  // Filtered playlist cards & standalone videos for the top-level view, or videos inside the active playlist
  const { visiblePlaylists, visibleStandaloneVideos, activePlaylistVideos } = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    if (activePlaylist) {
      const matched = q
        ? activePlaylist.videos.filter(
            (v) =>
              (v.title || '').toLowerCase().includes(q) ||
              (v.cleanDescription || v.description || '').toLowerCase().includes(q)
          )
        : activePlaylist.videos;
      return {
        visiblePlaylists: [],
        visibleStandaloneVideos: [],
        activePlaylistVideos: matched
      };
    }

    const standalone = typeAndSubjectVideos.filter((v) => !v.playlistKey);

    if (!q) {
      return {
        visiblePlaylists: availablePlaylists,
        visibleStandaloneVideos: standalone,
        activePlaylistVideos: []
      };
    }

    const matchedPlaylists = availablePlaylists.filter(
      (pl) =>
        (pl.title || '').toLowerCase().includes(q) ||
        (pl.description || '').toLowerCase().includes(q) ||
        (pl.subject || '').toLowerCase().includes(q) ||
        pl.videos.some(
          (v) =>
            (v.title || '').toLowerCase().includes(q) ||
            (v.cleanDescription || v.description || '').toLowerCase().includes(q)
        )
    );

    const matchedStandalone = standalone.filter(
      (v) =>
        (v.title || '').toLowerCase().includes(q) ||
        (v.cleanDescription || v.description || '').toLowerCase().includes(q)
    );

    return {
      visiblePlaylists: matchedPlaylists,
      visibleStandaloneVideos: matchedStandalone,
      activePlaylistVideos: []
    };
  }, [activePlaylist, availablePlaylists, typeAndSubjectVideos, searchQuery]);

  const buildBackToUrl = () => {
    const params = new URLSearchParams();
    if (selectedSubject) params.set('subject', selectedSubject);
    if (activePlaylist) params.set('playlist', activePlaylist.key);
    const qs = params.toString();
    return qs ? `/student/videos?${qs}` : '/student/videos';
  };

  const openVideoInPlayer = (video) => {
    if (isVideoLocked(video)) {
      setPaywallVideo(video);
      return;
    }
    if (video.video_type === 'live') {
      const safeMeetUrl = getSafeGoogleMeetUrl(video.live_stream_url);
      if (safeMeetUrl) {
        window.open(safeMeetUrl, '_blank', 'noopener,noreferrer');
        return;
      }
    }
    const backTo = buildBackToUrl();
    navigate(`/student/videos/${video.id}`, { state: { backTo } });
  };

  const handleSubscribedSuccess = async ({ subscribedSubjects: nextSubjects, video }) => {
    if (Array.isArray(nextSubjects)) {
      setSubscribedList(nextSubjects);
    }
    setPaywallVideo(null);
    await fetchVideos();
    if (video?.id) {
      const backTo = buildBackToUrl();
      navigate(`/student/videos/${video.id}`, { state: { backTo } });
    }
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
    ? subjectStats[selectedSubject] || { totalVideos: 0, playlistCount: 0, liveCount: 0, unlockedCount: 0 }
    : null;
  const isActiveSubjectSubscribed = selectedSubject ? isSubjectSubscribed(selectedSubject) : false;

  const totalCatalogVideos = React.useMemo(
    () => ALL_SUBJECTS.reduce((sum, sub) => sum + (subjectStats[sub]?.totalVideos || 0), 0),
    [subjectStats]
  );
  const totalLiveNow = React.useMemo(
    () => ALL_SUBJECTS.reduce((sum, sub) => sum + (subjectStats[sub]?.liveCount || 0), 0),
    [subjectStats]
  );

  return (
    <StudentLayout>
      {!selectedSubject ? (
        <div className="space-y-7">
          {/* Engaging Student Hero Banner */}
          <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-violet-600 to-purple-700 text-white p-6 sm:p-8 shadow-xl shadow-indigo-500/15">
            {/* Soft Decorative Glows */}
            <div className="absolute -top-16 -right-12 w-64 h-64 rounded-full bg-white/15 blur-3xl pointer-events-none" />
            <div className="absolute -bottom-20 left-1/3 w-64 h-64 rounded-full bg-cyan-300/20 blur-3xl pointer-events-none" />
            <GraduationCap className="hidden md:block absolute right-8 -bottom-4 w-44 h-44 text-white/10 -rotate-12 pointer-events-none" />

            <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-6">
              <div className="space-y-2.5 max-w-xl">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/15 backdrop-blur-md border border-white/20 text-[11px] font-bold tracking-wide text-white">
                  <Sparkles className="w-3.5 h-3.5 text-amber-300" />
                  Your Learning Library
                </span>
                <h1 className="text-2xl sm:text-3xl md:text-4xl font-black tracking-tight leading-tight">
                  Explore Your Subjects
                </h1>
                <p className="text-sm text-indigo-100 font-medium leading-relaxed">
                  Pick any subject card to dive into video lectures, organized playlists, and interactive live classes.
                </p>
              </div>

              {/* Compact Quick Stats Pills */}
              <div className="flex flex-wrap md:flex-col lg:flex-row items-start md:items-end lg:items-center gap-2.5 shrink-0">
                <div className="px-4 py-2.5 rounded-2xl bg-white/15 backdrop-blur-md border border-white/20 text-center min-w-[96px]">
                  <div className="text-xl font-black leading-none">{ALL_SUBJECTS.length}</div>
                  <div className="text-[11px] font-semibold text-indigo-100 mt-1">Subjects</div>
                </div>
                <div className="px-4 py-2.5 rounded-2xl bg-white/15 backdrop-blur-md border border-white/20 text-center min-w-[96px]">
                  <div className="text-xl font-black leading-none">
                    {loading ? '—' : totalCatalogVideos}
                  </div>
                  <div className="text-[11px] font-semibold text-indigo-100 mt-1">Videos</div>
                </div>
                {totalLiveNow > 0 && (
                  <div className="px-4 py-2.5 rounded-2xl bg-rose-500/90 backdrop-blur-md border border-rose-300/40 text-center min-w-[96px] shadow-md">
                    <div className="text-xl font-black leading-none flex items-center justify-center gap-1.5">
                      <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                      {totalLiveNow}
                    </div>
                    <div className="text-[11px] font-semibold text-rose-50 mt-1">Live Now</div>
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
                totalVideos: 0,
                playlistCount: 0,
                liveCount: 0,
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
                  {/* Soft decorative watermark icon */}
                  <SubjectIcon className={`absolute -right-5 -bottom-5 w-32 h-32 ${meta.watermark} -rotate-12 pointer-events-none transition-transform duration-500 group-hover:scale-110 group-hover:rotate-0`} />

                  <div className="relative z-10 w-full">
                    {/* Top row: Glossy gradient icon tile + single crisp status badge */}
                    <div className="flex items-start justify-between gap-3">
                      <div className={`w-14 h-14 rounded-2xl bg-gradient-to-br ${meta.iconGradient} text-white shadow-lg flex items-center justify-center shrink-0 transition-transform duration-300 group-hover:scale-110 group-hover:-rotate-3`}>
                        <SubjectIcon className="w-7 h-7 stroke-[2]" />
                      </div>

                      {stats.liveCount > 0 ? (
                        <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-white bg-rose-500 px-2.5 py-1 rounded-full shadow-md shadow-rose-500/25 shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                          Live
                        </span>
                      ) : subscribed ? (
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

                    {/* Bold Subject Name & Short Tagline */}
                    <div className="mt-5 space-y-1">
                      <h3 className={`text-xl font-black text-slate-900 tracking-tight leading-tight transition-colors ${meta.titleHover}`}>
                        {meta.label}
                      </h3>
                      <p className="text-xs font-semibold text-slate-500">
                        {meta.tagline}
                      </p>
                    </div>

                    {/* Clear video & playlist count chips */}
                    <div className="mt-4 flex flex-wrap items-center gap-1.5">
                      {loading ? (
                        <span className="h-6 w-24 rounded-full bg-slate-200/70 skeleton-pulse inline-block" />
                      ) : (
                        <>
                          <span className={`inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full border ${meta.pillBg}`}>
                            <Play className="w-3 h-3 fill-current" />
                            {stats.totalVideos === 0
                              ? 'Coming soon'
                              : `${stats.totalVideos} ${stats.totalVideos === 1 ? 'Video' : 'Videos'}`}
                          </span>
                          {stats.playlistCount > 0 && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-full bg-white/90 text-slate-600 border border-slate-200/80">
                              <ListVideo className="w-3 h-3" />
                              {stats.playlistCount}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                  </div>

                  {/* Interactive Bottom CTA */}
                  <div className={`relative z-10 mt-5 w-full py-2.5 px-4 rounded-2xl bg-white/90 border border-slate-200/80 flex items-center justify-between text-xs font-extrabold text-slate-700 shadow-sm transition-all duration-300 ${meta.ctaHover}`}>
                    <span>Explore Lessons</span>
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
                      ? 'Loading videos...'
                      : `${activeSubjectStats?.totalVideos || 0} ${activeSubjectStats?.totalVideos === 1 ? 'video' : 'videos'}${
                          activeSubjectStats?.playlistCount > 0
                            ? ` · ${activeSubjectStats.playlistCount} ${activeSubjectStats.playlistCount === 1 ? 'playlist' : 'playlists'}`
                            : ''
                        } · ${activeSubjectMeta?.tagline || 'Course lectures & live classes'}`}
                  </p>
                </div>
              </div>

              {/* Clean White Embedded Search */}
              <div className="relative w-full lg:w-72 shrink-0">
                <Search className="absolute top-1/2 left-3.5 w-4 h-4 -translate-y-1/2 text-slate-400" />
                <input 
                  type="text" 
                  value={searchQuery}
                  onChange={handleSearch}
                  placeholder={`Search ${activeSubjectLabel} videos...`} 
                  className="w-full pl-10 pr-4 py-2.5 text-xs font-semibold rounded-2xl border border-white/30 bg-white/95 text-slate-800 placeholder-slate-400 focus:outline-none focus:bg-white focus:ring-4 focus:ring-white/30 shadow-md transition-all"
                />
              </div>
            </div>
          </div>

          {/* Active Subject Google Meet Live Class Banner */}
          <LiveClassBanner
            subject={selectedSubject}
            onUnlockClick={(item) => setPaywallVideo(item)}
          />

          {/* Slim Type & Playlist Filter Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200/80 self-start">
              <button
                onClick={() => handleTypeChange('all')}
                className={`flex items-center gap-1.5 py-1.5 px-3.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                  selectedType === 'all' 
                    ? 'bg-white text-slate-900 shadow-sm' 
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Tv className="w-3.5 h-3.5" />
                All
              </button>
              <button
                onClick={() => handleTypeChange('recorded')}
                className={`flex items-center gap-1.5 py-1.5 px-3.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                  selectedType === 'recorded' 
                    ? 'bg-white text-indigo-600 shadow-sm' 
                    : 'text-slate-500 hover:text-indigo-600'
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                Recorded
              </button>
              <button
                onClick={() => handleTypeChange('live')}
                className={`flex items-center gap-1.5 py-1.5 px-3.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap ${
                  selectedType === 'live' 
                    ? 'bg-white text-rose-600 shadow-sm' 
                    : 'text-slate-500 hover:text-rose-600'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                Live
              </button>
            </div>

            {availablePlaylists.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => handlePlaylistChange('All')}
                  className={`py-1.5 px-3 rounded-lg text-xs font-bold border transition-all ${
                    selectedPlaylist === 'All'
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  All Videos
                </button>
                {availablePlaylists.map((pl) => (
                  <button
                    key={pl.key}
                    onClick={() => handlePlaylistChange(pl.key)}
                    className={`inline-flex items-center gap-1.5 py-1.5 px-3 rounded-lg text-xs font-bold border transition-all ${
                      selectedPlaylist === pl.key
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                    }`}
                  >
                    <ListVideo className="w-3.5 h-3.5" />
                    <span className="truncate max-w-[180px]">{pl.title}</span>
                    <span className="text-[10px] opacity-80">({pl.count})</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Main Grid Content */}
          {loading ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {[1, 2, 3].map((idx) => (
                <div key={idx} className="bg-white dark:bg-slate-900 rounded-3xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-saas h-[320px] skeleton-pulse" />
              ))}
            </div>
          ) : activePlaylist ? (
            /* Active Playlist Detail View: shows all videos in the clicked playlist */
            <div className="space-y-6">
              <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-6 border border-slate-200/80 dark:border-slate-800 shadow-saas flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => handlePlaylistChange('All')}
                    className="inline-flex items-center gap-1.5 text-xs font-extrabold text-indigo-600 dark:text-indigo-400 hover:underline"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    Back to {activeSubjectLabel} Videos
                  </button>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[10px] font-extrabold uppercase tracking-wider bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 px-2.5 py-1 rounded-lg border border-indigo-100 dark:border-indigo-900/40">
                  {activePlaylist.subject === 'Social' ? 'Social Studies' : activePlaylist.subject}
                </span>
                <span className="inline-flex items-center gap-1 text-[10px] font-extrabold uppercase tracking-wider bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 px-2.5 py-1 rounded-lg border border-emerald-100 dark:border-emerald-900/40">
                  <ListVideo className="w-3.5 h-3.5" />
                  {activePlaylist.count} {activePlaylist.count === 1 ? 'Video' : 'Videos'}
                </span>
              </div>
              <h2 className="font-black text-slate-800 dark:text-white text-xl sm:text-2xl tracking-tight font-sans truncate">
                {activePlaylist.title}
              </h2>
              {activePlaylist.description && (
                <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold line-clamp-2">
                  {activePlaylist.description}
                </p>
              )}
            </div>

            {activePlaylist.videos.length > 0 && (() => {
              const firstLocked = isVideoLocked(activePlaylist.videos[0]);
              return (
                <button
                  type="button"
                  onClick={() => openVideoInPlayer(activePlaylist.videos[0])}
                  className={`inline-flex items-center justify-center gap-2 py-3 px-5 rounded-2xl text-xs font-extrabold tracking-wide shadow-md transition-smooth shrink-0 ${
                    firstLocked
                      ? 'bg-[#101214] hover:bg-[#1B1F24] text-[#63F25C] border border-[#63F25C]/30'
                      : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-indigo-600/20'
                  }`}
                >
                  {firstLocked ? (
                    <>
                      <Crown className="w-4 h-4 fill-[#63F25C]" />
                      Subscribe to Watch
                    </>
                  ) : (
                    <>
                      <Play className="w-4 h-4 fill-white" />
                      Start Playlist
                    </>
                  )}
                </button>
              );
            })()}
          </div>

          {activePlaylistVideos.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-12 text-center shadow-saas max-w-md mx-auto">
              <div className="w-16 h-16 rounded-full bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 flex items-center justify-center text-slate-400 mx-auto mb-4">
                <HelpCircle className="w-8 h-8 stroke-1.5" />
              </div>
              <h4 className="font-extrabold text-slate-800 dark:text-white text-lg leading-tight">
                No Matching Videos in Playlist
              </h4>
              <p className="text-xs text-slate-400 mt-2 leading-relaxed">
                No lectures in this playlist matched your search query. Try clearing the search box!
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
              {activePlaylistVideos.map((video, idx) => {
                const coverUrl = getYoutubeThumbnail(video);
                const episodeNumber = video.playlistIndex || idx + 1;
                const locked = isVideoLocked(video);

                return (
                  <div
                    key={video.id}
                    className={`bg-white dark:bg-slate-900 rounded-3xl border shadow-saas overflow-hidden hover:-translate-y-1 transition-smooth flex flex-col h-[340px] group cursor-pointer ${
                      locked
                        ? 'border-amber-200/80 dark:border-amber-900/50 hover:border-amber-400'
                        : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-750'
                    }`}
                    onClick={() => openVideoInPlayer(video)}
                  >
                    <div className="relative h-44 bg-slate-900 overflow-hidden shrink-0">
                      <img
                        src={coverUrl}
                        alt={video.title}
                        loading="lazy"
                        className={`w-full h-full object-cover transition-smooth group-hover:scale-105 ${
                          locked ? 'opacity-55' : 'opacity-80'
                        }`}
                      />
                      <span className="absolute top-3 left-3 text-[10px] font-black uppercase tracking-wider bg-indigo-600/95 backdrop-blur-md text-white py-1 px-2.5 rounded-lg border border-indigo-400/20 shadow-md">
                        #{episodeNumber}
                      </span>
                      {locked ? (
                        <span className="absolute top-3 right-3 inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider bg-[#101214]/90 backdrop-blur-md text-[#44EDE0] py-1 px-2.5 rounded-lg border border-[#44EDE0]/40 shadow-md">
                          <Crown className="w-3 h-3 fill-[#44EDE0]" />
                          Premium
                        </span>
                      ) : video.is_premium === false && (
                        <span className="absolute top-3 right-3 inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider bg-emerald-600/95 backdrop-blur-md text-white py-1 px-2.5 rounded-lg border border-emerald-400/30 shadow-md">
                          Free
                        </span>
                      )}
                      <div className={`absolute inset-0 flex items-center justify-center transition-smooth ${
                        locked ? 'bg-black/40 opacity-100' : 'bg-black/35 opacity-0 group-hover:opacity-100'
                      }`}>
                        {locked ? (
                          <div className="flex flex-col items-center gap-1.5">
                            <div className="w-12 h-12 rounded-full bg-[#101214]/90 text-[#44EDE0] flex items-center justify-center shadow-lg border border-[#44EDE0]/50 scale-95 group-hover:scale-105 transition-smooth">
                              <Lock className="w-5 h-5" />
                            </div>
                            <span className="text-[10px] font-black uppercase tracking-wider text-white bg-black/70 px-2.5 py-0.5 rounded-full">
                              Subscribe to Watch
                            </span>
                          </div>
                        ) : (
                          <div className="w-12 h-12 rounded-full bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-600/40 border border-indigo-500 scale-90 group-hover:scale-100 transition-smooth">
                            <Play className="w-5 h-5 fill-white ml-0.5" />
                          </div>
                        )}
                      </div>
                      <span className="absolute bottom-3 right-3 text-[9px] font-black uppercase tracking-wider bg-black/60 backdrop-blur-md text-white py-1 px-2.5 rounded-lg">
                        {video.duration_minutes || 20} Mins
                      </span>
                    </div>

                    <div className="flex-1 p-5 flex flex-col justify-between">
                      <div className="space-y-1.5">
                        <h3 className="font-extrabold text-slate-800 dark:text-white text-base leading-snug line-clamp-2 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-smooth font-sans">
                          {video.title}
                        </h3>
                        <p className="text-xs text-slate-400 dark:text-slate-500 font-semibold leading-normal line-clamp-2">
                          {video.cleanDescription || video.description || "Learn fundamental subject concepts and step-by-step explanations."}
                        </p>
                      </div>

                      <div className="flex items-center justify-between border-t border-slate-50 dark:border-slate-800 pt-3 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wide">
                        <div className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-slate-300 dark:text-slate-700 shrink-0" />
                          <span>Lecture {episodeNumber}</span>
                        </div>
                        {locked ? (
                          <span className="text-emerald-600 dark:text-[#44EDE0] font-extrabold inline-flex items-center gap-1">
                            <Lock className="w-3 h-3" />
                            Unlock Video
                          </span>
                        ) : (
                          <span className="text-indigo-500 dark:text-indigo-400 font-extrabold hover:underline inline-flex items-center gap-1">
                            Stream Now
                            <Play className="w-3 h-3 fill-indigo-500 dark:fill-indigo-400" />
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : visiblePlaylists.length === 0 && visibleStandaloneVideos.length === 0 ? (
        /* Empty State */
        <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-12 text-center shadow-saas max-w-md mx-auto">
          <div className="w-16 h-16 rounded-full bg-slate-50 dark:bg-slate-950 border border-slate-100 dark:border-slate-850 flex items-center justify-center text-slate-400 mx-auto mb-4">
            <HelpCircle className="w-8 h-8 stroke-1.5" />
          </div>
          <h4 className="font-extrabold text-slate-800 dark:text-white text-lg leading-tight">
            No {activeSubjectLabel} Videos Found
          </h4>
          <p className="text-xs text-slate-400 mt-2 leading-relaxed">
            There are no {activeSubjectLabel} videos matching your current filter or search. Try clearing the search or choose another subject.
          </p>
          <div className="flex flex-wrap items-center justify-center gap-2 mt-5">
            <button
              type="button"
              onClick={handleBackToSubjects}
              className="inline-flex items-center gap-1.5 py-2.5 px-5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold text-xs tracking-wide transition-smooth"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              Back to Courses
            </button>
            {subscribedList.length === 0 && (
              <button
                type="button"
                onClick={() => navigate('/student/subscription')}
                className="inline-flex items-center gap-2 py-2.5 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs tracking-wide transition-smooth shadow-md shadow-indigo-600/10 shrink-0"
              >
                View Plans
              </button>
            )}
          </div>
        </div>
      ) : (
        <motion.div 
          variants={containerVariants}
          initial="hidden"
          animate="show"
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6"
        >
          {/* Grouped Playlist Cards */}
          {visiblePlaylists.map((playlist) => (
            <motion.div
              key={playlist.key}
              variants={cardVariants}
              whileHover={{ y: -6, boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.05), 0 8px 10px -6px rgba(0, 0, 0, 0.05)' }}
              className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-saas overflow-hidden hover:border-emerald-300 dark:hover:border-emerald-800 transition-smooth flex flex-col h-[340px] group cursor-pointer"
              onClick={() => handlePlaylistChange(playlist.key)}
            >
              <div className="relative h-44 bg-slate-900 overflow-hidden shrink-0">
                <img
                  src={playlist.coverUrl}
                  alt={playlist.title}
                  loading="lazy"
                  className="w-full h-full object-cover transition-smooth group-hover:scale-105 opacity-75"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/25 to-transparent" />

                <span className="absolute top-3 left-3 text-[9px] font-extrabold uppercase tracking-wider bg-indigo-600/90 backdrop-blur-md text-white py-1 px-2.5 rounded-lg border border-indigo-500/20 shadow-md">
                  {playlist.subject === 'Social' ? 'Social Studies' : playlist.subject}
                </span>

                <span className="absolute top-3 right-3 inline-flex items-center gap-1 text-[9px] font-extrabold uppercase tracking-wider bg-emerald-600/95 backdrop-blur-md text-white py-1 px-2.5 rounded-lg border border-emerald-400/20 shadow-md">
                  {playlist.isAllLocked ? (
                    <>
                      <Crown className="w-3 h-3 shrink-0 fill-white" />
                      Premium • {playlist.count}
                    </>
                  ) : (
                    <>
                      <ListVideo className="w-3 h-3 shrink-0" />
                      {playlist.count} {playlist.count === 1 ? 'Video' : 'Videos'}
                    </>
                  )}
                </span>

                <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-white">
                  <span className="inline-flex items-center gap-1.5 text-[10px] font-black uppercase tracking-wider bg-black/60 backdrop-blur-md py-1 px-2.5 rounded-lg">
                    <Layers className="w-3.5 h-3.5 text-emerald-400" />
                    Playlist Series
                  </span>
                  {playlist.totalDuration > 0 && (
                    <span className="text-[9px] font-black uppercase tracking-wider bg-black/60 backdrop-blur-md py-1 px-2.5 rounded-lg">
                      {playlist.totalDuration} Mins Total
                    </span>
                  )}
                </div>

                <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 group-hover:opacity-100 transition-smooth">
                  <div className="w-12 h-12 rounded-full bg-emerald-600 text-white flex items-center justify-center shadow-lg shadow-emerald-600/40 border border-emerald-400 scale-90 group-hover:scale-100 transition-smooth">
                    <ListVideo className="w-5 h-5" />
                  </div>
                </div>
              </div>

              <div className="flex-1 p-5 flex flex-col justify-between">
                <div className="space-y-1.5">
                  <h3 className="font-extrabold text-slate-800 dark:text-white text-base leading-snug line-clamp-1 group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-smooth font-sans">
                    {playlist.title}
                  </h3>
                  <p className="text-xs text-slate-400 dark:text-slate-500 font-semibold leading-normal line-clamp-2">
                    {playlist.description}
                  </p>
                </div>

                <div className="flex items-center justify-between border-t border-slate-50 dark:border-slate-800 pt-3 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wide">
                  <div className="flex items-center gap-1.5">
                    <ListVideo className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span>{playlist.count} Lectures</span>
                  </div>
                  <span className="text-emerald-600 dark:text-emerald-400 font-extrabold inline-flex items-center gap-1">
                    View Playlist
                    <ChevronRight className="w-3.5 h-3.5" />
                  </span>
                </div>
              </div>
            </motion.div>
          ))}

          {/* Standalone (Non-Playlist) Videos */}
          {visibleStandaloneVideos.map((video) => {
            const coverUrl = getYoutubeThumbnail(video);
            const isLive = video.video_type === 'live';
            const locked = isVideoLocked(video);

            return (
              <motion.div
                key={video.id}
                variants={cardVariants}
                whileHover={{ y: -6, boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.05), 0 8px 10px -6px rgba(0, 0, 0, 0.05)' }}
                className={`bg-white dark:bg-slate-900 rounded-3xl border shadow-saas overflow-hidden transition-smooth flex flex-col h-[340px] group cursor-pointer ${
                  locked
                    ? 'border-amber-200/80 dark:border-amber-900/50 hover:border-amber-400'
                    : 'border-slate-200/80 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-750'
                }`}
                onClick={() => openVideoInPlayer(video)}
              >
                {/* Thumbnail Section */}
                <div className="relative h-44 bg-slate-900 overflow-hidden shrink-0">
                  <img 
                    src={coverUrl} 
                    alt={video.title} 
                    loading="lazy"
                    className={`w-full h-full object-cover transition-smooth group-hover:scale-105 ${
                      locked ? 'opacity-55' : 'opacity-80'
                    }`}
                  />
                  {/* Subject Tag */}
                  <span className="absolute top-3 left-3 text-[9px] font-extrabold uppercase tracking-wider bg-indigo-600/90 backdrop-blur-md text-white py-1 px-2.5 rounded-lg border border-indigo-500/20 shadow-md">
                    {video.subject ? (video.subject === 'Social' ? 'Social Studies' : video.subject) : 'All Subjects'}
                  </span>

                  {/* Premium Crown / Free Tag */}
                  {locked ? (
                    <span className="absolute top-3 right-3 inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider bg-[#101214]/90 backdrop-blur-md text-[#44EDE0] py-1 px-2.5 rounded-lg border border-[#44EDE0]/40 shadow-md">
                      <Crown className="w-3 h-3 fill-[#44EDE0]" />
                      Premium
                    </span>
                  ) : video.is_premium === false && (
                    <span className="absolute top-3 right-3 inline-flex items-center gap-1 text-[9px] font-black uppercase tracking-wider bg-emerald-600/95 backdrop-blur-md text-white py-1 px-2.5 rounded-lg border border-emerald-400/30 shadow-md">
                      Free
                    </span>
                  )}

                  {/* Play / Lock overlay button */}
                  <div className={`absolute inset-0 flex items-center justify-center transition-smooth ${
                    locked ? 'bg-black/40 opacity-100' : 'bg-black/35 opacity-0 group-hover:opacity-100'
                  }`}>
                    {locked ? (
                      <div className="flex flex-col items-center gap-1.5">
                        <div className="w-12 h-12 rounded-full bg-[#101214]/90 text-[#44EDE0] flex items-center justify-center shadow-lg border border-[#44EDE0]/50 scale-95 group-hover:scale-105 transition-smooth">
                          <Lock className="w-5 h-5" />
                        </div>
                        <span className="text-[10px] font-black uppercase tracking-wider text-white bg-black/70 px-2.5 py-0.5 rounded-full">
                          Subscribe to Watch
                        </span>
                      </div>
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-indigo-600 text-white flex items-center justify-center shadow-lg shadow-indigo-600/40 border border-indigo-500 scale-90 group-hover:scale-100 transition-smooth">
                        <Play className="w-5 h-5 fill-white ml-0.5" />
                      </div>
                    )}
                  </div>

                  {/* Live badge overlay / Duration badge */}
                  {isLive ? (
                    <span className="absolute bottom-3 right-3 flex items-center gap-1.5 text-[9px] font-black uppercase tracking-wider bg-rose-500 text-white py-1 px-2.5 rounded-lg shadow-md animate-pulse">
                      <span className="w-1.5 h-1.5 rounded-full bg-white" />
                      Live Room
                    </span>
                  ) : (
                    <span className="absolute bottom-3 right-3 text-[9px] font-black uppercase tracking-wider bg-black/60 backdrop-blur-md text-white py-1 px-2.5 rounded-lg">
                      {video.duration_minutes || 20} Mins
                    </span>
                  )}
                </div>

                {/* Info Section */}
                <div className="flex-1 p-5 flex flex-col justify-between">
                  <div className="space-y-1.5">
                    <h3 className="font-extrabold text-slate-800 dark:text-white text-base leading-snug line-clamp-1 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-smooth font-sans">
                      {video.title}
                    </h3>
                    <p className="text-xs text-slate-400 dark:text-slate-500 font-semibold leading-normal line-clamp-2">
                      {video.cleanDescription || video.description || "Learn fundamental subject parameters, formulas, calculations, and analytical equations."}
                    </p>
                  </div>

                  {/* Card Bottom Meta */}
                  <div className="flex items-center justify-between border-t border-slate-50 dark:border-slate-800 pt-3 text-[10px] font-bold text-slate-400 dark:text-slate-500 uppercase tracking-wide">
                    <div className="flex items-center gap-1.5">
                      <User className="w-3.5 h-3.5 text-slate-300 dark:text-slate-700 shrink-0" />
                      <span>{locked ? 'Premium Lesson' : 'Instructor Lesson'}</span>
                    </div>
                    {locked ? (
                      <span className="text-emerald-600 dark:text-[#44EDE0] font-extrabold inline-flex items-center gap-1">
                        <Lock className="w-3 h-3" />
                        Unlock Video
                      </span>
                    ) : isLive && getSafeGoogleMeetUrl(video.live_stream_url) ? (
                      <span className="text-rose-500 font-extrabold hover:underline inline-flex items-center gap-1">
                        Join Meet
                        <ExternalLink className="w-3 h-3" />
                      </span>
                    ) : (
                      <span className="text-indigo-500 dark:text-indigo-400 font-extrabold hover:underline inline-flex items-center gap-1">
                        Stream Now
                        <Play className="w-3 h-3 fill-indigo-500 dark:fill-indigo-400" />
                      </span>
                    )}
                  </div>
                </div>
              </motion.div>
            );
          })}
        </motion.div>
      )}
        </div>
      )}

      <SubscriptionPaywallModal
        isOpen={Boolean(paywallVideo)}
        onClose={() => setPaywallVideo(null)}
        video={paywallVideo}
        onSubscribed={handleSubscribedSuccess}
      />
    </StudentLayout>
  );
};

export default StudentVideos;
