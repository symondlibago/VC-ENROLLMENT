import axios from 'axios';
export const API_HOST =
  import.meta.env.VITE_API_URL ||
  `${window.location.protocol}//${window.location.hostname}:8000`;

// Create axios instance with base configuration
const api = axios.create({
  baseURL: `${API_HOST}/api`,
  headers: {
    'Content-Type': 'application/json',
    'Accept': 'application/json',
  },
});

// Every call in this file hands back response.data and rethrows the server's
// own error body when there is one, so callers never unwrap axios themselves.
const unwrap = async (request, fallbackMessage) => {
  try {
    const response = await request;
    return response.data;
  } catch (error) {
    throw error.response?.data || { success: false, message: fallbackMessage };
  }
};

// Request interceptor to add auth token and handle FormData
api.interceptors.request.use(
  (config) => {
    // Falls back to the LMS token, the mirror of what the LMS client already
    // does. Portal routes check auth only, so an LMS token is accepted there —
    // which is what lets someone who signed in on the LMS tab leave the LMS
    // and use their portal.
    const token = localStorage.getItem('auth_token') || localStorage.getItem('lms_auth_token');
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    
    // If the request data is FormData, let the browser set the correct Content-Type with boundary
    if (config.data instanceof FormData) {
      delete config.headers['Content-Type'];
    }
    
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// A dead session can make several requests fail at once. Without this, each
// one would send the page somewhere and restart the others.
let sessionEndHandled = false;

// Response interceptor to handle errors
api.interceptors.response.use(
  (response) => {
    return response;
  },
  (error) => {
    // Endpoints where a 401 is an expected "wrong credentials" answer, NOT an
    // expired session. For these we must let the error through so the login
    // page can show the real message instead of force-reloading.
    const requestUrl = error.config?.url || '';
    const isAuthEndpoint =
      requestUrl.includes('/login') ||
      requestUrl.includes('/login/verify-pin');

    if (error.response?.status === 401 && !isAuthEndpoint && !sessionEndHandled) {
      // Either token counts as a session, since either can authorise these
      // calls. With no token at all a 401 is simply an unauthenticated
      // request, and tearing the app down for it is what used to reload the
      // page on a loop.
      const hadSession =
        !!localStorage.getItem('auth_token') || !!localStorage.getItem('lms_auth_token');

      if (hadSession) {
        sessionEndHandled = true;

        localStorage.removeItem('auth_token');
        localStorage.removeItem('user_data');
        localStorage.removeItem('lms_auth_token');
        localStorage.removeItem('lms_user_data');

        // Go to the public page rather than reloading the route that just
        // failed — reloading is what turned one dead session into a loop.
        window.location.replace('/');
      }
    }

    return Promise.reject(error);
  }
);


// Auth API methods
export const authAPI = {
  // Login user
  login: async (credentials) => {
    try {
      const response = await api.post('/login', credentials);
      if (response.data.success && response.data.data && response.data.data.user) {
        localStorage.setItem('auth_token', response.data.data.token);
        localStorage.setItem('user_data', JSON.stringify(response.data.data.user));
      }
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Login failed' };
    }
  },

  // Register user
  register: async (userData) => {
    try {
      const response = await api.post('/register', {
        ...userData,
        password_confirmation: userData.confirmPassword
      });
      // ✅ FIX: Check that the user object exists before setting it
      if (response.data.success && response.data.data && response.data.data.user) {
        localStorage.setItem('auth_token', response.data.data.token);
        localStorage.setItem('user_data', JSON.stringify(response.data.data.user));
      }
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Registration failed' };
    }
  },

  // Reset password
  sendPasswordResetOtp: async (email) => {
    try {
      const response = await api.post('/forgot-password', { email });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to send OTP' };
    }
  },

  resetPasswordWithOtp: async (data) => {
    try {
      const response = await api.post('/reset-password-with-otp', data);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to reset password' };
    }
  },

  // Logout user
  logout: async () => {
    try {
      await api.post('/logout');
    } catch (error) {
      console.error('Logout error:', error);
    } finally {
      // Always clear local storage
      localStorage.removeItem('auth_token');
      localStorage.removeItem('user_data');
    }
  },

  // --- NEW: Verify Email Change with OTP ---
  verifyEmailChange: async (otpData) => {
    try {
      const response = await api.post('/user/profile/verify-email-change', otpData);
      if (response.data.success && response.data.data && response.data.data.user) {
        localStorage.setItem('user_data', JSON.stringify(response.data.data.user));
      }
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to verify OTP' };
    }
  },


  // Get current user
  getUser: async () => {
    try {
      const response = await api.get('/user');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to get user data' };
    }
  },

  // Check if user is authenticated
  isAuthenticated: () => {
    const token = localStorage.getItem('auth_token');
    const userData = localStorage.getItem('user_data');
    return !!(token && userData);
  },

  // Get stored user data
  getUserData: () => {
    const userData = localStorage.getItem('user_data');
    if (!userData) {
      return null;
    }
    try {
      return JSON.parse(userData);
    } catch (error) {
      console.error("Error parsing user data from localStorage:", error);
      localStorage.removeItem('auth_token');
      localStorage.removeItem('user_data');
      return null;
    }
  },

   // --- NEW: Update User Profile ---
   updateProfile: async (profileData) => {
    try {
      const response = await api.put('/user/profile', profileData);
      if (response.data.success && response.data.data && response.data.data.user) {
        localStorage.setItem('user_data', JSON.stringify(response.data.data.user));
      }
      return response.data; 
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update profile' };
    }
  },


  // --- NEW: Change User Password ---
  changePassword: async (passwordData) => {
    try {
      const response = await api.put('/user/password', passwordData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to change password' };
    }
  },

  // --- NEW: Verify Secondary PIN ---
  verifyPin: async (pinData) => {
    try {
      const response = await api.post('/login/verify-pin', pinData);
      if (response.data.success && response.data.data && response.data.data.user) {
        localStorage.setItem('auth_token', response.data.data.token);
        localStorage.setItem('user_data', JSON.stringify(response.data.data.user));
      }
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'PIN verification failed' };
    }
  },

  // --- NEW: Update User PIN ---
  updatePin: async (pinData) => {
    try {
      // Endpoint requires auth, interceptor will add token
      const response = await api.post('/user/pin', pinData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update PIN' };
    }
  },

  sendPinResetOtp: async (email) => {
    try {
      const response = await api.post('/forgot-pin/send-otp', { email });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to send OTP.' };
    }
  },

  verifyPinResetOtp: async (email, otp) => {
    try {
      const response = await api.post('/forgot-pin/verify-otp', { email, otp });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'OTP verification failed.' };
    }
  },

  resetPinWithToken: async (data) => {
    try {
      const response = await api.post('/forgot-pin/reset-pin', data);
      if (response.data.success && response.data.data && response.data.data.user) {
        localStorage.setItem('auth_token', response.data.data.token);
        localStorage.setItem('user_data', JSON.stringify(response.data.data.user));
      }
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to reset PIN.' };
    }
  },
};

// Health check
export const healthCheck = async () => {
  try {
    const response = await api.get('/health');
    return response.data;
  } catch (error) {
    throw error.response?.data || { success: false, message: 'Health check failed' };
  }
};

// Program API methods
export const programAPI = {
  // Get all programs
  getAll: async () => {
    try {
      const response = await api.get('/programs');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch programs' };
    }
  },

  // Get single program
  getById: async (id) => {
    try {
      const response = await api.get(`/programs/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch program' };
    }
  },

  // Create new program
  create: async (programData) => {
    try {
      const response = await api.post('/programs', programData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to create program' };
    }
  },

  // Update program
  update: async (id, programData) => {
    try {
      const response = await api.put(`/programs/${id}`, programData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update program' };
    }
  },

  // Delete program
  delete: async (id) => {
    try {
      const response = await api.delete(`/programs/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to delete program' };
    }
  }
};

// Course API methods
export const courseAPI = {
  // Get all courses
  getAll: async () => {
    try {
      const response = await api.get('/courses');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch courses' };
    }
  },

  // Get single course
  getById: async (id) => {
    try {
      const response = await api.get(`/courses/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch course' };
    }
  },

  // Create new course
  create: async (courseData) => {
    try {
      const response = await api.post('/courses', courseData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to create course' };
    }
  },

  // Update course
  update: async (id, courseData) => {
    try {
      const response = await api.put(`/courses/${id}`, courseData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update course' };
    }
  },

  // Delete course
  delete: async (id) => {
    try {
      const response = await api.delete(`/courses/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to delete course' };
    }
  }
};

// Subject Api
export const subjectAPI = {

  // Search Subjects
  searchSubjects: async (searchTerm, courseId) => {
    try {
      const response = await api.get('/subjects/search', {
        params: { q: searchTerm, course_id: courseId }
      });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to search subjects' };
    }
  },

  getEnrolledStudents: async (id) => {
    const response = await api.get(`/subjects/${id}/students`);
    return response.data;
  },

  // Get all subjects
  getAll: async () => {
    try {
      const response = await api.get('/subjects');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch subjects' };
    }
  },

  // Get subjects by course ID.
  // Archived subjects are left out unless asked for, so every enrollment
  // picker is safe by default and only the curriculum screen opts in.
  getByCourse: async (courseId, year, semester, includeArchived = false) => {
    try {
      const response = await api.get(`/courses/${courseId}/subjects`, {
        params: { year, semester, include_archived: includeArchived ? 1 : undefined }
      });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch subjects for this course' };
    }
  },

  // Get single subject
  getById: async (id) => {
    try {
      const response = await api.get(`/subjects/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch subject' };
    }
  },

  // Create new subject
  create: async (subjectData) => {
    try {
      const response = await api.post('/subjects', subjectData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to create subject' };
    }
  },

  // Update subject
  update: async (id, subjectData) => {
    try {
      const response = await api.put(`/subjects/${id}`, subjectData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update subject' };
    }
  },

  // Delete subject. Refused by the server when grades or enrolled students
  // are attached — archive those instead.
  delete: async (id) => {
    try {
      const response = await api.delete(`/subjects/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to delete subject' };
    }
  },

  // Retire a subject from the curriculum, keeping every record attached to it
  archive: async (id) => {
    try {
      const response = await api.post(`/subjects/${id}/archive`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to archive subject' };
    }
  },

  // Put an archived subject back into the curriculum
  restore: async (id) => {
    try {
      const response = await api.post(`/subjects/${id}/restore`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to restore subject' };
    }
  }
};

// Enrollment API methods
export const enrollmentAPI = {
  /**
   * The acknowledgement the enrollment form asks a student to accept.
   *
   * Fetched rather than kept in the client, so the wording shown, the version
   * recorded against the student and the text quoted back in their
   * confirmation email are all the same one.
   */
  getAcknowledgement: async () => {
    try {
      const response = await api.get('/enrollments/acknowledgement');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to load the acknowledgement' };
    }
  },

  submitEnrollment: async (enrollmentData) => {
    try {
      const response = await api.post('/enrollments', enrollmentData);
      return response.data;
    } catch (error) {
      // Extract validation errors if they exist
      if (error.response?.data?.errors) {
        throw {
          ...error.response.data,
          errors: error.response.data.errors
        };
      }
      throw error.response?.data || { success: false, message: 'Failed to submit enrollment' };
    }
  },

  checkEmail: async (email) => {
    try {
      const response = await api.post('/enrollments/check-email', { email });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to check email' };
    }
  },

  checkExistence: async (studentData) => {
    try {
      console.log('Checking existence with data:', studentData); // Debug log
      const response = await api.post('/enrollments/check-existence', studentData);
      console.log('Existence check response:', response.data); // Debug log
      return response.data;
    } catch (error) {
      console.error('Check existence error:', error);
      throw error.response?.data || { success: false, message: 'Check failed' };
    }
  },

  submitApproval: async (studentId, { status, remarks, roleName }) => {
    const response = await api.post(`/enrollments/${studentId}/approval`, {
        status,
        remarks,
        role: roleName
    });
    return response.data;
  },
  
  checkStatus: async (code) => {
    try {
      const response = await api.get(`/enrollments/code/${code}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to check enrollment status' };
    }
  },

  getPreEnrolledStudents: async () => {
    try {
      const response = await api.get('/enrollments');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch pre-enrolled students' };
    }
  },

  getPendingCount: async () => {
    try {
      const response = await api.get('/enrollments/pending-count');
      return response.data;
    } catch (error) {
      console.error('Failed to fetch enrollment count', error);
      return { count: 0 };
    }
  },

  getStudentDetails: async (id) => {
    try {
      const response = await api.get(`/enrollments/${id}/details`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch student details' };
    }
  },

  creditSubject: async (studentId, subjectId) => {
    try {
      const response = await api.post(`/enrollments/${studentId}/credit-subject`, { subject_id: subjectId });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to credit subject' };
    }
  },

  // Terms this student has subjects on record for, newest first — what the
  // COR button offers besides the current one.
  getPastTerms: async (studentId) => {
    try {
      const response = await api.get(`/students/${studentId}/past-terms`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to load their past terms' };
    }
  },

  // The subjects and payments of one finished term. No fees: the assessment
  // is rewritten at each re-enrolment, so an old term's figures are gone.
  getPastTermCor: async (studentId, { school_year, semester }) => {
    try {
      const response = await api.get(`/students/${studentId}/past-term-cor`, {
        params: { school_year, semester },
      });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to load that term' };
    }
  },

  getEnrolledStudents: async () => {
    try {
      const response = await api.get('/enrolled-students');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch enrolled students' };
    }
  },

  // Grades for the students ticked on the Students page, one row per subject.
  exportGrades: async (studentIds, filters = {}) => {
    try {
      const response = await api.post('/enrolled-students/grades-export', {
        student_ids: studentIds,
        ...filters,
      });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to export the grades' };
    }
  },

  updateStudentDetails: async (id, studentData) => {
    try {
      const response = await api.put(`/enrollments/${id}/details`, studentData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update student details' };
    }
  },

  // ID Releasing
  getStudentsForIdReleasing: async () => {
    try {
        const response = await api.get('/id-releasing/students');
        return response.data;
    } catch (error) {
        throw error.response?.data || { success: false, message: 'Failed to fetch students for ID releasing' };
    }
  },

  updateIdStatus: async (studentId, status) => {
    try {
        const response = await api.put(`/id-releasing/students/${studentId}/status`, { status });
        return response.data;
    } catch (error) {
        throw error.response?.data || { success: false, message: 'Failed to update ID status' };
    }
  },

  bulkUpdateIdStatus: async (studentIds, status) => {
    try {
        const response = await api.post(`/id-releasing/students/bulk-status`, { 
            student_ids: studentIds, 
            status 
        });
        return response.data;
    } catch (error) {
        throw error.response?.data || { success: false, message: 'Failed to bulk update ID status' };
    }
  },
  
  resetIdStatus: async () => {
    try {
        const response = await api.post('/id-releasing/reset');
        return response.data;
    } catch (error) {
        throw error.response?.data || { success: false, message: 'Failed to reset ID status' };
    }
  },

  // Student clearance. Every write is re-checked against the signer's
  // assigned lines on the server; nothing here is trusted from the client.
  clearance: {
    access: () => unwrap(api.get('/clearance/access'), 'Failed to check clearance access'),
    mine: () => unwrap(api.get('/clearance/mine'), 'Failed to load your clearance'),
    overview: (params) => unwrap(api.get('/clearance/overview', { params }), 'Failed to load the clearance board'),
    board: (params) => unwrap(api.get('/clearance/board', { params }), 'Failed to load the clearance list'),
    heldGrades: (params) => unwrap(api.get('/clearance/held-grades', { params }), 'Failed to load the held grades'),
    show: (clearanceId) => unwrap(api.get(`/clearance/clearances/${clearanceId}`), 'Failed to load that clearance'),
    scan: (token, params) => unwrap(api.post('/clearance/scan', { token, ...params }), 'That code could not be matched'),

    approve: (itemId, payload) => unwrap(api.post(`/clearance/items/${itemId}/approve`, payload), 'Failed to sign that line'),
    // Undo a signature given to the wrong student
    revoke: (itemId, payload) => unwrap(api.post(`/clearance/items/${itemId}/revoke`, payload), 'Failed to undo that signature'),
    bulkApprove: (payload) => unwrap(api.post('/clearance/bulk-approve', payload), 'Failed to sign those lines'),
    approveAll: (payload) => unwrap(api.post('/clearance/approve-all', payload), 'Failed to sign every line'),
    generate: (payload) => unwrap(api.post('/clearance/generate', payload), 'Failed to generate the clearances'),
  },

  /**
   * Faculty clearance.
   *
   * Only the views are its own. Signing goes through `clearance.approve`,
   * `bulkApprove` and `approveAll` above, because the server decides who may
   * sign a line in one place whoever the clearance belongs to — and calling
   * a second set of endpoints would be a second place for that to drift.
   */
  facultyClearance: {
    overview: (params) => unwrap(api.get('/faculty-clearance/overview', { params }), 'Failed to load the faculty clearance board'),
    board: (params) => unwrap(api.get('/faculty-clearance/board', { params }), 'Failed to load the faculty clearance list'),
    mine: () => unwrap(api.get('/faculty-clearance/mine'), 'Failed to load your clearance'),
    generate: (payload) => unwrap(api.post('/faculty-clearance/generate', payload), 'Failed to generate the faculty clearances'),
  },

  // Who signs which clearance line (admin only)
  clearanceRoles: {
    list: () => unwrap(api.get('/clearance-roles'), 'Failed to load the clearance lines'),
    assignableUsers: (params) => unwrap(api.get('/clearance-roles/assignable-users', { params }), 'Failed to load the accounts'),
    create: (payload) => unwrap(api.post('/clearance-roles', payload), 'Failed to add the line'),
    createSignatory: (payload) => unwrap(api.post('/clearance-roles/signatories', payload), 'Failed to create that account'),
    update: (roleId, payload) => unwrap(api.put(`/clearance-roles/${roleId}`, payload), 'Failed to update the line'),
    syncRole: (roleId, userIds) => unwrap(api.put(`/clearance-roles/${roleId}/users`, { user_ids: userIds }), 'Failed to update the signatories'),
    syncUser: (userId, roleIds) => unwrap(api.put(`/clearance-roles/users/${userId}`, { clearance_role_ids: roleIds }), 'Failed to update that account'),
  },

  // The school years offered in the enrolment screens. Reading is open to any
  // signed-in user; only the registrar and admin may change the list.
  schoolYears: {
    list: (params) => unwrap(api.get('/school-years', { params }), 'Failed to load the school years'),
    create: (payload) => unwrap(api.post('/school-years', payload), 'Failed to add the school year'),
    update: (id, payload) => unwrap(api.put(`/school-years/${id}`, payload), 'Failed to update the school year'),
    remove: (id) => unwrap(api.delete(`/school-years/${id}`), 'Failed to remove the school year'),
  },

  // ID monitoring — cards are counted per school year, slings and holders
  // are stocked like the uniform fabric: deliveries in, issuances out.
  idReleasing: {
    overview: (params) => unwrap(api.get('/id-releasing/overview', { params }), 'Failed to load the ID overview'),
    board: (params) => unwrap(api.get('/id-releasing/board', { params }), 'Failed to load the ID board'),
    records: (params) => unwrap(api.get('/id-releasing/records', { params }), 'Failed to load the ID records'),
    history: (studentId) => unwrap(api.get(`/id-releasing/students/${studentId}/history`), 'Failed to load the ID history'),
    searchStudents: (search) => unwrap(api.get('/id-releasing/students/search', { params: { search } }), 'Failed to search students'),

    markPrinted: (payload) => unwrap(api.post('/id-releasing/cards/print', payload), 'Failed to mark the IDs as printed'),
    markReleased: (payload) => unwrap(api.post('/id-releasing/cards/release', payload), 'Failed to release the IDs'),
    issueReplacement: (payload) => unwrap(api.post('/id-releasing/cards/replace', payload), 'Failed to record the replacement'),
    reportLost: (cardId, payload) => unwrap(api.post(`/id-releasing/cards/${cardId}/lost`, payload), 'Failed to report the ID as lost'),
    deleteCard: (cardId) => unwrap(api.delete(`/id-releasing/cards/${cardId}`), 'Failed to remove the card record'),

    supplies: (params) => unwrap(api.get('/id-releasing/supplies', { params }), 'Failed to load the ID supplies'),
    movements: (params) => unwrap(api.get('/id-releasing/supplies/movements', { params }), 'Failed to load the stock movements'),
    createItem: (payload) => unwrap(api.post('/id-releasing/supplies/items', payload), 'Failed to add the item'),
    updateItem: (itemId, payload) => unwrap(api.put(`/id-releasing/supplies/items/${itemId}`, payload), 'Failed to update the item'),
    addStock: (payload) => unwrap(api.post('/id-releasing/supplies/deliveries', payload), 'Failed to record the delivery'),
    issueStock: (payload) => unwrap(api.post('/id-releasing/supplies/issuances', payload), 'Failed to record the issuance'),
    deleteDelivery: (id) => unwrap(api.delete(`/id-releasing/supplies/deliveries/${id}`), 'Failed to remove the delivery'),
    deleteIssuance: (id) => unwrap(api.delete(`/id-releasing/supplies/issuances/${id}`), 'Failed to remove the issuance'),
  },

  // NEW: Check if a continuing student can enroll in the next term
  checkEnrollmentEligibility: async (studentId) => {
    try {
        const response = await api.get(`/enrollments/continuing/${studentId}/eligibility`);
        return response.data;
    } catch (error) {
        throw error.response?.data || { success: false, message: 'Failed to check enrollment eligibility' };
    }
  },

  // NEW: Search for enrolled students
  searchEnrolledStudents: async (searchTerm) => {
    try {
      const response = await api.get('/enrolled-students/search', {
        params: { search: searchTerm }
      });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to search students' };
    }
  },

  // NEW: Submit enrollment for a continuing student
  submitContinuingEnrollment: async (enrollmentData) => {
    try {
      const response = await api.post('/enrollments/continuing', enrollmentData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to submit continuing enrollment' };
    }
  },

};

// Section API methods
export const sectionAPI = {
  getAll: async () => {
    try {
      const response = await api.get('/sections');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch sections' };
    }
  },

  getById: async (id) => {
    try {
      const response = await api.get(`/sections/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch section details' };
    }
  },

  create: async (sectionData) => {
    try {
      const response = await api.post('/sections', sectionData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to create section' };
    }
  },

  addStudents: async (sectionId, studentIds) => {
    try {
      const response = await api.post(`/sections/${sectionId}/students`, { student_ids: studentIds });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to add students to section' };
    }
  },

  removeStudent: async (sectionId, studentId) => {
    try {
      const response = await api.delete(`/sections/${sectionId}/students/${studentId}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to remove student from section' };
    }
  },

  removeStudents: async (sectionId, studentIds) => {
    try {
      const response = await api.post(`/sections/${sectionId}/students/bulk-remove`, { student_ids: studentIds });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to remove students from section' };
    }
  },

  update: async (id, sectionData) => {
    try {
      const response = await api.put(`/sections/${id}`, sectionData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update section' };
    }
  },

  delete: async (id) => {
    try {
      const response = await api.delete(`/sections/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to delete section' };
    }
  },

  toggleFull: async (id) => {
    try {
      const response = await api.post(`/sections/${id}/toggle-full`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update section status' };
    }
  },
};

// --- Upload Receipt API methods ---
export const uploadReceiptAPI = {

  getAll: async () => {
    try {
      const response = await api.get('/upload-receipts');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch receipts' };
    }
  },

  searchStudents: async (name) => {
    try {
      const response = await api.get('/upload-receipts/search-students', {
        params: { name }
      });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to search students' };
    }
  },


  upload: async (formData) => {
    try {
      const response = await api.post('/upload-receipts', formData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to save receipt' };
    }
  }
};

// --- Add Payment API methods ---
// INC (incomplete) completion forms
export const incAPI = {
  getAll: async (params = {}) => {
    try {
      const response = await api.get('/inc-records', { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch INC records' };
    }
  },

  processPayment: async (id, payload) => {
    try {
      const response = await api.post(`/inc-records/${id}/payment`, payload);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to process the payment' };
    }
  },

  // One receipt covering several of a student's INC subjects
  processPaymentBulk: async (payload) => {
    try {
      const response = await api.post('/inc-records/payment-bulk', payload);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to process the payment' };
    }
  },

  approve: async (id, step, remarks) => {
    try {
      const response = await api.post(`/inc-records/${id}/approve`, {
        ...(step ? { step } : {}),
        remarks,
      });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to record the approval' };
    }
  },

  revoke: async (id, step) => {
    try {
      const response = await api.post(`/inc-records/${id}/revoke`, { step });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to withdraw the approval' };
    }
  },
};

/**
 * Credential requests: filed by the registrar, cleared by the library,
 * laboratory and program head, paid at the cashier, then released with a claim
 * stub that is emailed to the student.
 */
export const credentialAPI = {
  getAll: async (params = {}) => {
    try {
      const response = await api.get('/credential-requests', { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch credential requests' };
    }
  },

  // Students the registrar can file for; alumni are typed in by hand instead
  searchStudents: async (search) => {
    try {
      const response = await api.get('/credential-requests/students', { params: { search } });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to search students' };
    }
  },

  create: async (payload) => {
    try {
      const response = await api.post('/credential-requests', payload);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to file the request' };
    }
  },

  update: async (id, payload) => {
    try {
      const response = await api.put(`/credential-requests/${id}`, payload);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update the request' };
    }
  },

  approve: async (id, step, remarks) => {
    try {
      const response = await api.post(`/credential-requests/${id}/approve`, {
        ...(step ? { step } : {}),
        remarks,
      });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to record the clearance' };
    }
  },

  processPayment: async (id, payload) => {
    try {
      const response = await api.post(`/credential-requests/${id}/payment`, payload);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to process the payment' };
    }
  },

  release: async (id, payload) => {
    try {
      const response = await api.post(`/credential-requests/${id}/release`, payload);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to release the request' };
    }
  },

  resendEmail: async (id, email) => {
    try {
      const response = await api.post(`/credential-requests/${id}/resend-email`, email ? { email } : {});
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to send the claim stub' };
    }
  },

  revoke: async (id, step) => {
    try {
      const response = await api.post(`/credential-requests/${id}/revoke`, { step });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to withdraw the approval' };
    }
  },

  cancel: async (id, remarks) => {
    try {
      const response = await api.post(`/credential-requests/${id}/cancel`, { remarks });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to cancel the request' };
    }
  },
};

/**
 * Transcript of records. Read-only: the registrar pulls a student's record,
 * corrects it on screen and the document is built in the browser, so there is
 * nothing to save.
 */
export const transcriptAPI = {
  getForStudent: async (preEnrolledStudentId) => {
    try {
      const response = await api.get(`/transcripts/${preEnrolledStudentId}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: "Failed to load the student's record" };
    }
  },

  /**
   * Unfinished transcripts, so a record that takes two days to assemble does
   * not have to be typed twice.
   */
  drafts: {
    list: async () => {
      try {
        const response = await api.get('/transcript-drafts');
        return response.data;
      } catch (error) {
        throw error.response?.data || { success: false, message: 'Failed to load your drafts' };
      }
    },

    get: async (id) => {
      try {
        const response = await api.get(`/transcript-drafts/${id}`);
        return response.data;
      } catch (error) {
        throw error.response?.data || { success: false, message: 'Failed to open that draft' };
      }
    },

    // No id creates a new draft; an id updates the one already saved, so the
    // registrar saving twice does not leave two half-finished copies behind.
    save: async (id, payload, title) => {
      try {
        const body = { payload, ...(title ? { title } : {}) };
        const response = id
          ? await api.put(`/transcript-drafts/${id}`, body)
          : await api.post('/transcript-drafts', body);
        return response.data;
      } catch (error) {
        throw error.response?.data || { success: false, message: 'Failed to save the draft' };
      }
    },

    remove: async (id) => {
      try {
        const response = await api.delete(`/transcript-drafts/${id}`);
        return response.data;
      } catch (error) {
        throw error.response?.data || { success: false, message: 'Failed to delete that draft' };
      }
    },
  },
};

/**
 * Uniform fabric: stock on hand, deliveries coming in and the metres sold to
 * students at the cashier. The summary and the two lists are separate calls so
 * paging a table never re-runs the stock figures.
 */
export const fabricAPI = {
  getSummary: async (params = {}) => {
    try {
      const response = await api.get('/uniform-fabric', { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to load fabric stock' };
    }
  },

  getPurchases: async (params = {}) => {
    try {
      const response = await api.get('/uniform-fabric/purchases', { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to load purchases' };
    }
  },

  getDeliveries: async (params = {}) => {
    try {
      const response = await api.get('/uniform-fabric/deliveries', { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to load deliveries' };
    }
  },

  searchStudents: async (search) => {
    try {
      const response = await api.get('/uniform-fabric/students', { params: { search } });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to search students' };
    }
  },

  recordPurchase: async (payload) => {
    try {
      const response = await api.post('/uniform-fabric/purchases', payload);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to record the purchase' };
    }
  },

  recordDelivery: async (payload) => {
    try {
      const response = await api.post('/uniform-fabric/deliveries', payload);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to record the delivery' };
    }
  },

  deletePurchase: async (id) => {
    try {
      const response = await api.delete(`/uniform-fabric/purchases/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to remove the purchase' };
    }
  },

  deleteDelivery: async (id) => {
    try {
      const response = await api.delete(`/uniform-fabric/deliveries/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to remove the delivery' };
    }
  },
};

export const paymentAPI = {
  // Every payment record with its term payments — used by the balances report
  getAll: async () => {
    try {
      const response = await api.get('/payments');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch payments' };
    }
  },

  create: async (paymentData) => {
    try {
      const response = await api.post('/payments', paymentData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to save payment' };
    }
  },

  getByStudentId: async (studentId) => {
    try {
      const response = await api.get(`/students/${studentId}/payment`);
      return response.data;
    } catch (error) {
      // A 404 error is expected if they haven't paid, so we throw it
      // to be caught by the modal
      throw error.response?.data || { success: false, message: 'Failed to fetch payment data' };
    }
  },

  getPaymentForAuthenticatedStudent: async () => {
    try {
      const response = await api.get('/student/payment-history');
      return response.data;
    } catch (error) {
       // Gracefully handle 404 (No record found)
      const message = error.response?.data?.message || 'Failed to fetch payment data';
      throw { success: false, message, status: error.response?.status };
    }
  },

  // Daily collections — term payments AND INC receipts taken on a date
  // (YYYY-MM-DD), in O.R. order, plus the deposit recorded against that day.
  getByDate: async (date) => {
    try {
      const response = await api.get('/term-payments/by-date', { params: { date } });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch daily collections' };
    }
  },

  // Void a receipt: reverts the collection behind it and leaves the O.R. on
  // the day's list marked cancelled, so the sequence has no gap.
  cancelCollection: async ({ date, reference, reason }) => {
    try {
      const response = await api.post('/term-payments/cancel', { date, reference, reason });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to cancel that receipt' };
    }
  },

  // Fix an O.R. number or an amount typed wrong at the window. Pass only the
  // field that moved: one left out is one the server leaves exactly as it is.
  // The number moves on every charge under the receipt; the amount only where
  // the receipt is a single charge.
  correctCollection: async (payload) => {
    try {
      const response = await api.post('/term-payments/correct', payload);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update that receipt' };
    }
  },

  // What was banked for that day's takings. One record per day, replaced.
  saveDailyDeposit: async ({ date, amount_deposited, deposited_date }) => {
    try {
      const response = await api.post('/term-payments/daily-deposit', {
        date, amount_deposited, deposited_date,
      });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to save the deposit' };
    }
  },
};

// Schedule API methods
export const scheduleAPI = {
  // Get schedules by subject ID
  getBySubject: async (subjectId) => {
    try {
      const response = await api.get(`/subjects/${subjectId}/schedules`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch schedules for this subject' };
    }
  },

  // Get single schedule
  getById: async (id) => {
    try {
      const response = await api.get(`/schedules/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch schedule' };
    }
  },

  // Create new schedule
  create: async (scheduleData) => {
    try {
      const response = await api.post('/schedules', scheduleData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to create schedule' };
    }
  },

  // Update schedule
  update: async (id, scheduleData) => {
    try {
      const response = await api.put(`/schedules/${id}`, scheduleData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update schedule' };
    }
  },

  // Delete schedule
  delete: async (id) => {
    try {
      const response = await api.delete(`/schedules/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to delete schedule' };
    }
  }
};

// Subject Change
export const subjectChangeAPI = {
  searchStudents: async (searchTerm) => {
    try {
      const response = await api.get('/students/search', { params: { search: searchTerm } });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to search students' };
    }
  },

  getStudentSubjectDetails: async (studentId, year, semester) => {
    try {
      const response = await api.get(`/students/${studentId}/subject-details`, { params: { year, semester } });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch subject details' };
    }
  },

  createRequest: async (requestData) => {
    try {
      const response = await api.post('/subject-change-requests', requestData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to create request' };
    }
  },

  getAllRequests: async () => {
    try {
      const response = await api.get('/subject-change-requests');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch requests' };
    }
  },

  getRequestDetails: async (id) => {
    try {
      const response = await api.get(`/subject-change-requests/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch request details' };
    }
  },

  processRequest: async (id, { status, remarks }) => {
    try {
      const response = await api.post(`/subject-change-requests/${id}/process`, { status, remarks });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to process request' };
    }
  },
};

// --- Shiftee API methods ---
export const shifteeAPI = {
  // Search for enrolled students who can shift
  searchStudents: async (searchTerm) => {
    try {
      // This can reuse the same student search endpoint if the criteria are the same
      const response = await api.get('/students/search', { params: { search: searchTerm } });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to search students' };
    }
  },

  // Get all programs and courses available for shifting
  getShiftingData: async () => {
    try {
      // You'll need to create this endpoint on your backend
      const response = await api.get('/shifting/data'); 
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch shifting data' };
    }
  },

  // Create a new shiftee request
  createRequest: async (requestData) => {
    try {
      // Endpoint for submitting a new request
      const response = await api.post('/shiftee-requests', requestData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to create shiftee request' };
    }
  },

  // Get all pending and past shiftee requests
  getAllRequests: async () => {
    try {
      const response = await api.get('/shiftee-requests');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch shiftee requests' };
    }
  },

  // Get details for a single request (for the modal)
  getRequestDetails: async (id) => {
    try {
      const response = await api.get(`/shiftee-requests/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch request details' };
    }
  },
  
  // Process a request (approve/reject)
  processRequest: async (id, { status, remarks }) => {
    try {
      const response = await api.post(`/shiftee-requests/${id}/process`, { status, remarks });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to process request' };
    }
  },
};

// User API methods
export const userAPI = {
  getAll: async () => {
    try {
      const response = await api.get('/users');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch admin staff' };
    }
  },

  create: async (userData) => {
    try {
      const response = await api.post('/users', userData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to create admin staff' };
    }
  },

  update: async (id, userData) => {
    try {
      const response = await api.put(`/users/${id}`, userData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update user' };
    }
  },

  delete: async (id) => {
    try {
      const response = await api.delete(`/users/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to delete user' };
    }
  },
};


// --- Instructor API methods ---
export const instructorAPI = {
  getAll: async () => {
    try {
      const response = await api.get('/instructors');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch instructors' };
    }
  },

  getRoster: async () => {
    try {
      const response = await api.get('/instructor/roster');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch class roster' };
    }
  },

  getSchedule: async () => {
    try {
      const response = await api.get('/instructor/schedule');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch schedule' };
    }
  },

  // term: optional { school_year, semester } to view a past term's roster
  getGradeableStudents: async (term = {}) => {
    try {
      const params = {};
      if (term.school_year) params.school_year = term.school_year;
      if (term.semester) params.semester = term.semester;
      const response = await api.get('/instructor/gradeable-students', { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch students for grading' };
    }
  },

  bulkUpdateGrades: async (gradesData) => {
    try {
      const response = await api.post('/instructor/grades/bulk-update', { grades: gradesData });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to submit grades' };
    }
  },

  create: async (instructorData) => {
    try {
      const response = await api.post('/instructors', instructorData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to create instructor' };
    }
  },

  update: async (id, instructorData) => {
    try {
      const response = await api.put(`/instructors/${id}`, instructorData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update instructor' };
    }
  },

  delete: async (id) => {
    try {
      const response = await api.delete(`/instructors/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to delete instructor' };
    }
  },

  // term: optional { school_year, semester } to scope the roster to one term
  getSpecificRoster: async (instructorId, term = {}) => {
    try {
      const params = {};
      if (term.school_year) params.school_year = term.school_year;
      if (term.semester) params.semester = term.semester;
      const response = await api.get(`/instructors/${instructorId}/roster`, { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch instructor roster' };
    }
  },
};

export const gradeAPI = {
  getStudentGrades: async (studentId, { year, semester }) => {
    try {
      // Create a params object to handle optional filters
      const params = {};
      if (year) params.year = year;
      if (semester) params.semester = semester;

      const response = await api.get(`/students/${studentId}/grades`, { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch student grades' };
    }
  },

  updateStudentGrades: async (gradesData) => {
    try {
      // This will send an array of grade objects to be updated.
      const response = await api.post('/grades/update-batch', { grades: gradesData });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update grades' };
    }
  },
};

// --- ADD THIS: Management API (for grading periods) ---
export const managementAPI = {
  getGradingPeriods: async () => {
    try {
      const response = await api.get('/management/grading-periods');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch grading periods' };
    }
  },

  updateGradingPeriods: async (periodsData) => {
    try {
      const response = await api.post('/management/grading-periods', periodsData);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update grading periods' };
    }
  },
};

// --- Student API methods ---
export const studentAPI = {
  getEnrolledSubjects: async () => {
    try {
      const response = await api.get('/student/enrolled-subjects');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch enrolled subjects' };
    }
  },

  getMyGrades: async ({ year, semester }) => {
    try {
      const params = {};
      if (year && year !== 'all') params.year = year;
      if (semester && semester !== 'all') params.semester = semester;

      const response = await api.get('/student/grades', { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch grades' };
    }
  },

  getCurriculum: async () => {
    try {
      const response = await api.get('/student/curriculum');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch curriculum' };
    }
  },

  getSchedule: async () => {
    try {
      const response = await api.get('/student/schedule');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch schedule' };
    }
  },

  checkMyEnrollmentEligibility: async () => {
    try {
      const response = await api.get('/student/eligibility'); 
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to check enrollment eligibility' };
    }
  },

  getSubjectsForNextTerm: async (year, semester) => {
    try {
      const response = await api.get('/student/subjects-for-term', {
        params: { year, semester }
      }); 
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to fetch subjects.' };
    }
  },

};



export default api;

/**
 * Term payments from before the system, typed up from the paper ledger.
 * See the migration for why these are kept out of the live payments table.
 */
export const historicalPaymentAPI = {
  // A page at a time: this table grows by thousands of rows a sitting.
  getAll: async (params = {}) => {
    try {
      const response = await api.get('/historical-payments', { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to load historical payments' };
    }
  },

  // Which terms have already been keyed in, so a term is not done twice
  getSummary: async () => {
    try {
      const response = await api.get('/historical-payments/summary');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to load the summary' };
    }
  },

  // One sitting's batch, saved in a single transaction
  saveBatch: async (entries) => {
    try {
      const response = await api.post('/historical-payments', { entries });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to save the entries' };
    }
  },

  // Everything matching a filter, for the PDF — capped server side
  exportRows: async (params = {}) => {
    try {
      const response = await api.get('/historical-payments/export', { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to build the export' };
    }
  },

  update: async (id, entry) => {
    try {
      const response = await api.put(`/historical-payments/${id}`, entry);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update the entry' };
    }
  },

  remove: async (id) => {
    try {
      const response = await api.delete(`/historical-payments/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to remove the entry' };
    }
  },
};

/**
 * Counter takings that belong to no other table: CORs, COEs, photocopies and
 * anything else paid for at the window.
 */
export const otherCollectionAPI = {
  // The counter price list behind the particulars dropdown
  getFeeTypes: async () => {
    try {
      const response = await api.get('/other-collections/fee-types');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to load the price list' };
    }
  },

  // Students a receipt can be attached to. A walk-in need not be one.
  searchStudents: async (search) => {
    try {
      const response = await api.get('/other-collections/students', { params: { search } });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to search students' };
    }
  },

  // A page at a time: this grows by a handful of rows a day, forever.
  getAll: async (params = {}) => {
    try {
      const response = await api.get('/other-collections', { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to load collections' };
    }
  },

  // Totals computed in the database, not over the page being looked at
  getSummary: async (params = {}) => {
    try {
      const response = await api.get('/other-collections/summary', { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to load the totals' };
    }
  },

  // One receipt: several charges sharing an O.R., saved in one transaction
  save: async (receipt) => {
    try {
      const response = await api.post('/other-collections', receipt);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to save the receipt' };
    }
  },

  update: async (id, charge) => {
    try {
      const response = await api.put(`/other-collections/${id}`, charge);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to update the charge' };
    }
  },

  remove: async (id) => {
    try {
      const response = await api.delete(`/other-collections/${id}`);
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to remove the charge' };
    }
  },

  exportRows: async (params = {}) => {
    try {
      const response = await api.get('/other-collections/export', { params });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to build the export' };
    }
  },
};

/**
 * Irregular students enrolled in a subject that no section of theirs teaches,
 * and the sections that could take them.
 */
export const sectionGapAPI = {
  getAll: async () => {
    try {
      const response = await api.get('/section-gaps');
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to check section assignments' };
    }
  },

  // A list, so a screenful of fixes is one request
  assign: async (assignments) => {
    try {
      const response = await api.post('/section-gaps/assign', { assignments });
      return response.data;
    } catch (error) {
      throw error.response?.data || { success: false, message: 'Failed to assign' };
    }
  },
};

/**
 * The audit trail. Read-only: there is no write endpoint to call.
 *
 * The feed is paged on the last id seen rather than a page number, so loading
 * more cannot skip or repeat an entry when something is written while the
 * reader is partway down the list.
 */
export const activityLogAPI = {
  getAll: async (params = {}) => {
    const query = Object.fromEntries(
      Object.entries(params).filter(([, v]) => v !== null && v !== undefined && v !== ''),
    );

    return unwrap(
      api.get('/activity-logs', { params: query }),
      'Failed to load the activity log',
    );
  },

  getFilters: async () =>
    unwrap(api.get('/activity-logs/filters'), 'Failed to load the activity filters'),
};

/**
 * The career-guidance contact book: schools visited, and who was met there.
 *
 * These are prospects rather than students of this school, which is why none
 * of it goes through the enrolment endpoints.
 */
export const careerGuidanceAPI = {
  getSchools: async () =>
    unwrap(api.get('/career-guidance/schools'), 'Failed to load the schools'),

  // Every school with its full list, in one call, for the exports.
  getExport: async () =>
    unwrap(api.get('/career-guidance/export'), 'Failed to build the export'),

  createSchool: async (payload) =>
    unwrap(api.post('/career-guidance/schools', payload), 'Failed to add the school'),

  updateSchool: async (schoolId, payload) =>
    unwrap(api.put(`/career-guidance/schools/${schoolId}`, payload), 'Failed to update the school'),

  // Takes the names collected there with it.
  deleteSchool: async (schoolId) =>
    unwrap(api.delete(`/career-guidance/schools/${schoolId}`), 'Failed to remove the school'),

  getStudents: async (schoolId) =>
    unwrap(api.get(`/career-guidance/schools/${schoolId}/students`), 'Failed to load the list'),

  addStudent: async (schoolId, payload) =>
    unwrap(api.post(`/career-guidance/schools/${schoolId}/students`, payload), 'Failed to add them'),

  updateStudent: async (studentId, payload) =>
    unwrap(api.put(`/career-guidance/students/${studentId}`, payload), 'Failed to update them'),

  // Tick somebody off the to-call list, or put them back on it. Sends the
  // state wanted rather than "flip it", so a double tap cannot land inverted.
  setContacted: async (studentId, contacted) =>
    unwrap(
      api.post(`/career-guidance/students/${studentId}/contacted`, { contacted }),
      'Failed to update their status',
    ),

  deleteStudent: async (studentId) =>
    unwrap(api.delete(`/career-guidance/students/${studentId}`), 'Failed to remove them'),
};
