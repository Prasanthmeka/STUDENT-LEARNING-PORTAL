import axios from 'axios';

export const getApiUrl = () => {
  const envUrl = process.env.REACT_APP_API_URL || 'http://localhost:5000/api';
  if (window.location.hostname && window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1') {
    return envUrl.replace('localhost', window.location.hostname).replace('127.0.0.1', window.location.hostname);
  }
  return envUrl;
};

const API = axios.create({
  baseURL: getApiUrl()
});

// Add token to requests
API.interceptors.request.use((config) => {
  const token = localStorage.getItem('token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  
  const subscribedSubjects = localStorage.getItem('subscribedSubjects');
  if (subscribedSubjects) {
    config.headers['X-Subscribed-Subjects'] = subscribedSubjects;
  }
  return config;
});

// Handle global 401 unauthorized / session invalidation responses
API.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response && error.response.status === 401) {
      const errorMsg = error.response.data?.error || '';
      const isLoginRequest = error.config && error.config.url && error.config.url.endsWith('/auth/login');
      const isRegisterRequest = error.config && error.config.url && error.config.url.endsWith('/auth/register');
      const isSendOtpRequest = error.config && error.config.url && error.config.url.endsWith('/auth/send-otp');

      if (!isLoginRequest && !isRegisterRequest && !isSendOtpRequest) {
        localStorage.removeItem('token');
        localStorage.removeItem('subscribedSubjects');
        localStorage.removeItem('activePlan');
        localStorage.removeItem('loginType');

        if (window.location.pathname !== '/' && window.location.pathname !== '/login') {
          if (errorMsg.includes('another device') || errorMsg.includes('Session invalidated')) {
            window.location.href = '/login?error=session_expired';
          } else {
            window.location.href = '/login?error=unauthorized';
          }
        }
      }
    }
    return Promise.reject(error);
  }
);

// Auth APIs
export const authAPI = {
  sendOtp: (data) => API.post('/auth/send-otp', data),
  register: (userData) => API.post('/auth/register', userData),
  login: (credentials) => API.post('/auth/login', credentials),
  getProfile: () => API.get('/auth/profile'),
  getUsers: () => API.get('/auth/users'),
  updateUserRole: (id, role) => API.put(`/auth/users/${id}/role`, { role })
};

// Video APIs
export const videoAPI = {
  createVideo: (videoData) => API.post('/videos', videoData),
  fetchPlaylist: (playlistUrl) => API.post('/videos/fetch-playlist', { playlist_url: playlistUrl }),
  createPlaylist: (playlistData) => API.post('/videos/playlist', playlistData),
  getVideos: () => API.get('/videos'),
  getAdminVideos: () => API.get('/videos/admin'),
  getVideo: (id) => API.get(`/videos/${id}`),
  updateVideo: (id, data) => API.put(`/videos/${id}`, data),
  deleteVideo: (id) => API.delete(`/videos/${id}`),
  bulkDeleteVideos: (ids) => API.post('/videos/bulk-delete', { ids })
};

// Material APIs
export const materialAPI = {
  createMaterial: (materialData) => API.post('/materials', materialData),
  getMaterials: () => API.get('/materials'),
  getMaterial: (id) => API.get(`/materials/${id}`),
  getMaterialContent: (id) => API.get(`/materials/${id}/content`, { responseType: 'arraybuffer' }),
  getMaterialViewerFallback: (id) => API.get(`/materials/${id}/viewer-fallback`),
  updateMaterial: (id, data) => API.put(`/materials/${id}`, data),
  deleteMaterial: (id) => API.delete(`/materials/${id}`)
};

// Quiz APIs
export const quizAPI = {
  createQuiz: (quizData) => API.post('/quizzes', quizData),
  getQuizzes: () => API.get('/quizzes'),
  getQuiz: (id) => API.get(`/quizzes/${id}`),
  submitQuiz: (id, answers, startedAt) => API.post(`/quizzes/${id}/submit`, { answers, startedAt }),
  getAttempt: (quizId, attemptId) => API.get(`/quizzes/${quizId}/attempt/${attemptId}`),
  getMyAttempts: (quizId) => API.get(`/quizzes/${quizId}/my-attempts`),
  getAllAttempts: (quizId) => API.get(`/quizzes/${quizId}/all-attempts`),
  deleteAttempt: (attemptId) => API.delete(`/quizzes/attempt/${attemptId}`)
};

// Leaderboard APIs
export const leaderboardAPI = {
  getLeaderboard: () => API.get('/leaderboard'),
  getStudentRank: (studentId) => API.get(`/leaderboard/student/${studentId}`)
};

// Subscription APIs
export const subscriptionAPI = {
  createSubscription: (data) => API.post('/subscriptions', data),
  getMySubscription: () => API.get('/subscriptions/my-subscription'),
  upgradeSubscription: (subscriptionId, data) => API.put(`/subscriptions/${subscriptionId}`, data),
  getPrices: () => API.get('/subscriptions/prices')
};

// Course APIs
export const courseAPI = {
  getCourses: () => API.get('/courses')
};

// Analytics APIs
export const analyticsAPI = {
  getStudentDashboard: () => API.get('/analytics/student-dashboard'),
  getAdminDashboard: () => API.get('/analytics/admin-dashboard'),
  getAdminSubjectDashboard: (subjectName) => API.get(`/analytics/admin-subject-dashboard/${subjectName}`)
};

// Settings APIs
export const settingsAPI = {
  getSettings: () => API.get('/admin/settings'),
  updateSettings: (data) => API.put('/admin/settings', data)
};

// AI Assistant APIs
export const aiAPI = {
  chat: (message, history, language) => API.post('/ai/chat', { message, history, language }),
  summarize: (materialId, text, actionType, language) => API.post('/ai/summarize', { materialId, text, actionType, language }),
  generateQuiz: (materialId, text, count, subject) => API.post('/ai/generate-quiz', { materialId, text, count, subject }),
  explainAnswer: (attemptId) => API.post('/ai/explain-answer', { attemptId }),
  getRecommendations: () => API.post('/ai/recommendations')
};

// User/Student APIs
export const userAPI = {
  deleteUser: (id) => API.delete(`/users/${id}`),
  updateUserSubscription: (id, data) => API.put(`/users/${id}/subscription`, data)
};

// Notification APIs
export const notificationAPI = {
  getNotifications: () => API.get('/notifications'),
  markRead: (id) => API.put(`/notifications/${id}/read`),
  markAllRead: () => API.put('/notifications/mark-all-read')
};

// Live Class (Google Meet) APIs
export const liveClassAPI = {
  getLiveClasses: (subject) =>
    API.get('/live-class', { params: subject && subject !== 'All' ? { subject } : undefined }),
  createLiveClass: (data) => API.post('/live-class', data),
  updateLiveClass: (id, data) => API.put(`/live-class/${id}`, data),
  deleteLiveClass: (id) => API.delete(`/live-class/${id}`)
};

export default API;
