import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { liveClassAPI } from '../../services/api';
import { getSafeGoogleMeetUrl } from '../../utils/googleMeetHelper';
import { Radio, ExternalLink, Lock, Video, Crown } from 'lucide-react';
import { motion } from 'framer-motion';

/**
 * Displays active Google Meet live class link(s) for a specific subject section.
 * Renders nothing when no specific subject is selected or no live class exists.
 */
const LiveClassBanner = ({ subject, onUnlockClick, className = '' }) => {
  const navigate = useNavigate();
  const [liveClasses, setLiveClasses] = useState([]);
  const [loaded, setLoaded] = useState(false);

  const normalizedSubject = typeof subject === 'string' ? subject.trim() : '';
  const hasSpecificSubject =
    Boolean(normalizedSubject) && normalizedSubject.toLowerCase() !== 'all';

  useEffect(() => {
    if (!hasSpecificSubject) {
      setLiveClasses([]);
      setLoaded(true);
      return;
    }

    let active = true;
    const fetchLiveClasses = async () => {
      try {
        const response = await liveClassAPI.getLiveClasses(normalizedSubject);
        if (active) {
          setLiveClasses(response.data?.liveClasses || []);
        }
      } catch (err) {
        console.warn('Could not load subject live classes:', err?.message || err);
        if (active) setLiveClasses([]);
      } finally {
        if (active) setLoaded(true);
      }
    };

    setLoaded(false);
    fetchLiveClasses();
    const interval = setInterval(fetchLiveClasses, 60000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [hasSpecificSubject, normalizedSubject]);

  if (!hasSpecificSubject || !loaded || liveClasses.length === 0) {
    return null;
  }

  const handleLockedClick = (item) => {
    if (onUnlockClick && item.subject) {
      onUnlockClick(item);
      return;
    }
    navigate('/student/subscription');
  };

  return (
    <div className={`space-y-3 ${className}`}>
      {liveClasses.map((item) => {
        const safeUrl = !item.is_locked ? getSafeGoogleMeetUrl(item.live_stream_url) : null;
        if (!item.is_locked && !safeUrl) return null;

        return (
          <motion.div
            key={item.id}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-rose-600 via-red-600 to-indigo-700 text-white p-5 sm:p-6 shadow-xl shadow-rose-500/15 border border-rose-400/30"
          >
            <div className="absolute -top-10 -right-10 w-44 h-44 rounded-full bg-white/10 blur-2xl pointer-events-none" />
            <div className="absolute -bottom-12 -left-10 w-36 h-36 rounded-full bg-indigo-400/20 blur-2xl pointer-events-none" />

            <div className="relative flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex items-start gap-4 min-w-0">
                <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur-md border border-white/25 flex items-center justify-center shrink-0">
                  <Video className="w-6 h-6 text-white" />
                </div>

                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-white text-rose-600 text-[10px] font-black uppercase tracking-wider shadow-sm">
                      <span className="w-2 h-2 rounded-full bg-rose-500 animate-pulse" />
                      Live Class
                    </span>
                    <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white/15 border border-white/20 text-white text-[10px] font-black uppercase tracking-wider">
                      <Radio className="w-3 h-3" />
                      Google Meet
                    </span>
                    {item.subject && (
                      <span className="px-2.5 py-0.5 rounded-full bg-white/15 border border-white/20 text-white text-[10px] font-black uppercase tracking-wider">
                        {item.subject === 'Social' ? 'Social Studies' : item.subject}
                      </span>
                    )}
                    {item.is_locked && (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-400/90 text-slate-900 text-[10px] font-black uppercase tracking-wider">
                        <Crown className="w-3 h-3" />
                        Premium
                      </span>
                    )}
                  </div>

                  <h3 className="text-base sm:text-lg font-black tracking-tight text-white truncate">
                    {item.title}
                  </h3>

                  {item.description && (
                    <p className="text-xs font-semibold text-white/90 line-clamp-2 max-w-2xl">
                      {item.description}
                    </p>
                  )}
                </div>
              </div>

              <div className="shrink-0">
                {item.is_locked ? (
                  <button
                    type="button"
                    onClick={() => handleLockedClick(item)}
                    className="w-full md:w-auto inline-flex items-center justify-center gap-2 py-3 px-6 rounded-2xl bg-slate-950/90 hover:bg-slate-950 text-amber-300 font-black text-xs uppercase tracking-wider border border-amber-300/40 shadow-lg transition-all"
                  >
                    <Lock className="w-4 h-4" />
                    Subscribe to Join
                  </button>
                ) : (
                  <a
                    href={safeUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="w-full md:w-auto inline-flex items-center justify-center gap-2 py-3 px-6 rounded-2xl bg-white hover:bg-rose-50 text-rose-600 font-black text-xs uppercase tracking-wider shadow-lg hover:shadow-xl hover:scale-[1.02] transition-all"
                  >
                    <Video className="w-4 h-4" />
                    Join Google Meet
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            </div>
          </motion.div>
        );
      })}
    </div>
  );
};

export default LiveClassBanner;
