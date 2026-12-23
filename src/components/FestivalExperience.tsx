import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { FestivalBannerItem, FestivalCampaign } from '../types.ts';

interface FestivalExperienceProps {
  campaign: FestivalCampaign;
  previewMode?: 'desktop' | 'mobile' | 'auto';
  onNavigate?: (link: string) => void;
  className?: string;
}

function safeHex(val: string | undefined, fallback: string): string {
  const s = String(val || '').trim();
  return /^#[0-9a-fA-F]{3,8}$/.test(s) ? s : fallback;
}

function safeLink(url: string | undefined): string {
  const s = String(url || '').trim();
  if (!s) return '#catalog';
  if (s.startsWith('#') || (s.startsWith('/') && !s.startsWith('//'))) return s;
  try {
    const parsed = new URL(s);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') return s;
  } catch {
    return '#catalog';
  }
  return '#catalog';
}

function getCountdownParts(targetIso: string | null) {
  if (!targetIso) return null;
  const targetMs = Date.parse(targetIso);
  if (Number.isNaN(targetMs)) return null;
  const diff = targetMs - Date.now();
  if (diff <= 0) {
    return { done: true, days: '00', hours: '00', minutes: '00', seconds: '00' };
  }
  const totalSec = Math.floor(diff / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;
  return {
    done: false,
    days: String(days).padStart(2, '0'),
    hours: String(hours).padStart(2, '0'),
    minutes: String(minutes).padStart(2, '0'),
    seconds: String(seconds).padStart(2, '0'),
  };
}

interface Particle {
  kind: 'snow' | 'flower' | 'confetti' | 'light' | 'spark';
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  rot: number;
  vrot: number;
  life: number;
  maxLife: number;
}

export const FestivalExperience: React.FC<FestivalExperienceProps> = ({
  campaign,
  previewMode = 'auto',
  onNavigate,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const chimeTimerRef = useRef<number | null>(null);

  const [musicPlaying, setMusicPlaying] = useState(false);
  const [slideIndex, setSlideIndex] = useState(0);
  const [countdown, setCountdown] = useState(() =>
    campaign.showCountdown ? getCountdownParts(campaign.countdownTarget) : null
  );

  const theme = campaign.theme;
  const effects = campaign.effects;

  const bgFrom = safeHex(theme.bgFrom, '#070914');
  const bgVia = safeHex(theme.bgVia, '#11162B');
  const bgTo = safeHex(theme.bgTo, '#0A0B12');
  const accent = safeHex(theme.accentColor, '#F5C96B');
  const secondaryAccent = safeHex(theme.secondaryAccent, '#E2E8F0');
  const textColor = safeHex(theme.textColor, '#FFFFFF');

  const visibleBanners: FestivalBannerItem[] = useMemo(() => {
    const list = (campaign.banners || []).filter((b) => b.isVisible && (b.desktopImageUrl || b.mobileImageUrl));
    return [...list].sort((a, b) => (a.sortOrder || 0) - (b.sortOrder || 0) || a.id - b.id);
  }, [campaign.banners]);

  useEffect(() => {
    if (slideIndex >= visibleBanners.length) {
      setSlideIndex(0);
    }
  }, [visibleBanners.length, slideIndex]);

  // Auto-advance banner slides
  useEffect(() => {
    if (visibleBanners.length <= 1) return;
    const t = window.setInterval(() => {
      setSlideIndex((prev) => (prev + 1) % visibleBanners.length);
    }, 5500);
    return () => window.clearInterval(t);
  }, [visibleBanners.length]);

  // Live countdown ticker
  useEffect(() => {
    if (!campaign.showCountdown || !campaign.countdownTarget) {
      setCountdown(null);
      return;
    }
    setCountdown(getCountdownParts(campaign.countdownTarget));
    const timer = window.setInterval(() => {
      setCountdown(getCountdownParts(campaign.countdownTarget));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [campaign.showCountdown, campaign.countdownTarget]);

  // Cleanup music when disabled or unmounted
  useEffect(() => {
    const stopAudio = () => {
      if (chimeTimerRef.current) {
        window.clearInterval(chimeTimerRef.current);
        chimeTimerRef.current = null;
      }
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
    };
    if (!effects.music && musicPlaying) {
      setMusicPlaying(false);
      stopAudio();
    }
    return stopAudio;
  }, [effects.music, musicPlaying]);

  const toggleMusic = () => {
    if (musicPlaying) {
      setMusicPlaying(false);
      if (chimeTimerRef.current) window.clearInterval(chimeTimerRef.current);
      chimeTimerRef.current = null;
      if (audioCtxRef.current) {
        audioCtxRef.current.close().catch(() => {});
        audioCtxRef.current = null;
      }
      return;
    }
    try {
      const AudioCtor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtor) return;
      const ctx = new AudioCtor();
      audioCtxRef.current = ctx;
      const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 659.25];
      let noteIdx = 0;
      const playBell = () => {
        if (ctx.state === 'suspended') ctx.resume().catch(() => {});
        const now = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(notes[noteIdx % notes.length], now);
        noteIdx += 1;
        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.exponentialRampToValueAtTime(0.035, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.8);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 1.9);
      };
      playBell();
      chimeTimerRef.current = window.setInterval(playBell, 2400);
      setMusicPlaying(true);
    } catch {
      setMusicPlaying(false);
    }
  };

  // Lightweight canvas particle effects engine
  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;

    const anyEffect =
      effects.fireworks || effects.flowers || effects.confetti || effects.snowfall || effects.lights;
    if (!anyEffect) {
      const ctx = canvas.getContext('2d');
      ctx?.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (prefersReducedMotion) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let width = (canvas.width = container.clientWidth || 800);
    let height = (canvas.height = container.clientHeight || 280);
    const resizeObserver = new ResizeObserver(() => {
      if (!container || !canvas) return;
      width = canvas.width = Math.max(200, container.clientWidth);
      height = canvas.height = Math.max(160, container.clientHeight);
    });
    resizeObserver.observe(container);

    const speedMult = effects.speed === 'fast' ? 1.5 : effects.speed === 'slow' ? 0.65 : 1;
    const countMult = effects.intensity === 'high' ? 1.5 : effects.intensity === 'low' ? 0.55 : 1;

    const particles: Particle[] = [];
    const palette = [accent, secondaryAccent, '#FFFFFF', '#FDE68A', '#FB7185', '#67E8F9'];

    const spawnAmbient = () => {
      if (effects.snowfall) {
        const total = Math.round(28 * countMult);
        for (let i = 0; i < total; i++) {
          particles.push({
            kind: 'snow',
            x: Math.random() * width,
            y: Math.random() * height,
            vx: (Math.random() - 0.5) * 0.4 * speedMult,
            vy: (0.45 + Math.random() * 0.9) * speedMult,
            size: 1.5 + Math.random() * 3,
            color: '#FFFFFF',
            alpha: 0.4 + Math.random() * 0.5,
            rot: 0,
            vrot: 0,
            life: 0,
            maxLife: Infinity,
          });
        }
      }
      if (effects.flowers) {
        const flowerColors = ['#F43F5E', '#FB7185', '#FBBF24', '#FDE047', '#F97316', accent];
        const total = Math.round(16 * countMult);
        for (let i = 0; i < total; i++) {
          particles.push({
            kind: 'flower',
            x: Math.random() * width,
            y: Math.random() * height,
            vx: (Math.random() - 0.5) * 0.6 * speedMult,
            vy: (0.6 + Math.random() * 1.1) * speedMult,
            size: 4 + Math.random() * 4.5,
            color: flowerColors[i % flowerColors.length],
            alpha: 0.72,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 0.05 * speedMult,
            life: 0,
            maxLife: Infinity,
          });
        }
      }
      if (effects.confetti) {
        const total = Math.round(24 * countMult);
        for (let i = 0; i < total; i++) {
          particles.push({
            kind: 'confetti',
            x: Math.random() * width,
            y: Math.random() * height,
            vx: (Math.random() - 0.5) * 0.7 * speedMult,
            vy: (0.7 + Math.random() * 1.3) * speedMult,
            size: 3.5 + Math.random() * 4,
            color: palette[i % palette.length],
            alpha: 0.85,
            rot: Math.random() * Math.PI * 2,
            vrot: (Math.random() - 0.5) * 0.12 * speedMult,
            life: 0,
            maxLife: Infinity,
          });
        }
      }
      if (effects.lights) {
        const total = Math.round(20 * countMult);
        for (let i = 0; i < total; i++) {
          particles.push({
            kind: 'light',
            x: Math.random() * width,
            y: Math.random() * height,
            vx: (Math.random() - 0.5) * 0.25 * speedMult,
            vy: -(0.2 + Math.random() * 0.45) * speedMult,
            size: 2 + Math.random() * 4.5,
            color: i % 2 === 0 ? accent : secondaryAccent,
            alpha: 0.35 + Math.random() * 0.5,
            rot: Math.random() * Math.PI * 2,
            vrot: 0.03 * speedMult,
            life: 0,
            maxLife: Infinity,
          });
        }
      }
    };

    spawnAmbient();

    const spawnFireworkBurst = () => {
      const cx = width * (0.14 + Math.random() * 0.72);
      const cy = height * (0.15 + Math.random() * 0.45);
      const burstCount = Math.round(22 * countMult);
      const burstColor = palette[Math.floor(Math.random() * palette.length)];
      for (let i = 0; i < burstCount; i++) {
        const angle = (Math.PI * 2 * i) / burstCount + Math.random() * 0.2;
        const speed = (1.1 + Math.random() * 2.2) * speedMult;
        particles.push({
          kind: 'spark',
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed,
          size: 1.8 + Math.random() * 2,
          color: i % 3 === 0 ? '#FFFFFF' : burstColor,
          alpha: 1,
          rot: 0,
          vrot: 0,
          life: 0,
          maxLife: 45 + Math.random() * 30,
        });
      }
    };

    let rafId = 0;
    let lastFirework = 0;
    let paused = document.hidden;

    const onVisibility = () => {
      paused = document.hidden;
    };
    document.addEventListener('visibilitychange', onVisibility);

    const fireworkInterval = Math.max(700, Math.round(2100 / (speedMult * (countMult * 0.85 + 0.15))));

    const tick = (now: number) => {
      rafId = window.requestAnimationFrame(tick);
      if (paused) return;

      ctx.clearRect(0, 0, width, height);

      if (effects.fireworks && now - lastFirework > fireworkInterval) {
        lastFirework = now;
        spawnFireworkBurst();
      }

      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vrot;
        p.life += 1;

        if (p.kind === 'spark') {
          p.vy += 0.03 * speedMult;
          p.vx *= 0.985;
          p.alpha = Math.max(0, 1 - p.life / p.maxLife);
          if (p.life >= p.maxLife) {
            particles.splice(i, 1);
            continue;
          }
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'snow') {
          if (p.y > height + 6) {
            p.y = -6;
            p.x = Math.random() * width;
          }
          if (p.x < -8) p.x = width + 6;
          if (p.x > width + 8) p.x = -6;
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'light') {
          if (p.y < -12) {
            p.y = height + 10;
            p.x = Math.random() * width;
          }
          const pulse = 0.45 + 0.55 * Math.sin(p.rot);
          ctx.globalAlpha = p.alpha * pulse;
          const grad = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.size * 2.2);
          grad.addColorStop(0, p.color);
          grad.addColorStop(1, 'rgba(255,255,255,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(p.x, p.y, p.size * 2.2, 0, Math.PI * 2);
          ctx.fill();
        } else if (p.kind === 'flower') {
          if (p.y > height + 12) {
            p.y = -12;
            p.x = Math.random() * width;
          }
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.beginPath();
          ctx.ellipse(0, 0, p.size, p.size * 0.55, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        } else if (p.kind === 'confetti') {
          if (p.y > height + 10) {
            p.y = -10;
            p.x = Math.random() * width;
          }
          ctx.save();
          ctx.translate(p.x, p.y);
          ctx.rotate(p.rot);
          ctx.globalAlpha = p.alpha;
          ctx.fillStyle = p.color;
          ctx.fillRect(-p.size, -p.size * 0.35, p.size * 2, p.size * 0.7);
          ctx.restore();
        }
      }
      ctx.globalAlpha = 1;
    };

    if (effects.fireworks) {
      spawnFireworkBurst();
    }
    rafId = window.requestAnimationFrame(tick);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', onVisibility);
      resizeObserver.disconnect();
    };
  }, [
    effects.fireworks,
    effects.flowers,
    effects.confetti,
    effects.snowfall,
    effects.lights,
    effects.speed,
    effects.intensity,
    accent,
    secondaryAccent,
  ]);

  const handleLinkClick = (rawLink: string) => {
    const clean = safeLink(rawLink);
    if (onNavigate) {
      onNavigate(clean);
      return;
    }
    if (clean.startsWith('#')) {
      const target = document.getElementById(clean.slice(1));
      target?.scrollIntoView({ behavior: 'smooth' });
      return;
    }
    if (clean.startsWith('/')) {
      window.location.assign(clean);
      return;
    }
    window.open(clean, '_blank', 'noopener,noreferrer');
  };

  const activeBanner = visibleBanners[slideIndex] || null;
  const isMobilePreview = previewMode === 'mobile';
  const bannerImage = activeBanner
    ? isMobilePreview
      ? activeBanner.mobileImageUrl || activeBanner.desktopImageUrl
      : activeBanner.desktopImageUrl || activeBanner.mobileImageUrl
    : '';

  const headlineClass =
    theme.typographyStyle === 'gold-silver'
      ? 'bg-clip-text text-transparent'
      : '';

  const headlineStyle: React.CSSProperties =
    theme.typographyStyle === 'gold-silver'
      ? {
          backgroundImage: `linear-gradient(120deg, ${accent} 0%, #FFFFFF 45%, ${secondaryAccent} 70%, ${accent} 100%)`,
        }
      : { color: textColor };

  return (
    <div
      ref={containerRef}
      className={`relative overflow-hidden rounded-3xl border border-white/15 shadow-xl ${
        isMobilePreview ? 'min-h-[300px]' : 'min-h-[220px] md:min-h-[270px]'
      } ${className}`}
      style={{
        background: `radial-gradient(circle at 80% 18%, ${accent}2E 0%, transparent 45%), linear-gradient(135deg, ${bgFrom} 0%, ${bgVia} 52%, ${bgTo} 100%)`,
      }}
    >
      {/* Optional Uploaded Promotional Banner Backdrop */}
      {activeBanner && bannerImage && (
        <div className="absolute inset-0">
          {previewMode === 'auto' && activeBanner.desktopImageUrl && activeBanner.mobileImageUrl ? (
            <>
              <img
                src={activeBanner.desktopImageUrl}
                alt={activeBanner.title || campaign.headline}
                className="hidden sm:block w-full h-full object-cover opacity-55"
              />
              <img
                src={activeBanner.mobileImageUrl}
                alt={activeBanner.title || campaign.headline}
                className="block sm:hidden w-full h-full object-cover opacity-55"
              />
            </>
          ) : (
            <img
              src={bannerImage}
              alt={activeBanner.title || campaign.headline}
              className="w-full h-full object-cover opacity-55"
            />
          )}
          <div
            className="absolute inset-0"
            style={{
              background: `linear-gradient(95deg, ${bgFrom}E6 0%, ${bgVia}B8 52%, ${bgTo}75 100%)`,
            }}
          />
        </div>
      )}

      {/* Lightweight Canvas Effects Layer */}
      <canvas
        ref={canvasRef}
        className="pointer-events-none absolute inset-0 w-full h-full"
        aria-hidden="true"
      />

      {/* Top Controls (Music Toggle only when admin enables it; defaults OFF) */}
      {effects.music && (
        <button
          type="button"
          onClick={toggleMusic}
          aria-label={musicPlaying ? 'Mute festive chime' : 'Play festive chime'}
          className="absolute top-3 right-3 z-20 inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-black/45 backdrop-blur-sm border border-white/20 text-[11px] font-semibold text-white hover:bg-black/65 transition-colors"
        >
          {musicPlaying ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
          <span>{musicPlaying ? 'Sound On' : 'Play Chime'}</span>
        </button>
      )}

      {/* Main Content */}
      <div
        className={`relative z-10 flex flex-col justify-center h-full ${
          isMobilePreview ? 'p-5 gap-3' : 'p-6 md:p-10 md:flex-row md:items-center md:justify-between gap-6'
        }`}
      >
        <div className="max-w-xl space-y-2.5">
          {theme.badgeText && (
            <div
              className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[10px] font-bold tracking-[0.14em] uppercase border"
              style={{
                borderColor: `${accent}66`,
                backgroundColor: `${accent}20`,
                color: accent,
              }}
            >
              <Sparkles className="w-3 h-3" />
              <span>{theme.badgeText}</span>
            </div>
          )}

          <h2
            className={`font-display font-black tracking-tight leading-[1.08] ${
              isMobilePreview ? 'text-2xl' : 'text-2xl sm:text-4xl md:text-[2.6rem]'
            } ${headlineClass}`}
            style={headlineStyle}
          >
            {activeBanner?.title || campaign.headline}
          </h2>

          <p
            className={`${isMobilePreview ? 'text-xs' : 'text-sm md:text-base'} font-medium leading-relaxed`}
            style={{ color: `${textColor}E6` }}
          >
            {activeBanner?.subtitle || campaign.subtitle}
          </p>

          {campaign.offerLine && (
            <p
              className="text-xs md:text-sm font-semibold tracking-wide"
              style={{ color: secondaryAccent }}
            >
              {campaign.offerLine}
            </p>
          )}

          <div className="pt-2 flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => handleLinkClick(activeBanner?.targetLink || campaign.ctaLink)}
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs md:text-sm font-bold shadow-lg transition-transform hover:scale-[1.02] active:scale-[0.98]"
              style={{
                backgroundColor: accent,
                color: '#0D0E12',
              }}
            >
              <span>{activeBanner?.ctaText || campaign.ctaText || 'Shop Now'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Live Countdown Card */}
        {countdown && (
          <div
            className="shrink-0 rounded-2xl border backdrop-blur-md bg-black/35 px-4 py-3.5 text-center shadow-lg"
            style={{ borderColor: `${accent}44` }}
          >
            <p
              className="text-[10px] font-bold uppercase tracking-[0.14em] mb-2"
              style={{ color: accent }}
            >
              {countdown.done ? 'Celebration Is Live!' : 'Countdown To Celebration'}
            </p>
            {!countdown.done ? (
              <div className="flex items-center justify-center gap-2 font-mono-tabular">
                {[
                  { label: 'Days', value: countdown.days },
                  { label: 'Hrs', value: countdown.hours },
                  { label: 'Min', value: countdown.minutes },
                  { label: 'Sec', value: countdown.seconds },
                ].map((unit) => (
                  <div
                    key={unit.label}
                    className="min-w-[44px] px-2 py-1.5 rounded-xl bg-white/10 border border-white/15"
                  >
                    <div
                      className="text-base md:text-lg font-black leading-none"
                      style={{ color: textColor }}
                    >
                      {unit.value}
                    </div>
                    <div className="text-[9px] uppercase tracking-wider text-white/70 mt-1">
                      {unit.label}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-sm font-bold" style={{ color: secondaryAccent }}>
                Happy Celebrations!
              </p>
            )}
          </div>
        )}
      </div>

      {/* Multi-Slide Controls */}
      {visibleBanners.length > 1 && (
        <>
          <button
            type="button"
            onClick={() =>
              setSlideIndex((prev) => (prev - 1 + visibleBanners.length) % visibleBanners.length)
            }
            aria-label="Previous festival banner"
            className="absolute left-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-black/45 border border-white/20 text-white flex items-center justify-center hover:bg-black/70"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setSlideIndex((prev) => (prev + 1) % visibleBanners.length)}
            aria-label="Next festival banner"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 z-20 w-8 h-8 rounded-full bg-black/45 border border-white/20 text-white flex items-center justify-center hover:bg-black/70"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5">
            {visibleBanners.map((b, idx) => (
              <button
                key={b.id}
                type="button"
                aria-label={`View banner ${idx + 1}`}
                onClick={() => setSlideIndex(idx)}
                className={`h-1.5 rounded-full transition-all ${
                  idx === slideIndex ? 'w-6 bg-white' : 'w-1.5 bg-white/45 hover:bg-white/75'
                }`}
              />
            ))}
          </div>
        </>
      )}
    </div>
  );
};
