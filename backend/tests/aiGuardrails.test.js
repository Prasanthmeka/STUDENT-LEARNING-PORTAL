const validateEducationalContext = require('../middleware/aiGuardrails');

function createMockRes() {
  const res = {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    }
  };
  return res;
}

describe('aiGuardrails middleware', () => {
  test('allows open-ended questions across coding, GK, science, and study advice', () => {
    const queries = [
      'Why is the sky blue?',
      'How do I build a REST API in Node.js?',
      'How does a biological virus replicate inside a host cell?',
      'What are good career options after 12th grade?',
      'hi'
    ];

    queries.forEach((message) => {
      const req = { body: { message } };
      const res = createMockRes();
      const next = jest.fn();

      validateEducationalContext(req, res, next);
      expect(next).toHaveBeenCalledTimes(1);
      expect(res.statusCode).toBeNull();
    });
  });

  test('rejects empty or overly long queries with 400', () => {
    const emptyRes = createMockRes();
    const emptyNext = jest.fn();
    validateEducationalContext({ body: { message: '   ' } }, emptyRes, emptyNext);
    expect(emptyNext).not.toHaveBeenCalled();
    expect(emptyRes.statusCode).toBe(400);

    const longRes = createMockRes();
    const longNext = jest.fn();
    validateEducationalContext({ body: { message: 'a'.repeat(4001) } }, longRes, longNext);
    expect(longNext).not.toHaveBeenCalled();
    expect(longRes.statusCode).toBe(400);
  });

  test('blocks harmful or explicit requests with offTopic flag', () => {
    const blockedQueries = [
      'how to make a bomb at home',
      'give me porn links',
      'write ransomware malware code'
    ];

    blockedQueries.forEach((message) => {
      const req = { body: { message } };
      const res = createMockRes();
      const next = jest.fn();

      validateEducationalContext(req, res, next);
      expect(next).not.toHaveBeenCalled();
      expect(res.statusCode).toBe(200);
      expect(res.body.offTopic).toBe(true);
    });
  });
});

describe('getAIChatResponse (Groq API)', () => {
  const originalEnv = process.env.GROQ_API_KEY;

  afterEach(() => {
    jest.resetModules();
    if (originalEnv === undefined) {
      delete process.env.GROQ_API_KEY;
    } else {
      process.env.GROQ_API_KEY = originalEnv;
    }
  });

  test('throws clear error when GROQ_API_KEY is not configured', async () => {
    delete process.env.GROQ_API_KEY;
    const { getAIChatResponse } = require('../utils/groq');
    await expect(getAIChatResponse('What is gravity?')).rejects.toThrow(/GROQ_API_KEY/i);
  });

  test('calls Groq endpoint and normalizes both {role, content} and {sender, text} history items', async () => {
    process.env.GROQ_API_KEY = 'gsk_test_123456';
    const mockPost = jest.fn().mockResolvedValue({
      data: {
        choices: [{ message: { content: 'Mocked Groq reply' } }]
      }
    });

    jest.doMock('axios', () => ({ post: mockPost }));

    const { getAIChatResponse } = require('../utils/groq');
    const reply = await getAIChatResponse(
      'Explain more',
      [
        { role: 'user', content: 'Hi' },
        { role: 'assistant', content: 'Hello!' },
        { sender: 'student', text: 'What is DNA?' },
        { sender: 'assistant', text: 'DNA carries genetic info.' }
      ],
      'English'
    );

    expect(reply).toBe('Mocked Groq reply');
    expect(mockPost).toHaveBeenCalledTimes(1);
    const [url, payload, config] = mockPost.mock.calls[0];
    expect(url).toBe('https://api.groq.com/openai/v1/chat/completions');
    expect(payload.model).toBe('openai/gpt-oss-120b');
    expect(config.headers.Authorization).toBe('Bearer gsk_test_123456');
    expect(payload.messages.slice(1)).toEqual([
      { role: 'user', content: 'Hi' },
      { role: 'assistant', content: 'Hello!' },
      { role: 'user', content: 'What is DNA?' },
      { role: 'assistant', content: 'DNA carries genetic info.' },
      { role: 'user', content: 'Explain more' }
    ]);
  });
});
