import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import { Toaster } from 'sonner';
import Sidebar from './components/layout/Sidebar';
import Header from './components/layout/Header';
import SmoothScroll from './components/layout/SmoothScroll';
import NumberInputGuard from './components/layout/NumberInputGuard';
import Dashboard from './components/pages/Dashboard';
import Students from './components/pages/Students';
import Courses from './components/pages/Courses';
import Enrollment from './components/pages/Enrollment';
import AddingDroppingSubjects from './components/pages/AddingDroppingSubjects';
import Shiftee from './components/pages/Shiftee';
import FacultyAdminStaff from './components/pages/FacultyAdminStaff';
import Grades from './components/pages/Grades';
import IDReleasing from './components/pages/IDReleasing';
import Clearance from './components/pages/Clearance';
import FacultyClearance from './components/pages/FacultyClearance';
import StudentClearance from './components/studentpage/StudentClearance';
import InstructorClearance from './components/instructorpage/InstructorClearance';
import IncRecords from './components/pages/IncRecords';
import CredentialRequests from './components/pages/CredentialRequests';
import UniformFabric from './components/pages/UniformFabric';
import TermPayment from './components/pages/TermPayment';
import HistoricalPayments from './components/pages/HistoricalPayments';
import OtherCollections from './components/pages/OtherCollections';
import ActivityLogs from './components/pages/ActivityLogs';
import CareerGuidance from './components/pages/CareerGuidance';
import Settings from './components/pages/Settings';
import LandingPage from './components/auth/LandingPage';
import LoginPage from './components/auth/LoginPage';
import VipcWebsite from './components/VIPC/VipcWebsite';
import FristProcessEnrollment from './components/Enrollment Process/FristProcessEnrollment';
import CheckStatus from './components/pages/CheckStatus';
import UploadReceipt from './components/pages/UploadReceipt';
import { authAPI } from './services/api';
import './App.css';
import ClassRoster from './components/instructorpage/ClassRoster';
import InstructorSchedule from './components/instructorpage/InstructorSchedule';
import ClassRecord from './components/instructorpage/ClassRecord';
import StudentGrades from './components/instructorpage/StudentGrades';
import SubjectEnrolled from './components/studentpage/SubjectEnrolled';
import StudentGrade from './components/studentpage/StudentGrade';
import EvaluationRecords from './components/studentpage/EvaluationRecords';
import StudentSchedule from './components/studentpage/StudentSchedule';
import StudentEnrollmentEligibility from './components/studentpage/StudentEnrollmentEligibility';
import StudentPayments from './components/studentpage/StudentPayments';
import LmsDashboard from './components/LMS/pages/LmsDashboard';
import LmsSubjects from './components/LMS/pages/LmsSubjects';
import LmsSubjectDetail from './components/LMS/pages/LmsSubjectDetail';
import LmsSubmissionsOverview from './components/LMS/pages/LmsSubmissionsOverview';
import LmsGradebook from './components/LMS/pages/LmsGradebook';
import LmsCalendar from './components/LMS/pages/LmsCalendar';
import { lmsAuthAPI } from './components/LMS/api/lmsApi';


/**
 * Addresses that open the sign-in form directly.
 *
 * The unauthenticated side of the app is a view state rather than a set of
 * routes, so the path is read once on load instead of being routed to. Both
 * spellings are accepted because both are what people type.
 */
const SIGN_IN_PATHS = ['/login', '/signin', '/sign-in'];

function App() {
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  // App now opens on the public VIPC website; "Online Enrollment" hands off to
  // the existing 'landing' view (login + start new enrollment).
  const [currentView, setCurrentView] = useState('vipc');
  const [user, setUser] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    const checkScreenSize = () => {
      setIsMobile(window.innerWidth < 1024);
      if (window.innerWidth < 1024) {
        setIsCollapsed(true);
      }
    };

    checkScreenSize();
    window.addEventListener('resize', checkScreenSize);
    return () => window.removeEventListener('resize', checkScreenSize);
  }, []);

  useEffect(() => {
    const checkAuth = () => {
      if (authAPI.isAuthenticated()) {
        const userData = authAPI.getUserData();
        setUser(userData);
        setIsAuthenticated(true);
        setCurrentView('dashboard');
      } else if (localStorage.getItem('lms_auth_token')) {
        // LMS-only session (signed in via LMS Login tab) — enter main shell with LMS user.
        const lmsUser = lmsAuthAPI.getUser();
        if (lmsUser) {
          setUser(lmsUser);
          setIsAuthenticated(true);
          setCurrentView('dashboard');
        }
      } else if (SIGN_IN_PATHS.includes(window.location.pathname.replace(/\/+$/, '').toLowerCase())) {
        // Staff who were given the address go straight to the sign-in form
        // rather than through the public site and its landing page.
        setCurrentView('login');
      }
      setIsLoading(false);
    };

    checkAuth();
  }, []);

  const handleGetStarted = () => setCurrentView('login');
  const handleEnrollNow = () => setCurrentView('enrollment');
  const handleOnlineEnrollment = () => setCurrentView('landing'); // VIPC website -> enrollment landing
  const handleBackToWebsite = () => setCurrentView('vipc');        // landing -> back to public website
  const handleCheckStatus = () => setCurrentView('checkstatus');
  const handleUploadReceipt = () => setCurrentView('uploadreceipt');

  const handleLogin = () => {
    const userData = authAPI.getUserData();
    // Signing in on the portal ends any LMS session. Letting both live at once
    // is what left half-authorised pages behind — a portal page with only an
    // LMS token answers 401 on every request.
    localStorage.removeItem('lms_auth_token');
    localStorage.removeItem('lms_user_data');
    // Reset URL so the Sidebar's role-redirect picks the right landing page
    // (an instructor goes to Class Roster, a student to Subject Enrolled).
    window.history.replaceState({}, '', '/');
    setUser(userData);
    setIsAuthenticated(true);
    setCurrentView('dashboard');
  };

  const handleLmsLogin = () => {
    // Read the LMS user first: it falls back to the portal user, which is
    // about to be cleared.
    const lmsUser = lmsAuthAPI.getUser();
    if (!lmsUser) return;
    // The mirror of the above — an LMS sign-in ends any portal session.
    localStorage.removeItem('auth_token');
    localStorage.removeItem('user_data');
    // Set URL to /lms BEFORE mounting the Router so BrowserRouter reads
    // the new path on its initial mount inside the dashboard shell.
    window.history.replaceState({}, '', '/lms');
    setUser(lmsUser);
    setIsAuthenticated(true);
    setCurrentView('dashboard');
  };
  const handleBack = () => setCurrentView('landing');
  const handleBackToEnrollment = () => setCurrentView('enrollment');
  const handleLogout = async () => {
    try {
      await authAPI.logout();
    } catch (error) {
      console.error('Logout error:', error);
    }
    try {
      await lmsAuthAPI.logout();
    } catch (error) {
      // ignore — best-effort
    }
    // Reset URL so the next login doesn't inherit /lms from this session.
    window.history.replaceState({}, '', '/');
    setUser(null);
    setIsAuthenticated(false);
    setCurrentView('vipc');
  };

  const layoutVariants = {
    initial: { opacity: 0 },
    animate: { opacity: 1, transition: { duration: 0.8, ease: [0.23, 1, 0.32, 1] } },
  };

  const mainContentVariants = {
    expanded: {
      marginLeft: isMobile ? 0 : '16rem',
      transition: { duration: 0.6, ease: [0.23, 1, 0.32, 1] },
    },
    collapsed: {
      marginLeft: isMobile ? 0 : '4rem',
      transition: { duration: 0.6, ease: [0.23, 1, 0.32, 1] },
    },
  };

  const pageTransitionVariants = {
    initial: { opacity: 0, x: 20, scale: 0.98 },
    animate: {
      opacity: 1,
      x: 0,
      scale: 1,
      transition: { duration: 0.6, ease: [0.23, 1, 0.32, 1] },
    },
    exit: {
      opacity: 0,
      x: -20,
      scale: 0.98,
      transition: { duration: 0.4, ease: [0.23, 1, 0.32, 1] },
    },
  };
  
  if (isLoading) {
    return (
      <div className="fixed inset-0 bg-white z-100 flex items-center justify-center">
        <motion.div
          className="flex items-center space-x-3"
          initial={{ scale: 0.8, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ duration: 0.6 }}
        >
          <div className="w-8 h-8 bg-primary rounded-lg flex items-center justify-center">
            <motion.div
              className="w-4 h-4 bg-white rounded"
              animate={{ rotate: 360 }}
              transition={{ duration: 1, repeat: Infinity, ease: 'linear' }}
            />
          </div>
          <div>
            <h1 className="text-xl font-bold heading-bold text-gray-900">VIPC Enroll</h1>
            <p className="text-sm text-gray-500">Loading...</p>
          </div>
        </motion.div>
      </div>
    );
  }

  // --- NEW: Function to render routes based on user role ---
  const renderRoutes = () => {
    const role = user?.role;

    const lmsRoutes = (
      <>
        <Route path="/lms" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><LmsDashboard /></motion.div>} />
        <Route path="/lms/subjects" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><LmsSubjects /></motion.div>} />
        <Route path="/lms/subjects/:id" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><LmsSubjectDetail /></motion.div>} />
        <Route path="/lms/submissions" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><LmsSubmissionsOverview /></motion.div>} />
        <Route path="/lms/gradebook" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><LmsGradebook /></motion.div>} />
        <Route path="/lms/calendar" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><LmsCalendar /></motion.div>} />
      </>
    );

    if (role === 'instructor') {
      return (
        <>
          <Route path="/class-roster" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><ClassRoster /></motion.div>} />
          <Route path="/student-grades" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><StudentGrades /></motion.div>} />
          <Route path="/inc-records" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><IncRecords /></motion.div>} />
          <Route path="/schedule" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><InstructorSchedule /></motion.div>} />
          <Route path="/settings" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Settings /></motion.div>} />
          <Route path="/class-record-builder" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><ClassRecord /></motion.div>} />
          {/* The instructor's own faculty clearance. The board itself is at
              /faculty-clearance and belongs to whoever signs its lines. */}
          <Route path="/my-faculty-clearance" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><InstructorClearance /></motion.div>} />
          <Route path="/faculty-clearance" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><FacultyClearance /></motion.div>} />
          {lmsRoutes}
          <Route path="*" element={<Navigate to="/class-roster" replace />} />
        </>
      );
    }

    if (role === 'Student') {
      return (
        <>
          <Route path="/subject-enrolled" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><SubjectEnrolled /></motion.div>} />
          <Route path="/my-schedule" element={<motion.div variants={pageTransitionVariants}><StudentSchedule /></motion.div>} />
          <Route path="/my-grades" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><StudentGrade /></motion.div>} />
          <Route path="/evaluation-records" element={<motion.div variants={pageTransitionVariants}><EvaluationRecords /></motion.div>} />
          <Route path="/my-payments" element={<motion.div variants={pageTransitionVariants}><StudentPayments /></motion.div>} />
          <Route path="/enrollment-eligibility" element={<motion.div variants={pageTransitionVariants}><StudentEnrollmentEligibility /></motion.div>} />
          <Route path="/my-clearance" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><StudentClearance /></motion.div>} />
          <Route path="/settings" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Settings /></motion.div>} />
          {lmsRoutes}
          <Route path="*" element={<Navigate to="/subject-enrolled" replace />} />
        </>
      );
    }
    
    // Hired to type up the old paper ledgers and the sign-up sheets a career
    // guidance visit brings back. The backend enforces the same limit
    // (ConfineLimitedRoles) — this only keeps the browser from offering them
    // pages their token would be refused for anyway.
    if (role === 'Student Assistant') {
      return (
        <>
          <Route path="/historical-payments" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><HistoricalPayments /></motion.div>} />
          <Route path="/career-guidance" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><CareerGuidance /></motion.div>} />
          <Route path="/settings" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Settings /></motion.div>} />
          <Route path="*" element={<Navigate to="/historical-payments" replace />} />
        </>
      );
    }

    // Runs the career guidance talks. The contact book is theirs to write;
    // the dashboard and student list are theirs to read, so they can see
    // whether the talks turn into enrolments. The server allows them nothing
    // but GET on those two (ConfineLimitedRoles).
    if (role === 'Marketing') {
      return (
        <>
          <Route path="/dashboard" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Dashboard user={user} /></motion.div>} />
          <Route path="/students" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Students /></motion.div>} />
          <Route path="/career-guidance" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><CareerGuidance /></motion.div>} />
          <Route path="/settings" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Settings /></motion.div>} />
          <Route path="*" element={<Navigate to="/dashboard" replace />} />
        </>
      );
    }

    // Clearance-only desks: the credential board is all they work on
    if (role === 'Librarian' || role === 'Laboratory') {
      return (
        <>
          <Route path="/credential-requests" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><CredentialRequests /></motion.div>} />
          <Route path="/settings" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Settings /></motion.div>} />
          <Route path="*" element={<Navigate to="/credential-requests" replace />} />
        </>
      );
    }

    // Default routes for Admin and other staff roles
    return (
      <>
        <Route path="/" element={<Navigate to="/dashboard" replace />} />
        <Route path="/dashboard" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Dashboard user={user} /></motion.div>} />
        <Route path="/students" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Students /></motion.div>} />
        <Route path="/courses" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Courses /></motion.div>} />
        <Route path="/enrollment" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Enrollment /></motion.div>} />
        <Route path="/term-payment" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><TermPayment /></motion.div>} />
        <Route path="/historical-payments" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><HistoricalPayments /></motion.div>} />
        <Route path="/other-collections" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><OtherCollections /></motion.div>} />
        <Route path="/activity-logs" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><ActivityLogs /></motion.div>} />
        <Route path="/career-guidance" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><CareerGuidance /></motion.div>} />
        <Route path="/addingdroppingsubjects" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><AddingDroppingSubjects /></motion.div>} />
        <Route path="/shiftee" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Shiftee /></motion.div>} />
        <Route path="/facultyadminstaff" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><FacultyAdminStaff /></motion.div>} />
        <Route path="/grades" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Grades /></motion.div>} />
        <Route path="/inc-records" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><IncRecords /></motion.div>} />
        <Route path="/credential-requests" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><CredentialRequests /></motion.div>} />
        <Route path="/uniform-fabric" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><UniformFabric /></motion.div>} />
        <Route path="/id-releasing" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><IDReleasing /></motion.div>} />
        {/* Open to anyone signed in; the page itself answers with "you sign
            nothing" when the server says they hold no line */}
        {/* /my-clearance is a student's own clearance and lives in the
            student block; staff have the board at /clearance instead */}
        <Route path="/clearance" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Clearance /></motion.div>} />
        <Route path="/faculty-clearance" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><FacultyClearance /></motion.div>} />
        <Route path="/settings" element={<motion.div variants={pageTransitionVariants} initial="initial" animate="animate" exit="exit"><Settings /></motion.div>} />
        {lmsRoutes}
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </>
    );
  };

  return (
    <Router>
      <SmoothScroll />
      <NumberInputGuard />
      <Toaster position="top-right" richColors closeButton />
      {currentView === 'vipc' && (
        <motion.div className="min-h-screen" variants={layoutVariants} initial="initial" animate="animate">
          <VipcWebsite onOnlineEnrollment={handleOnlineEnrollment} />
        </motion.div>
      )}

      {currentView === 'landing' && (
        <motion.div className="min-h-screen" variants={layoutVariants} initial="initial" animate="animate">
          <LandingPage onGetStarted={handleGetStarted} onEnrollNow={handleEnrollNow} onBackToWebsite={handleBackToWebsite} />
        </motion.div>
      )}

      {currentView === 'login' && (
        <motion.div className="min-h-screen" variants={layoutVariants} initial="initial" animate="animate">
          <LoginPage onLogin={handleLogin} onBack={handleBack} onLmsLogin={handleLmsLogin} />
        </motion.div>
      )}

      {currentView === 'enrollment' && (
        <motion.div className="min-h-screen" variants={layoutVariants} initial="initial" animate="animate">
          <FristProcessEnrollment 
            onBack={handleBack} 
            onCheckStatus={handleCheckStatus}
            onUploadReceipt={handleUploadReceipt}
          />
        </motion.div>
      )}

      {currentView === 'uploadreceipt' && (
        <motion.div className="min-h-screen" variants={layoutVariants} initial="initial" animate="animate">
          <UploadReceipt onBack={handleBackToEnrollment} /> 
        </motion.div>
      )}

      {currentView === 'checkstatus' && (
        <motion.div className="min-h-screen" variants={layoutVariants} initial="initial" animate="animate">
          <CheckStatus onBack={handleBackToEnrollment} />
        </motion.div>
      )}
        
        {currentView === 'dashboard' && (
            <motion.div
            className="min-h-screen bg-(--snowy-white) overflow-hidden"
            variants={layoutVariants}
            initial="initial"
            animate="animate"
            >
            <AnimatePresence>
                {isMobile && !isCollapsed && (
                <motion.div
                    className="fixed inset-0 bg-black/50 z-40 lg:hidden"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    onClick={() => setIsCollapsed(true)}
                />
                )}
            </AnimatePresence>

            <div
                className={`fixed top-0 left-0 z-50 ${
                isMobile ? (isCollapsed ? '-translate-x-full' : 'translate-x-0') : ''
                } transition-transform duration-300`}
            >
                <Sidebar
                isCollapsed={isCollapsed && !isMobile ? true : false}
                setIsCollapsed={setIsCollapsed}
                user={user}
                />
            </div>
            
            <motion.div
                className="flex flex-col min-h-screen"
                variants={mainContentVariants}
                animate={isCollapsed ? 'collapsed' : 'expanded'}
                initial={false}
            >
                <Header
                isCollapsed={isCollapsed}
                setIsCollapsed={setIsCollapsed}
                user={user}
                onLogout={handleLogout}
                />

                <motion.main
                className="flex-1 overflow-auto"
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0, transition: { duration: 0.8, delay: 0.2, ease: [0.23, 1, 0.32, 1] } }}
                >
                <AnimatePresence mode="wait">
                    <Routes>
                      {renderRoutes()}
                    </Routes>
                </AnimatePresence>
                </motion.main>
                 <motion.footer
                    className="bg-white border-t border-gray-200 px-6 py-4"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1, transition: { duration: 0.6, delay: 0.4 } }}
                    >
                    <div className="flex items-center justify-between text-sm text-gray-500">
                        <p>© 2025 VIPC Enroll Management System. All rights reserved.</p>
                        <div className="flex items-center space-x-4">
                        <button onClick={handleLogout} className="hover:text-primary liquid-morph cursor-pointer">
                            Logout
                        </button>
                        </div>
                    </div>
                </motion.footer>
            </motion.div>
            </motion.div>
        )}
    </Router>
  );
}

export default App;