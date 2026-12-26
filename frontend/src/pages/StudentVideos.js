import React, { useState, useEffect } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { videoAPI } from '../services/api';
import StudentLayout from '../layouts/StudentLayout';
import PageHeader from '../components/layout/PageHeader';
import GoBackButton from '../components/layout/GoBackButton';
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
  ChevronRight,
  Layers,
  Lock,
  Crown,
  ExternalLink
} from 'lucide-react';
import { motion } from 'framer-motion';
import {
  getPlaylistMetaFromVideo,
  getYoutubeThumbnail
} from '../utils/youtubeHelper';
import { getSafeGoogleMeetUrl } from '../utils/googleMeetHelper';
import LiveClassBanner from '../components/dashboard/LiveClassBanner';
import SubscriptionPaywallModal from '../components/subscription/SubscriptionPaywallModal';

const ALL_SUBJECTS = ['Telugu', 'Hindi', 'English', 'Maths', 'Physics', 'Chemistry', 'Biology', 'Social'];

const StudentVideos = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const subjectsMatch = (a, b) => {
    const aNorm = (a || '').toLowerCase().trim();
    const bNorm = (b || '').toLowerCase().trim();
    return (
      aNorm === bNorm ||
      ((aNorm === 'social' || aNorm === 'social studies') &&
        (bNorm === 'social' || bNorm === 'social studies'))
    );
  };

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

  const subjects = ['All', ...ALL_SUBJECTS];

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
    return 'All';
  });

  useEffect(() => {
    const playlistParam = searchParams.get('playlist') || 'All';
    setSelectedPlaylist(playlistParam);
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
      const allowed = ['TELUGU', 'HINDI', 'ENGLISH', 'SOCIAL', 'PHYSICS', 'CHEMISTRY', 'MATHS', 'BIOLOGY', 'SOCIAL STUDIES'];

      const filteredRaw = (response.data || [])
        .filter((v) => v.video_type === 'live' || allowed.includes(v.subject?.toUpperCase()))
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

  const handleSubjectChange = (subject) => {
    setSelectedSubject(subject);
    updatePlaylistSelection('All');
  };

  const handleTypeChange = (type) => {
    setSelectedType(type);
  };

  const handlePlaylistChange = (playlistKey) => {
    updatePlaylistSelection(playlistKey);
  };

  // Videos matching current type & subject filters (before playlist grouping/search)
  const typeAndSubjectVideos = React.useMemo(() => {
    return videos.filter((v) => {
      if (selectedType !== 'all' && v.video_type !== selectedType) return false;
      if (selectedSubject !== 'All' && !subjectsMatch(selectedSubject, v.subject)) return false;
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
    const backTo = activePlaylist
      ? `/student/videos?playlist=${encodeURIComponent(activePlaylist.key)}`
      : '/student/videos';
    navigate(`/student/videos/${video.id}`, { state: { backTo } });
  };

  const handleSubscribedSuccess = async ({ subscribedSubjects: nextSubjects, video }) => {
    if (Array.isArray(nextSubjects)) {
      setSubscribedList(nextSubjects);
    }
    setPaywallVideo(null);
    await fetchVideos();
    if (video?.id) {
      const backTo = activePlaylist
        ? `/student/videos?playlist=${encodeURIComponent(activePlaylist.key)}`
        : '/student/videos';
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

  // Render Category filter badges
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
      <GoBackButton />
      
      {/* Header wrapper component */}
      <PageHeader 
        title="Video Lessons & Live Classes"
        subtitle="Stream dynamic subject tutorials, view archived lectures, or join active interactive rooms."
        parentLabel="Dashboard"
        parentPath="/student/dashboard"
      />

      {/* Active Subject Google Meet Live Class Banner */}
      <LiveClassBanner
        subject={selectedSubject}
        className="mb-6"
        onUnlockClick={(item) => setPaywallVideo(item)}
      />

      {/* Toolbar / Search / Filter section */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-800 shadow-saas space-y-5 mb-8">
        
        {/* Search Bar & Type Tabs */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* Search bar wrapper */}
          <div className="relative flex-grow max-w-md">
            <Search className="absolute top-1/2 left-3.5 w-4.5 h-4.5 -translate-y-1/2 text-slate-400" />
            <input 
              type="text" 
              value={searchQuery}
              onChange={handleSearch}
              placeholder="Search lectures, topics, concepts..." 
              className="w-full pl-10 pr-4 py-2.5 text-xs rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-900 focus:ring-4 focus:ring-indigo-500/10 transition-smooth"
            />
          </div>

          {/* Type filters tabs (SaaS selector button group) */}
          <div className="flex items-center gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-955 border border-slate-200 dark:border-slate-800 overflow-x-auto max-w-full no-scrollbar shrink-0 self-start md:self-auto">
            <button
              onClick={() => handleTypeChange('all')}
              className={`flex items-center gap-2 py-2 px-4 rounded-xl text-xs font-bold transition-smooth whitespace-nowrap ${
                selectedType === 'all' 
                  ? 'bg-white dark:bg-slate-900 text-slate-800 dark:text-white shadow-sm' 
                  : 'text-slate-500 hover:text-slate-800 dark:hover:text-white'
              }`}
            >
              <Tv className="w-4 h-4" />
              All
            </button>
            <button
              onClick={() => handleTypeChange('recorded')}
              className={`flex items-center gap-2 py-2 px-4 rounded-xl text-xs font-bold transition-smooth whitespace-nowrap ${
                selectedType === 'recorded' 
                  ? 'bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-sm' 
                  : 'text-slate-500 hover:text-indigo-600 dark:hover:text-indigo-400'
              }`}
            >
              <Video className="w-4 h-4" />
              Recorded
            </button>
            <button
              onClick={() => handleTypeChange('live')}
              className={`flex items-center gap-2 py-2 px-4 rounded-xl text-xs font-bold transition-smooth whitespace-nowrap ${
                selectedType === 'live' 
                  ? 'bg-white dark:bg-slate-900 text-rose-600 dark:text-rose-400 shadow-sm' 
                  : 'text-slate-500 hover:text-rose-600 dark:hover:text-rose-400'
              }`}
            >
              <Radio className="w-4 h-4" />
              Live Rooms
            </button>
          </div>
        </div>

        {/* Subject Pills horizontal scroll list */}
        <div className="space-y-1.5">
          <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block mb-2 px-1">Filter by subject</span>
          <div className="flex flex-wrap gap-2 py-1 max-h-[85px] overflow-y-auto">
            {subjects.map((sub) => {
              const locked = sub !== 'All' && !isSubjectSubscribed(sub);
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

        {/* Playlist Filter Pills (shown when playlists exist) */}
        {availablePlaylists.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <span className="text-[9px] font-black text-indigo-500 uppercase tracking-widest flex items-center gap-1.5 mb-2 px-1">
              <ListVideo className="w-3.5 h-3.5" />
              Filter by Playlist
            </span>
            <div className="flex flex-wrap gap-2 py-1">
              <button
                onClick={() => handlePlaylistChange('All')}
                className={`py-1.5 px-3.5 rounded-full text-xs font-bold border transition-smooth ${
                  selectedPlaylist === 'All'
                    ? 'bg-indigo-600 text-white border-indigo-600 shadow-sm'
                    : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                All Videos
              </button>
              {availablePlaylists.map((pl) => (
                <button
                  key={pl.key}
                  onClick={() => handlePlaylistChange(pl.key)}
                  className={`inline-flex items-center gap-1.5 py-1.5 px-3.5 rounded-full text-xs font-bold border transition-smooth ${
                    selectedPlaylist === pl.key
                      ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                      : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <ListVideo className="w-3.5 h-3.5" />
                  <span className="truncate max-w-[200px]">{pl.title}</span>
                  <span className="text-[10px] opacity-80">({pl.count})</span>
                </button>
              ))}
            </div>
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
                Back to All Playlists & Videos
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
            No Videos Found
          </h4>
          <p className="text-xs text-slate-400 mt-2 leading-relaxed">
            There are no recorded lessons or live classes matching your current subject filter or search keyword. Try selecting another topic!
          </p>
          {subscribedList.length === 0 && (
            <button
              type="button"
              onClick={() => navigate('/student/subscription')}
              className="inline-flex items-center gap-2 mt-5 py-2.5 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs tracking-wide transition-smooth shadow-md shadow-indigo-600/10 shrink-0"
            >
              View Subscription Plans
            </button>
          )}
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
