import {
  Languages,
  BookOpenText,
  BookOpen,
  Calculator,
  Atom,
  FlaskConical,
  Leaf,
  Globe
} from 'lucide-react';

export const ALL_SUBJECTS = [
  'Telugu',
  'Hindi',
  'English',
  'Maths',
  'Physics',
  'Chemistry',
  'Biology',
  'Social'
];

export const ALLOWED_SUBJECT_KEYS = [
  'TELUGU',
  'HINDI',
  'ENGLISH',
  'SOCIAL',
  'PHYSICS',
  'CHEMISTRY',
  'MATHS',
  'BIOLOGY',
  'SOCIAL STUDIES'
];

export function subjectsMatch(a, b) {
  const aNorm = (a || '').toLowerCase().trim();
  const bNorm = (b || '').toLowerCase().trim();
  return (
    aNorm === bNorm ||
    ((aNorm === 'social' || aNorm === 'social studies') &&
      (bNorm === 'social' || bNorm === 'social studies'))
  );
}

export const SUBJECT_META = {
  Telugu: {
    label: 'Telugu',
    tagline: 'Language & classic prose',
    Icon: Languages,
    cardBg: 'from-amber-50/90 via-white to-orange-50/60',
    iconGradient: 'from-amber-400 to-orange-500 shadow-amber-500/30',
    watermark: 'text-amber-500/10',
    titleHover: 'group-hover:text-amber-600',
    pillBg: 'bg-amber-50 text-amber-700 border-amber-200/70',
    ctaHover: 'group-hover:bg-amber-500 group-hover:text-white group-hover:border-amber-500',
    borderHover: 'hover:border-amber-300',
    glowHover: 'hover:shadow-amber-500/15',
    heroBg: 'from-amber-500 via-orange-500 to-amber-600'
  },
  Hindi: {
    label: 'Hindi',
    tagline: 'Grammar & comprehension',
    Icon: BookOpenText,
    cardBg: 'from-rose-50/90 via-white to-pink-50/60',
    iconGradient: 'from-rose-400 to-pink-600 shadow-rose-500/30',
    watermark: 'text-rose-500/10',
    titleHover: 'group-hover:text-rose-600',
    pillBg: 'bg-rose-50 text-rose-700 border-rose-200/70',
    ctaHover: 'group-hover:bg-rose-500 group-hover:text-white group-hover:border-rose-500',
    borderHover: 'hover:border-rose-300',
    glowHover: 'hover:shadow-rose-500/15',
    heroBg: 'from-rose-500 via-pink-500 to-rose-600'
  },
  English: {
    label: 'English',
    tagline: 'Reading, grammar & writing',
    Icon: BookOpen,
    cardBg: 'from-blue-50/90 via-white to-indigo-50/60',
    iconGradient: 'from-blue-500 to-indigo-600 shadow-blue-500/30',
    watermark: 'text-blue-500/10',
    titleHover: 'group-hover:text-blue-600',
    pillBg: 'bg-blue-50 text-blue-700 border-blue-200/70',
    ctaHover: 'group-hover:bg-blue-600 group-hover:text-white group-hover:border-blue-600',
    borderHover: 'hover:border-blue-300',
    glowHover: 'hover:shadow-blue-500/15',
    heroBg: 'from-blue-500 via-indigo-500 to-blue-600'
  },
  Maths: {
    label: 'Maths',
    tagline: 'Formulas & problem solving',
    Icon: Calculator,
    cardBg: 'from-purple-50/90 via-white to-violet-50/60',
    iconGradient: 'from-purple-500 to-violet-600 shadow-purple-500/30',
    watermark: 'text-purple-500/10',
    titleHover: 'group-hover:text-purple-600',
    pillBg: 'bg-purple-50 text-purple-700 border-purple-200/70',
    ctaHover: 'group-hover:bg-purple-600 group-hover:text-white group-hover:border-purple-600',
    borderHover: 'hover:border-purple-300',
    glowHover: 'hover:shadow-purple-500/15',
    heroBg: 'from-purple-500 via-violet-600 to-indigo-600'
  },
  Physics: {
    label: 'Physics',
    tagline: 'Laws, motion & mechanics',
    Icon: Atom,
    cardBg: 'from-cyan-50/90 via-white to-sky-50/60',
    iconGradient: 'from-cyan-500 to-sky-600 shadow-cyan-500/30',
    watermark: 'text-cyan-500/10',
    titleHover: 'group-hover:text-cyan-600',
    pillBg: 'bg-cyan-50 text-cyan-700 border-cyan-200/70',
    ctaHover: 'group-hover:bg-cyan-600 group-hover:text-white group-hover:border-cyan-600',
    borderHover: 'hover:border-cyan-300',
    glowHover: 'hover:shadow-cyan-500/15',
    heroBg: 'from-cyan-500 via-sky-500 to-blue-600'
  },
  Chemistry: {
    label: 'Chemistry',
    tagline: 'Elements & reactions',
    Icon: FlaskConical,
    cardBg: 'from-emerald-50/90 via-white to-teal-50/60',
    iconGradient: 'from-emerald-400 to-teal-600 shadow-emerald-500/30',
    watermark: 'text-emerald-500/10',
    titleHover: 'group-hover:text-emerald-600',
    pillBg: 'bg-emerald-50 text-emerald-700 border-emerald-200/70',
    ctaHover: 'group-hover:bg-emerald-600 group-hover:text-white group-hover:border-emerald-600',
    borderHover: 'hover:border-emerald-300',
    glowHover: 'hover:shadow-emerald-500/15',
    heroBg: 'from-emerald-500 via-teal-500 to-emerald-600'
  },
  Biology: {
    label: 'Biology',
    tagline: 'Life science & anatomy',
    Icon: Leaf,
    cardBg: 'from-lime-50/90 via-white to-green-50/60',
    iconGradient: 'from-green-500 to-emerald-600 shadow-green-500/30',
    watermark: 'text-green-500/10',
    titleHover: 'group-hover:text-green-600',
    pillBg: 'bg-green-50 text-green-700 border-green-200/70',
    ctaHover: 'group-hover:bg-green-600 group-hover:text-white group-hover:border-green-600',
    borderHover: 'hover:border-green-300',
    glowHover: 'hover:shadow-green-500/15',
    heroBg: 'from-green-500 via-emerald-500 to-teal-600'
  },
  Social: {
    label: 'Social Studies',
    tagline: 'History, civics & geography',
    Icon: Globe,
    cardBg: 'from-fuchsia-50/90 via-white to-pink-50/60',
    iconGradient: 'from-fuchsia-500 to-pink-600 shadow-fuchsia-500/30',
    watermark: 'text-fuchsia-500/10',
    titleHover: 'group-hover:text-fuchsia-600',
    pillBg: 'bg-fuchsia-50 text-fuchsia-700 border-fuchsia-200/70',
    ctaHover: 'group-hover:bg-fuchsia-600 group-hover:text-white group-hover:border-fuchsia-600',
    borderHover: 'hover:border-fuchsia-300',
    glowHover: 'hover:shadow-fuchsia-500/15',
    heroBg: 'from-fuchsia-500 via-pink-500 to-purple-600'
  }
};
