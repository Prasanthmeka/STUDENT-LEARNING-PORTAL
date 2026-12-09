import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Maximize,
  Minimize,
  RotateCcw,
  RotateCw,
  CheckCircle2,
  SkipForward,
  Loader2,
  AlertTriangle
} from 'lucide-react';

let ytApiPromise = null;

function loadYouTubeIframeApi() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Window is not available'));
  }
  if (window.YT && window.YT.Player) {
    return Promise.resolve(window.YT);
  }
  if (ytApiPromise) {
    return ytApiPromise;
  }

  ytApiPromise = new Promise((resolve, reject) => {
    const prevReady = window.onYouTubeIframeAPIReady;
    let settled = false;

    const finish = () => {
      if (settled) return;
      settled = true;
      resolve(window.YT);
    };

    window.onYouTubeIframeAPIReady = () => {
      if (typeof prevReady === 'function') {
        try {
          prevReady();
        } catch (err) {
          console.warn('Previous onYouTubeIframeAPIReady handler failed:', err);
        }
      }
      finish();
    };

    if (!document.querySelector('script[src="https://www.youtube.com/iframe_api"]')) {
      const script = document.createElement('script');
      script.src = 'https://www.youtube.com/iframe_api';
      script.async = true;
      script.onerror = () => {
        if (!settled) {
          settled = true;
          ytApiPromise = null;
          reject(new Error('Failed to load YouTube Player API'));
        }
      };
      document.head.appendChild(script);
    }

    // Fallback poll in case the API finished loading between checks
    const startedAt = Date.now();
    const poll = setInterval(() => {
      if (window.YT && window.YT.Player) {
        clearInterval(poll);
        finish();
      } else if (Date.now() - startedAt > 15000) {
        clearInterval(poll);
        if (!settled) {
          settled = true;
          ytApiPromise = null;
          reject(new Error('Timed out loading YouTube Player API'));
        }
      }
    }, 150);
  });

  return ytApiPromise;
}

function formatTime(totalSeconds) {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return '0:00';
  const secs = Math.floor(totalSeconds);
  const hrs = Math.floor(secs / 3600);
  const mins = Math.floor((secs % 3600) / 60);
  const rem = secs % 60;
  const pad = (n) => String(n).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${pad(mins)}:${pad(rem)}`;
  }
  return `${mins}:${pad(rem)}`;
}

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 2];

/**
 * Custom YouTube player wrapper that disables native YouTube UI/controls
 * and places an interaction-blocking shield over the iframe so clicks and
 * right-clicks cannot redirect students to YouTube.
 */
const CustomYouTubePlayer = ({
  videoId,
  title,
  hasNext = false,
  onNext
}) => {
  const wrapperRef = useRef(null);
  const mountContainerRef = useRef(null);
  const playerRef = useRef(null);
  const isReadyRef = useRef(false);
  const isSeekingRef = useRef(false);
  const hideTimerRef = useRef(null);
  const latestVideoIdRef = useRef(videoId);

  const [playerState, setPlayerState] = useState(3); // -1 unstarted, 0 ended, 1 playing, 2 paused, 3 buffering
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [volume, setVolume] = useState(100);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [controlsVisible, setControlsVisible] = useState(true);
  const [playerError, setPlayerError] = useState(null);

  latestVideoIdRef.current = videoId;

  const scheduleHideControls = useCallback(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
    }
    setControlsVisible(true);
    hideTimerRef.current = setTimeout(() => {
      setControlsVisible(false);
    }, 2500);
  }, []);

  useEffect(() => {
    return () => {
      if (hideTimerRef.current) {
        clearTimeout(hideTimerRef.current);
      }
    };
  }, []);

  // Initialize YouTube IFrame API player once
  useEffect(() => {
    let cancelled = false;
    const mountHost = mountContainerRef.current;
    if (!mountHost || !latestVideoIdRef.current) return undefined;

    setPlayerError(null);
    isReadyRef.current = false;

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !mountContainerRef.current) return;

        // Create a dedicated child element for YT.Player so React never reconciles the replaced node
        mountContainerRef.current.innerHTML = '';
        const playerNode = document.createElement('div');
        playerNode.style.width = '100%';
        playerNode.style.height = '100%';
        mountContainerRef.current.appendChild(playerNode);

        const player = new YT.Player(playerNode, {
          host: 'https://www.youtube-nocookie.com',
          videoId: latestVideoIdRef.current,
          width: '100%',
          height: '100%',
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            rel: 0,
            iv_load_policy: 3,
            cc_load_policy: 0,
            playsinline: 1,
            origin: window.location.origin
          },
          events: {
            onReady: (event) => {
              if (cancelled) return;
              isReadyRef.current = true;
              playerRef.current = event.target;

              const iframe = event.target.getIframe?.();
              if (iframe) {
                iframe.setAttribute('tabindex', '-1');
                iframe.setAttribute('title', title || 'Lesson Video');
                iframe.style.pointerEvents = 'none';
                iframe.style.width = '100%';
                iframe.style.height = '100%';
                iframe.style.border = '0';
              }

              const dur = event.target.getDuration?.() || 0;
              if (dur > 0) setDuration(dur);
              const vol = event.target.getVolume?.();
              if (Number.isFinite(vol)) setVolume(vol);
              setIsMuted(Boolean(event.target.isMuted?.()));
            },
            onStateChange: (event) => {
              if (cancelled) return;
              const state = event.data;
              setPlayerState(state);

              const dur = event.target.getDuration?.() || 0;
              if (dur > 0) setDuration(dur);

              if (state === 1) {
                scheduleHideControls();
              } else {
                setControlsVisible(true);
              }
            },
            onError: (event) => {
              if (cancelled) return;
              const code = event?.data;
              if (code === 101 || code === 150) {
                setPlayerError('This video cannot be played inside the portal because embedding is disabled by the video owner.');
              } else {
                setPlayerError('Unable to load this video right now. Please try again or contact your instructor.');
              }
            }
          }
        });

        playerRef.current = player;
      })
      .catch(() => {
        if (!cancelled) {
          setPlayerError('Could not initialize video player. Please check your internet connection.');
        }
      });

    return () => {
      cancelled = true;
      isReadyRef.current = false;
      if (playerRef.current && typeof playerRef.current.destroy === 'function') {
        try {
          playerRef.current.destroy();
        } catch {
          // Ignore cleanup errors
        }
      }
      playerRef.current = null;
      if (mountHost) {
        mountHost.innerHTML = '';
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Switch video seamlessly when navigating inside a playlist
  useEffect(() => {
    setPlayerError(null);
    setCurrentTime(0);
    setDuration(0);
    setPlayerState(3);
    setControlsVisible(true);

    if (videoId && playerRef.current && isReadyRef.current && typeof playerRef.current.loadVideoById === 'function') {
      try {
        playerRef.current.loadVideoById(videoId);
        if (playbackRate !== 1 && typeof playerRef.current.setPlaybackRate === 'function') {
          playerRef.current.setPlaybackRate(playbackRate);
        }
      } catch (err) {
        console.warn('Error loading video ID:', err);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [videoId]);

  // Poll playback progress
  useEffect(() => {
    const interval = setInterval(() => {
      const player = playerRef.current;
      if (!player || !isReadyRef.current || isSeekingRef.current) return;
      try {
        const time = player.getCurrentTime?.();
        const dur = player.getDuration?.();
        if (Number.isFinite(time)) setCurrentTime(time);
        if (Number.isFinite(dur) && dur > 0) setDuration(dur);
      } catch {
        // Ignore transient YouTube API polling errors
      }
    }, 250);

    return () => clearInterval(interval);
  }, []);

  // Sync fullscreen state
  useEffect(() => {
    const handleFsChange = () => {
      const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
      setIsFullscreen(Boolean(fsEl && wrapperRef.current && fsEl === wrapperRef.current));
    };
    document.addEventListener('fullscreenchange', handleFsChange);
    document.addEventListener('webkitfullscreenchange', handleFsChange);
    return () => {
      document.removeEventListener('fullscreenchange', handleFsChange);
      document.removeEventListener('webkitfullscreenchange', handleFsChange);
    };
  }, []);

  const isPlaying = playerState === 1;
  const isPausedOrIdle = playerState === 2 || playerState === -1 || playerState === 5;
  const isBuffering = playerState === 3;
  const isEnded = playerState === 0;

  const togglePlay = useCallback(() => {
    const player = playerRef.current;
    if (!player || !isReadyRef.current) return;
    try {
      if (playerState === 1) {
        player.pauseVideo();
      } else {
        if (playerState === 0) {
          player.seekTo(0, true);
        }
        player.playVideo();
      }
      scheduleHideControls();
    } catch {
      // Ignore
    }
  }, [playerState, scheduleHideControls]);

  const seekBy = useCallback((deltaSeconds) => {
    const player = playerRef.current;
    if (!player || !isReadyRef.current) return;
    try {
      const now = player.getCurrentTime?.() || 0;
      const dur = player.getDuration?.() || duration || 0;
      const target = Math.max(0, Math.min(dur || now + deltaSeconds, now + deltaSeconds));
      player.seekTo(target, true);
      setCurrentTime(target);
      scheduleHideControls();
    } catch {
      // Ignore
    }
  }, [duration, scheduleHideControls]);

  const handleSeekChange = (e) => {
    const nextTime = Number(e.target.value);
    isSeekingRef.current = true;
    setCurrentTime(nextTime);
    if (playerRef.current && isReadyRef.current) {
      playerRef.current.seekTo(nextTime, true);
    }
  };

  const handleSeekCommit = () => {
    isSeekingRef.current = false;
    scheduleHideControls();
  };

  const toggleMute = useCallback(() => {
    const player = playerRef.current;
    if (!player || !isReadyRef.current) return;
    if (isMuted) {
      player.unMute();
      if (volume === 0) {
        player.setVolume(50);
        setVolume(50);
      }
      setIsMuted(false);
    } else {
      player.mute();
      setIsMuted(true);
    }
    scheduleHideControls();
  }, [isMuted, volume, scheduleHideControls]);

  const handleVolumeChange = (e) => {
    const val = Number(e.target.value);
    setVolume(val);
    const player = playerRef.current;
    if (!player || !isReadyRef.current) return;
    player.setVolume(val);
    if (val === 0) {
      player.mute();
      setIsMuted(true);
    } else if (isMuted) {
      player.unMute();
      setIsMuted(false);
    }
    scheduleHideControls();
  };

  const cyclePlaybackRate = () => {
    const idx = SPEED_OPTIONS.indexOf(playbackRate);
    const nextRate = SPEED_OPTIONS[(idx + 1) % SPEED_OPTIONS.length];
    setPlaybackRate(nextRate);
    if (playerRef.current && isReadyRef.current && typeof playerRef.current.setPlaybackRate === 'function') {
      playerRef.current.setPlaybackRate(nextRate);
    }
    scheduleHideControls();
  };

  const toggleFullscreen = useCallback(() => {
    const el = wrapperRef.current;
    if (!el) return;
    const fsEl = document.fullscreenElement || document.webkitFullscreenElement;
    if (!fsEl) {
      if (el.requestFullscreen) {
        el.requestFullscreen().catch(() => {});
      } else if (el.webkitRequestFullscreen) {
        el.webkitRequestFullscreen();
      }
    } else {
      if (document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      } else if (document.webkitExitFullscreen) {
        document.webkitExitFullscreen();
      }
    }
    scheduleHideControls();
  }, [scheduleHideControls]);

  const handleKeyDown = (e) => {
    if (e.target.tagName === 'INPUT' && e.target.type !== 'range') return;
    switch (e.key) {
      case ' ':
      case 'k':
      case 'K':
        e.preventDefault();
        togglePlay();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        seekBy(-10);
        break;
      case 'ArrowRight':
        e.preventDefault();
        seekBy(10);
        break;
      case 'm':
      case 'M':
        e.preventDefault();
        toggleMute();
        break;
      case 'f':
      case 'F':
        e.preventDefault();
        toggleFullscreen();
        break;
      default:
        break;
    }
  };

  const progressPercent = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const shouldShowBar = !isPlaying || controlsVisible || isEnded;

  return (
    <div
      ref={wrapperRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onMouseMove={scheduleHideControls}
      onMouseLeave={() => isPlaying && setControlsVisible(false)}
      onContextMenu={(e) => e.preventDefault()}
      className="relative w-full h-full bg-slate-950 select-none overflow-hidden focus:outline-none group"
    >
      {/* Non-interactive YouTube IFrame container */}
      <div
        ref={mountContainerRef}
        className="absolute inset-0 w-full h-full pointer-events-none select-none"
      />

      {/* Transparent click/right-click shield blocking all direct iframe interaction */}
      <div
        onClick={togglePlay}
        onDoubleClick={toggleFullscreen}
        onContextMenu={(e) => e.preventDefault()}
        className="absolute inset-0 z-10 cursor-pointer"
        aria-label={isPlaying ? 'Pause video' : 'Play video'}
      />

      {/* Buffering spinner */}
      {isBuffering && !playerError && (
        <div className="absolute inset-0 z-10 flex items-center justify-center pointer-events-none bg-slate-950/30">
          <div className="w-12 h-12 rounded-full bg-slate-900/80 border border-white/10 flex items-center justify-center text-white shadow-lg">
            <Loader2 className="w-6 h-6 animate-spin text-indigo-400" />
          </div>
        </div>
      )}

      {/* Paused / Unstarted center Play overlay */}
      {isPausedOrIdle && !playerError && (
        <div
          onClick={togglePlay}
          onDoubleClick={toggleFullscreen}
          onContextMenu={(e) => e.preventDefault()}
          className="absolute inset-0 z-10 flex items-center justify-center bg-slate-950/55 backdrop-blur-[1px] cursor-pointer transition-opacity"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              togglePlay();
            }}
            aria-label="Play video"
            className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-indigo-600 hover:bg-indigo-500 text-white flex items-center justify-center shadow-2xl shadow-indigo-600/40 ring-4 ring-white/20 transition-transform hover:scale-105"
          >
            <Play className="w-7 h-7 sm:w-8 sm:h-8 fill-white ml-1" />
          </button>
        </div>
      )}

      {/* Custom End Screen overlay (covers YouTube related/watch-on-YouTube end cards) */}
      {isEnded && !playerError && (
        <div
          onContextMenu={(e) => e.preventDefault()}
          className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/95 backdrop-blur-sm p-6 text-center"
        >
          <div className="w-12 h-12 rounded-full bg-emerald-500/20 border border-emerald-500/40 flex items-center justify-center text-emerald-400 mb-3">
            <CheckCircle2 className="w-6 h-6" />
          </div>
          <p className="text-[11px] font-black uppercase tracking-widest text-indigo-400 mb-1">
            Lesson Completed
          </p>
          <h4 className="text-white font-bold text-sm sm:text-base max-w-md line-clamp-2 mb-5">
            {title}
          </h4>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (playerRef.current && isReadyRef.current) {
                  playerRef.current.seekTo(0, true);
                  playerRef.current.playVideo();
                }
              }}
              className="inline-flex items-center gap-2 py-2.5 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs font-bold border border-slate-700 transition-smooth"
            >
              <RotateCcw className="w-4 h-4" />
              Replay Lesson
            </button>
            {hasNext && onNext && (
              <button
                type="button"
                onClick={onNext}
                className="inline-flex items-center gap-2 py-2.5 px-5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-lg shadow-indigo-600/30 transition-smooth"
              >
                Next Lesson
                <SkipForward className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Error overlay */}
      {playerError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/95 p-6 text-center">
          <div className="w-12 h-12 rounded-full bg-rose-500/20 border border-rose-500/40 flex items-center justify-center text-rose-400 mb-3">
            <AlertTriangle className="w-6 h-6" />
          </div>
          <p className="text-sm font-bold text-white max-w-md">{playerError}</p>
        </div>
      )}

      {/* Custom Bottom Control Bar */}
      {!playerError && (
        <div
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
          className={`absolute inset-x-0 bottom-0 z-30 bg-gradient-to-t from-slate-950/95 via-slate-950/75 to-transparent px-3 sm:px-4 pt-8 pb-2.5 transition-opacity duration-200 ${
            shouldShowBar ? 'opacity-100' : 'opacity-0 pointer-events-none'
          }`}
        >
          {/* Progress / Seek Bar */}
          <div className="relative flex items-center mb-2">
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.5}
              value={Math.min(currentTime, duration || 100)}
              onChange={handleSeekChange}
              onMouseUp={handleSeekCommit}
              onTouchEnd={handleSeekCommit}
              aria-label="Seek video"
              className="w-full h-1.5 rounded-lg appearance-none cursor-pointer accent-indigo-500"
              style={{
                background: `linear-gradient(to right, #6366f1 ${progressPercent}%, rgba(255,255,255,0.22) ${progressPercent}%)`
              }}
            />
          </div>

          {/* Controls Row */}
          <div className="flex items-center justify-between gap-2 text-white">
            <div className="flex items-center gap-1.5 sm:gap-2.5">
              {/* Play / Pause */}
              <button
                type="button"
                onClick={togglePlay}
                aria-label={isPlaying ? 'Pause' : 'Play'}
                className="p-1.5 rounded-lg hover:bg-white/10 transition-colors"
              >
                {isPlaying ? <Pause className="w-4 h-4 sm:w-5 sm:h-5 fill-white" /> : <Play className="w-4 h-4 sm:w-5 sm:h-5 fill-white" />}
              </button>

              {/* Rewind 10s */}
              <button
                type="button"
                onClick={() => seekBy(-10)}
                title="Rewind 10 seconds"
                aria-label="Rewind 10 seconds"
                className="p-1.5 rounded-lg hover:bg-white/10 transition-colors hidden sm:inline-flex items-center gap-0.5 text-[10px] font-bold"
              >
                <RotateCcw className="w-4 h-4" />
                <span>10</span>
              </button>

              {/* Forward 10s */}
              <button
                type="button"
                onClick={() => seekBy(10)}
                title="Forward 10 seconds"
                aria-label="Forward 10 seconds"
                className="p-1.5 rounded-lg hover:bg-white/10 transition-colors hidden sm:inline-flex items-center gap-0.5 text-[10px] font-bold"
              >
                <RotateCw className="w-4 h-4" />
                <span>10</span>
              </button>

              {/* Volume */}
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={toggleMute}
                  aria-label={isMuted ? 'Unmute' : 'Mute'}
                  className="p-1.5 rounded-lg hover:bg-white/10 transition-colors"
                >
                  {isMuted || volume === 0 ? (
                    <VolumeX className="w-4 h-4 sm:w-5 sm:h-5 text-rose-400" />
                  ) : (
                    <Volume2 className="w-4 h-4 sm:w-5 sm:h-5" />
                  )}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={isMuted ? 0 : volume}
                  onChange={handleVolumeChange}
                  aria-label="Volume"
                  className="hidden md:block w-16 h-1 rounded-lg appearance-none cursor-pointer accent-indigo-400 bg-white/25"
                />
              </div>

              {/* Timestamp */}
              <span className="text-[11px] font-semibold tabular-nums text-slate-200 ml-1">
                {formatTime(currentTime)} <span className="text-slate-400">/ {formatTime(duration)}</span>
              </span>
            </div>

            <div className="flex items-center gap-1.5 sm:gap-2">
              {/* Playback Speed */}
              <button
                type="button"
                onClick={cyclePlaybackRate}
                title="Change playback speed"
                className="px-2 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-extrabold tabular-nums transition-colors"
              >
                {playbackRate}x
              </button>

              {/* Fullscreen */}
              <button
                type="button"
                onClick={toggleFullscreen}
                aria-label={isFullscreen ? 'Exit fullscreen' : 'Enter fullscreen'}
                className="p-1.5 rounded-lg hover:bg-white/10 transition-colors"
              >
                {isFullscreen ? (
                  <Minimize className="w-4 h-4 sm:w-5 sm:h-5" />
                ) : (
                  <Maximize className="w-4 h-4 sm:w-5 sm:h-5" />
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default CustomYouTubePlayer;
