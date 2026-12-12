const STANDARD_CLASSES = ['Class 6', 'Class 7', 'Class 8', 'Class 9', 'Class 10'];

function canonicalizeClassName(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (trimmed.toLowerCase() === 'all classes' || trimmed.toLowerCase() === 'all') {
    return 'All Classes';
  }
  const matchedStandard = STANDARD_CLASSES.find(
    (cls) => cls.toLowerCase() === trimmed.toLowerCase()
  );
  return matchedStandard || trimmed;
}

/**
 * Converts a single class string, comma-separated class string, or array of classes
 * into an ordered, deduplicated array of class names.
 * Returns [] when input represents "All Classes" or is empty.
 * @param {string|string[]|null|undefined} input
 * @returns {string[]}
 */
function parseClassList(input) {
  if (!input) return [];

  const rawItems = Array.isArray(input)
    ? input
    : String(input).split(',');

  const normalized = [];
  const seen = new Set();

  for (const raw of rawItems) {
    const item = canonicalizeClassName(String(raw ?? ''));
    if (!item) continue;
    if (item === 'All Classes') {
      return [];
    }
    const key = item.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      normalized.push(item);
    }
  }

  return normalized.sort((a, b) => {
    const idxA = STANDARD_CLASSES.indexOf(a);
    const idxB = STANDARD_CLASSES.indexOf(b);
    if (idxA !== -1 && idxB !== -1) return idxA - idxB;
    if (idxA !== -1) return -1;
    if (idxB !== -1) return 1;
    return a.localeCompare(b);
  });
}

/**
 * Normalizes a class selection (string, comma-separated string, or array) into
 * the database string format (e.g. "Class 6, Class 7" or "All Classes" or null).
 * @param {string|string[]|null|undefined} input
 * @param {{ defaultValue?: string|null }} [options]
 * @returns {string|null}
 */
function normalizeClassSelection(input, { defaultValue = null } = {}) {
  if (input === undefined || input === null) {
    return defaultValue;
  }

  const rawItems = Array.isArray(input)
    ? input
    : String(input).split(',');

  const cleaned = rawItems
    .map((item) => canonicalizeClassName(String(item ?? '')))
    .filter(Boolean);

  if (cleaned.length === 0) {
    return defaultValue;
  }

  if (cleaned.some((item) => item === 'All Classes')) {
    return 'All Classes';
  }

  const unique = parseClassList(cleaned);
  return unique.length > 0 ? unique.join(', ') : defaultValue;
}

/**
 * Checks whether a student in `studentClass` should see a resource assigned to `resourceClass`.
 * @param {string|string[]|null|undefined} resourceClass
 * @param {string|null|undefined} studentClass
 * @returns {boolean}
 */
function matchesStudentClass(resourceClass, studentClass) {
  if (!studentClass || !String(studentClass).trim()) {
    return true;
  }

  const targetClasses = parseClassList(resourceClass);
  if (targetClasses.length === 0) {
    return true;
  }

  const studentNorm = String(studentClass).trim().toLowerCase();
  return targetClasses.some((cls) => cls.toLowerCase() === studentNorm);
}

module.exports = {
  STANDARD_CLASSES,
  canonicalizeClassName,
  parseClassList,
  normalizeClassSelection,
  matchesStudentClass
};
