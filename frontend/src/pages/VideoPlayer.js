import React, { useState, useEffect } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { videoAPI } from '../services/api';
import { useAuth } from '../context/AuthContext';
import StudentLayout from '../layouts/StudentLayout';
import AdminLayout from '../layouts/AdminLayout';
import PageHeader from '../components/layout/PageHeader';
import GoBackButton from '../components/layout/GoBackButton';
import { 
  HelpCircle, 
  Edit3,
  ListVideo,
  ChevronLeft,
  ChevronRight,
  Play,
  Lock,
  ExternalLink,
  Video
} from 'lucide-react';
import {
  getYoutubeId,
  getPlaylistMetaFromVideo,
  getYoutubeThumbnail
} from '../utils/youtubeHelper';
import { getSafeGoogleMeetUrl } from '../utils/googleMeetHelper';
import CustomYouTubePlayer from '../components/video/CustomYouTubePlayer';
import SubscriptionPaywallModal from '../components/subscription/SubscriptionPaywallModal';

const VideoPlayer = () => {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const isAdmin = user?.role === 'admin' || location.pathname.startsWith('/admin');

  // Component States
  const [video, setVideo] = useState(null);
  const [playlistVideos, setPlaylistVideos] = useState([]);
  const [playlistMeta, setPlaylistMeta] = useState({ playlistId: null, playlistIndex: null, playlistTitle: null, cleanDescription: '' });
  const [sidebarTab, setSidebarTab] = useState('notes'); // 'playlist' | 'notes'
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [lockedVideo, setLockedVideo] = useState(null);
  const [paywallTargetVideo, setPaywallTargetVideo] = useState(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [notes, setNotes] = useState('');

  useEffect(() => {
    const fetchVideo = async () => {
      try {
        setLoading(true);
        setError(null);
        setLockedVideo(null);
        const response = await videoAPI.getVideo(id);
        const currentVideo = response.data;
        setVideo(currentVideo);

        const meta = getPlaylistMetaFromVideo(currentVideo);
        setPlaylistMeta(meta);

        if (meta.playlistId) {
          try {
            let allVideos = [];
            if (isAdmin) {
              const [adminRes, publicRes] = await Promise.allSettled([
                videoAPI.getAdminVideos(),
                videoAPI.getVideos()
              ]);
              const mergedMap = new Map();
              if (publicRes.status === 'fulfilled') {
                (publicRes.value.data || []).forEach((v) => mergedMap.set(v.id, v));
              }
              if (adminRes.status === 'fulfilled') {
                (adminRes.value.data || []).forEach((v) => mergedMap.set(v.id, v));
              }
              allVideos = Array.from(mergedMap.values());
            } else {
              const allRes = await videoAPI.getVideos();
              allVideos = allRes.data || [];
            }

            const siblings = allVideos
              .map((v) => ({ ...v, ...getPlaylistMetaFromVideo(v) }))
              .filter((v) => v.playlistId === meta.playlistId)
              .sort((a, b) => (a.playlistIndex || 9999) - (b.playlistIndex || 9999));
            setPlaylistVideos(siblings);
            setSidebarTab(siblings.length > 1 ? 'playlist' : 'notes');
          } catch (listErr) {
            console.warn('Could not load sibling playlist videos:', listErr);
            setPlaylistVideos([]);
          }
        } else {
          setPlaylistVideos([]);
          setSidebarTab('notes');
        }
      } catch (err) {
        if (
          err.response?.status === 403 &&
          err.response?.data?.code === 'SUBSCRIPTION_REQUIRED'
        ) {
          setLockedVideo(err.response.data.video || { id, title: 'Premium Video Lecture' });
          setVideo(null);
        } else {
          setError('Failed to load video');
        }
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchVideo();
  }, [id, isAdmin, refreshTick]);

  const renderWithLayout = (content) => {
    if (isAdmin) {
      return (
        <AdminLayout
          selectedSubject={video?.subject ? video.subject.toUpperCase() : undefined}
          searchQuery=""
          setSearchQuery={() => {}}
        >
          {content}
        </AdminLayout>
      );
    }
    return <StudentLayout>{content}</StudentLayout>;
  };

  const backPath = isAdmin
    ? location.state?.backTo ||
      (video?.subject ? `/admin/subject/${video.subject.toLowerCase()}?tab=videos` : '/admin/videos')
    : location.state?.backTo || '/student/videos';

  const navigateToVideo = (targetId) => {
    const targetItem = playlistVideos.find((item) => item.id === targetId);
    if (!isAdmin && targetItem?.is_locked) {
      setPaywallTargetVideo(targetItem);
      return;
    }
    const targetPath = isAdmin ? `/admin/videos/${targetId}` : `/student/videos/${targetId}`;
    navigate(targetPath, location.state ? { state: location.state } : undefined);
  };

  if (loading) {
    return renderWithLayout(
      <div className="h-[500px] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 shadow-saas skeleton-pulse" />
    );
  }

  if (lockedVideo) {
    return renderWithLayout(
      <>
        <GoBackButton to={backPath} replace={true} />
        <div className="flex flex-col items-center justify-center py-4 sm:py-8">
          <SubscriptionPaywallModal
            inline
            isOpen
            video={lockedVideo}
            onClose={() => navigate(backPath)}
            onSubscribed={() => {
              setLockedVideo(null);
              setRefreshTick((n) => n + 1);
            }}
          />
        </div>
      </>
    );
  }

  if (error || !video) {
    return renderWithLayout(
      <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 p-12 text-center shadow-saas max-w-md mx-auto">
        <div className="w-16 h-16 rounded-full bg-rose-50 dark:bg-rose-950/20 border border-rose-100 dark:border-rose-900 flex items-center justify-center text-rose-500 mx-auto mb-4">
          <HelpCircle className="w-8 h-8 stroke-1.5" />
        </div>
        <h4 className="font-extrabold text-slate-800 dark:text-white text-lg leading-tight">Video Not Found</h4>
        <p className="text-xs text-slate-400 mt-2 leading-relaxed">
          The lecture you are looking for might have been unpublished or removed by the instructor.
        </p>
        <button 
          onClick={() => navigate(backPath)}
          className="mt-6 py-2.5 px-6 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs tracking-wide transition-smooth shadow-md shadow-indigo-600/10"
        >
          {isAdmin ? 'Back to Videos' : 'Back to Video Hub'}
        </button>
      </div>
    );
  }

  const youtubeVideoId = getYoutubeId(video.youtube_url);
  const currentIdx = playlistVideos.findIndex((item) => item.id === video.id);
  const prevVideo = currentIdx > 0 ? playlistVideos[currentIdx - 1] : null;
  const nextVideo =
    currentIdx !== -1 && currentIdx < playlistVideos.length - 1
      ? playlistVideos[currentIdx + 1]
      : null;

  return renderWithLayout(
    <>
      <GoBackButton to={backPath} replace={true} />

      {/* Header Panel */}
      <PageHeader 
        title={video.title}
        subtitle={`Subject Course Module: ${video.subject}`}
        hubLabel={isAdmin ? 'Admin Hub' : 'Student Hub'}
        parentLabel={isAdmin && video.subject ? video.subject.toUpperCase() : 'Videos'}
        parentPath={backPath}
        showBackButton={false}
      />

      {/* Dual Column Streaming & Interactive Layout */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        
        {/* Left Column: Player Screen (8 Cols) */}
        <div className="lg:col-span-8 space-y-6">
          
          {/* Video Player Box */}
          <div className="bg-slate-950 rounded-3xl border border-slate-900 shadow-premium shadow-indigo-950/15 overflow-hidden aspect-video relative flex items-center justify-center">
            {video.video_type === 'recorded' && youtubeVideoId ? (
              <CustomYouTubePlayer
                videoId={youtubeVideoId}
                title={video.title}
                hasNext={Boolean(nextVideo)}
                onNext={() => nextVideo && navigateToVideo(nextVideo.id)}
              />
            ) : video.video_type === 'live' ? (
              <div className="text-center p-8 text-white space-y-5 max-w-md mx-auto">
                <span className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-widest bg-rose-500 text-white py-1.5 px-3.5 rounded-full shadow-md animate-pulse">
                  <span className="w-1.5 h-1.5 rounded-full bg-white" />
                  Live Class Active
                </span>
                <div className="w-16 h-16 rounded-2xl bg-white/10 border border-white/20 flex items-center justify-center mx-auto">
                  <Video className="w-8 h-8 text-rose-400" />
                </div>
                <div className="space-y-2">
                  <h3 className="text-xl font-bold font-sans">{video.title}</h3>
                  {video.description && (
                    <p className="text-xs text-slate-300 leading-relaxed">{video.description}</p>
                  )}
                </div>
                {(() => {
                  const safeMeetUrl = getSafeGoogleMeetUrl(video.live_stream_url);
                  if (safeMeetUrl) {
                    return (
                      <a
                        href={safeMeetUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 py-3 px-6 rounded-2xl bg-rose-500 hover:bg-rose-600 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-rose-500/30 transition-all"
                      >
                        <Video className="w-4 h-4" />
                        Join Google Meet Live Class
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    );
                  }
                  if (video.live_stream_url) {
                    return (
                      <a
                        href={video.live_stream_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center justify-center gap-2 py-3 px-6 rounded-2xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs uppercase tracking-wider shadow-lg transition-all"
                      >
                        Join Live Class
                        <ExternalLink className="w-4 h-4" />
                      </a>
                    );
                  }
                  return (
                    <p className="text-xs text-slate-400">Live class link is not available yet.</p>
                  );
                })()}
              </div>
            ) : (
              <div className="text-center text-slate-400 p-8">
                <p className="font-bold">Stream error: Unable to load video file.</p>
              </div>
            )}
          </div>

          {/* Playlist Prev / Next Controls */}
          {playlistVideos.length > 1 && (
            <div className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 shadow-saas flex items-center justify-between gap-3">
              <button
                type="button"
                disabled={!prevVideo}
                onClick={() => prevVideo && navigateToVideo(prevVideo.id)}
                className="inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-40 transition-smooth"
              >
                <ChevronLeft className="w-4 h-4" />
                Previous Video
              </button>
              <span className="text-[11px] font-black text-indigo-500 uppercase tracking-wider text-center truncate">
                {playlistMeta.playlistTitle || 'Playlist'} • Video {currentIdx + 1} of {playlistVideos.length}
              </span>
              <button
                type="button"
                disabled={!nextVideo}
                onClick={() => nextVideo && navigateToVideo(nextVideo.id)}
                className="inline-flex items-center gap-1.5 py-2 px-3.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold disabled:opacity-40 transition-smooth"
              >
                Next Video
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          )}

          {/* Details block */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 border border-slate-200/80 dark:border-slate-800 shadow-saas">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-100 dark:border-slate-800">
              <div className="space-y-1">
                <h3 className="font-black text-slate-800 dark:text-white text-lg tracking-tight font-sans">Lecture Description</h3>
                <div className="flex items-center gap-2">
                  <span className="text-[9px] font-extrabold uppercase tracking-wide bg-indigo-50 dark:bg-indigo-950/40 border border-indigo-100 dark:border-indigo-900 text-indigo-500 dark:text-indigo-400 px-2 py-0.5 rounded">
                    {video.subject}
                  </span>
                  <span className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 uppercase tracking-widest">
                    Uploaded: {new Date(video.created_at).toLocaleDateString()}
                  </span>
                </div>
              </div>

              {/* Action buttons */}
              {isAdmin ? (
                <button 
                  onClick={() => navigate(backPath)}
                  className="py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-600 text-white font-bold text-xs tracking-wide shadow-md shadow-indigo-500/10 hover:shadow-lg hover:shadow-indigo-500/20 transition-smooth"
                >
                  {video.subject ? `Manage ${video.subject}` : 'Manage Videos'}
                </button>
              ) : (
                <button 
                  onClick={() => navigate('/student/quizzes')}
                  className="py-2.5 px-4 rounded-xl bg-gradient-to-r from-indigo-500 to-indigo-600 text-white font-bold text-xs tracking-wide shadow-md shadow-indigo-500/10 hover:shadow-lg hover:shadow-indigo-500/20 transition-smooth"
                >
                  Take Related Quiz
                </button>
              )}
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 font-semibold leading-relaxed pt-4 font-sans whitespace-pre-line">
              {playlistMeta.cleanDescription || video.description || "In this lesson, we cover complete theoretical details, historical implications, equations, and solutions related to the current chapter. Please review the recommended materials in the resources tab."}
            </p>
          </div>
        </div>

        {/* Right Column: Interactive Sidebar (4 Cols) */}
        <div className="lg:col-span-4 space-y-6">
          <div className="bg-white dark:bg-slate-900 rounded-3xl border border-slate-200/80 dark:border-slate-800 shadow-saas overflow-hidden flex flex-col h-[480px]">
            {/* Header Title / Tabs */}
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 p-3 shrink-0">
              {playlistVideos.length > 1 ? (
                <div className="flex items-center gap-1.5 w-full">
                  <button
                    type="button"
                    onClick={() => setSidebarTab('playlist')}
                    className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-extrabold transition-smooth ${
                      sidebarTab === 'playlist'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <ListVideo className="w-4 h-4" />
                    Playlist ({playlistVideos.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidebarTab('notes')}
                    className={`flex-1 flex items-center justify-center gap-1.5 py-2 px-3 rounded-xl text-xs font-extrabold transition-smooth ${
                      sidebarTab === 'notes'
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Edit3 className="w-4 h-4" />
                    Notes
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2 px-1 py-1">
                  <Edit3 className="w-4 h-4 text-indigo-500 dark:text-indigo-400" />
                  <span className="font-extrabold text-slate-800 dark:text-white text-sm font-sans">Lecture Notes</span>
                </div>
              )}
            </div>

            {/* Content area */}
            {sidebarTab === 'playlist' && playlistVideos.length > 1 ? (
              <div className="flex-grow overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800">
                {playlistVideos.map((item, idx) => {
                  const isActive = item.id === video.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateToVideo(item.id)}
                      className={`w-full flex items-center gap-3 p-3.5 text-left transition-smooth ${
                        isActive
                          ? 'bg-indigo-50 dark:bg-indigo-950/40 border-l-4 border-indigo-600'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                      }`}
                    >
                      <span className="text-[11px] font-black text-slate-400 w-5 text-center shrink-0">
                        {isActive ? (
                          <Play className="w-3.5 h-3.5 text-indigo-600 fill-indigo-600 mx-auto" />
                        ) : !isAdmin && item.is_locked ? (
                          <Lock className="w-3.5 h-3.5 text-amber-500 mx-auto" />
                        ) : (
                          item.playlistIndex || idx + 1
                        )}
                      </span>
                      <img
                        src={getYoutubeThumbnail(item)}
                        alt={item.title}
                        className="w-16 h-10 object-cover rounded-lg border border-slate-200 dark:border-slate-800 shrink-0"
                      />
                      <div className="flex-1 min-w-0">
                        <p
                          className={`text-xs font-extrabold line-clamp-2 leading-snug ${
                            isActive
                              ? 'text-indigo-600 dark:text-indigo-400'
                              : 'text-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {item.title}
                        </p>
                        {item.duration_minutes && (
                          <span className="text-[10px] font-semibold text-slate-400 mt-0.5 block">
                            {item.duration_minutes} mins
                          </span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            ) : (
            <div className="flex-grow p-5 overflow-y-auto">
              <div className="h-full flex flex-col justify-between space-y-4">
                <div className="flex-grow flex flex-col">
                  <span className="text-[9px] font-black text-slate-400 uppercase tracking-widest block mb-2 px-1">Take class notes</span>
                  <textarea
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Write your quick notes here... They will remain active for your current lecture session!"
                    className="w-full flex-grow p-3 text-xs rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950 text-slate-700 dark:text-slate-200 placeholder-slate-400 focus:outline-none focus:border-indigo-500 focus:bg-white dark:focus:bg-slate-900 transition-smooth resize-none h-[280px]"
                  />
                </div>
                <button
                  onClick={() => alert('Notes saved locally to session!')}
                  className="w-full py-3 rounded-2xl bg-indigo-50 dark:bg-indigo-950/40 hover:bg-indigo-600 text-indigo-600 dark:text-indigo-400 hover:text-white font-bold text-xs tracking-wide transition-smooth shadow-sm"
                >
                  Save Session Notes
                </button>
              </div>
            </div>
            )}
          </div>
        </div>
      </div>

      <SubscriptionPaywallModal
        isOpen={Boolean(paywallTargetVideo)}
        onClose={() => setPaywallTargetVideo(null)}
        video={paywallTargetVideo}
        onSubscribed={({ video: unlocked }) => {
          setPaywallTargetVideo(null);
          if (unlocked?.id) {
            navigate(`/student/videos/${unlocked.id}`, location.state ? { state: location.state } : undefined);
          }
          setRefreshTick((n) => n + 1);
        }}
      />
    </>
  );
};

export default VideoPlayer;
