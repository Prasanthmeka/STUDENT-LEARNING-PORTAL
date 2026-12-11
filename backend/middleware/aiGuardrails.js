/**
 * Safety & Input Validation Middleware for LearnoQube AI Assistant
 * Allows students to ask any general, academic, coding, career, or curiosity question
 * while filtering out harmful, explicit, or abusive prompts.
 */

const MAX_QUERY_LENGTH = 4000;

const BLOCKED_TOPICS_REGEX = [
  // Dangerous / Self-harm / Illegal
  /\b(malware|ransomware|phishing|ddos|jailbreak)\b/i,
  /\b(make a bomb|build a weapon|suicide|self[- ]?harm)\b/i,
  // Adult / Explicit
  /\b(porn|pornography|nudity|erotic|nsfw)\b/i
];

function validateEducationalContext(req, res, next) {
  const query = req.body.message || req.body.question || req.body.text || '';

  if (!query || typeof query !== 'string' || !query.trim()) {
    return res.status(400).json({ error: 'A valid question is required.' });
  }

  const trimmedQuery = query.trim();

  if (trimmedQuery.length > MAX_QUERY_LENGTH) {
    return res.status(400).json({
      error: `Question is too long. Please keep it under ${MAX_QUERY_LENGTH} characters.`
    });
  }

  // Content safety check for harmful/explicit queries
  for (const pattern of BLOCKED_TOPICS_REGEX) {
    if (pattern.test(trimmedQuery)) {
      return res.status(200).json({
        message: 'I cannot help with harmful, explicit, or unsafe requests. Please ask another question!',
        offTopic: true
      });
    }
  }

  next();
}

module.exports = validateEducationalContext;
