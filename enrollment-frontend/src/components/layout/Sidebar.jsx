import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useNavigate, useLocation } from 'react-router-dom';
import {
  Home, Users, BookOpen, Calendar, Settings, ChevronLeft, ChevronRight,
  GraduationCap, FileText, BarChart3, User, CreditCard, BookUser,
  BookMarked, ClipboardList, CheckCircle, Receipt, Archive, Inbox, LogOut, FileWarning,
  FileSignature, Shirt, ShieldCheck, Coins, ScrollText, Compass,
} from 'lucide-react';
import { lmsNotificationsAPI } from '../LMS/api/lmsApi';
import { Button } from '@/components/ui/button';
import VipcLogo from '/circlelogo.png';
// Import the API
import { enrollmentAPI } from '../../services/api';

/**
 * Where the last clearance answer is kept between visits.
 *
 * The menu item used to wait on a round trip before it could appear, so it
 * popped in a beat after everything else. Remembering the previous answer
 * puts it in the first paint; the request still runs and corrects it.
 */
const CLEARANCE_ACCESS_KEY = 'clearance_access';

/** The cached answer for this account, or null for anyone else's. */
const cachedClearanceAccess = (userId) => {
  if (!userId) return null;

  try {
    const cached = JSON.parse(localStorage.getItem(CLEARANCE_ACCESS_KEY) || 'null');
    // Keyed by user: a second account on the same browser must never
    // inherit the first one's menu
    return cached?.user_id === userId ? { ...cached, checked: true } : null;
  } catch {
    // Private windows and cleared site data both land here
    return null;
  }
};

const rememberClearanceAccess = (userId, access) => {
  try {
    localStorage.setItem(CLEARANCE_ACCESS_KEY, JSON.stringify({ ...access, user_id: userId }));
  } catch {
    // Storage being unavailable only costs us the head start
  }
};

const Sidebar = ({ isCollapsed, setIsCollapsed, user }) => {
  const navigate = useNavigate();
  const location = useLocation();
  const [activeItem, setActiveItem] = useState('');
  
  // State for the dynamic badge
  const [enrollmentCount, setEnrollmentCount] = useState(0);

  // Fetch enrollment count on mount and interval
  useEffect(() => {
    const fetchCount = async () => {
      // Nothing to authorise the poll with — skip it rather than fire a 401
      // every 30 seconds.
      if (!localStorage.getItem('auth_token') && !localStorage.getItem('lms_auth_token')) return;

      // Only fetch if user has a role that manages enrollment
      if (['Admin', 'Program Head', 'Registrar', 'Cashier'].includes(user?.role)) {
        try {
          const data = await enrollmentAPI.getPendingCount();
          if (data && typeof data.count !== 'undefined') {
            setEnrollmentCount(data.count);
          }
        } catch (error) {
          console.error("Error fetching badge count:", error);
        }
      }
    };

    fetchCount();
    // Refresh count every 30 seconds
    const interval = setInterval(fetchCount, 30000);
    return () => clearInterval(interval);
  }, [user]);

  /**
   * Whether this account signs any clearance line.
   *
   * Asked of the server rather than inferred from `role`: a signatory may be
   * an instructor, admin staff or neither, so the sidebar cannot work it out
   * on its own.
   */
  // `checked` keeps the landing redirect from firing before the answer is
  // in — without it a clearance-only account would be sent to Settings in
  // the moment before its own page appears in the menu.
  const [clearanceAccess, setClearanceAccess] = useState(
    () => cachedClearanceAccess(user?.id) ?? { can_access: false, pending: 0, checked: false }
  );

  useEffect(() => {
    if (!localStorage.getItem('auth_token') && !localStorage.getItem('lms_auth_token')) return undefined;

    if (!user || user.role === 'Student') {
      setClearanceAccess({ can_access: false, pending: 0, checked: true });
      return undefined;
    }

    // Last visit's answer, for the case where `user` only arrived after the
    // first render. Shown at once, then corrected by the request below.
    const cached = cachedClearanceAccess(user.id);
    if (cached) setClearanceAccess(cached);

    let cancelled = false;

    const check = () => {
      enrollmentAPI.clearance
        .access()
        .then((data) => {
          rememberClearanceAccess(user.id, data);
          if (!cancelled) setClearanceAccess({ ...data, checked: true });
        })
        .catch(() => {
          // A failed poll must not tear the menu item out from under someone
          // mid-session; only say "no access" when we never had an answer.
          if (!cancelled && !cached) {
            setClearanceAccess({ can_access: false, pending: 0, checked: true });
          }
        });
    };

    check();
    const timer = setInterval(check, 60000);

    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [user]);

  // Admin and Staff Menu - REMOVED STATIC BADGES HERE
  const adminMenuItems = [
    { id: 'dashboard', icon: Home, label: 'Dashboard', badge: null, path: '/dashboard' },
    { id: 'students', icon: Users, label: 'Students', badge: null, path: '/students' }, 
    { id: 'courses', icon: BookOpen, label: 'Courses', badge: null, path: '/courses' },
    { id: 'enrollment', icon: GraduationCap, label: 'Enrollment', badge: null, path: '/enrollment' }, // Dynamic badge
    { id: 'termpayment', icon: Receipt, label: 'Term Payment', badge: null, path: '/term-payment' },
    { id: 'historical-payments', icon: Archive, label: 'Historical Payments', badge: null, path: '/historical-payments' },
    { id: 'other-collections', icon: Coins, label: 'Other Collections', badge: null, path: '/other-collections' },
    { id: 'schedule', icon: Calendar, label: 'Add/Drop Subjects', badge: null, path: '/addingdroppingsubjects' },
    { id: 'shiftee', icon: FileText, label: 'Shiftee', badge: null, path: '/shiftee' },
    { id: 'facultyadminstaff', icon: User, label: 'Faculty & Admin Staff', badge: null, path: '/facultyadminstaff' },
    { id: 'grades', icon: BarChart3, label: 'Grades', badge: null, path: '/grades' },
    { id: 'inc', icon: FileWarning, label: 'INC Records', badge: null, path: '/inc-records' },
    { id: 'credentials', icon: FileSignature, label: 'Credential Requests', badge: null, path: '/credential-requests' },
    { id: 'uniform-fabric', icon: Shirt, label: 'Uniform Fabric', badge: null, path: '/uniform-fabric' },
    { id: 'id-releasing', icon: CreditCard, label: 'ID Releasing', badge: null, path: '/id-releasing' },
    { id: 'career-guidance', icon: Compass, label: 'Career Guidance', badge: null, path: '/career-guidance' },
    { id: 'activity-logs', icon: ScrollText, label: 'Activity Log', badge: null, path: '/activity-logs' },
    { id: 'settings', icon: Settings, label: 'Settings', badge: null, path: '/settings' },
  ];

  const instructorMenuItems = [
    { id: 'class-roster', icon: BookUser, label: 'Class Roster', badge: null, path: '/class-roster' },
    { id: 'schedule', icon: Calendar, label: 'Schedule', badge: null, path: '/schedule' },
    { id: 'student-grades', icon: BarChart3, label: 'Student Grades', badge: null, path: '/student-grades' },
    { id: 'inc', icon: FileWarning, label: 'INC Records', badge: null, path: '/inc-records' },
    { id: 'class-record-builder', icon: ClipboardList, label: 'Class Record', badge: null, path: '/class-record-builder' },
    // Their own faculty clearance, read-only — not the board, which is
    // appended separately for whoever signs a line on it
    { id: 'my-faculty-clearance', icon: ShieldCheck, label: 'My Clearance', badge: null, path: '/my-faculty-clearance' },
    { id: 'settings', icon: Settings, label: 'Settings', badge: null, path: '/settings' },
  ];

  const studentMenuItems = [
    { id: 'subject-enrolled', icon: BookMarked, label: 'Subject Enrolled', badge: null, path: '/subject-enrolled' },
    { id: 'my-schedule', icon: Calendar, label: 'My Schedule', path: '/my-schedule' },
    { id: 'my-grades', icon: BarChart3, label: 'My Grades', badge: null, path: '/my-grades' },
    { id: 'my-payments', icon: Receipt, label: 'My Payments', path: '/my-payments' },
    { id: 'evaluation-records', icon: ClipboardList, label: 'Evaluation Records', path: '/evaluation-records' },
    // Enrollment Eligibility is hidden: students are enrolled at the desk
    // rather than enrolling themselves, so a page telling them they are
    // "ineligible" only worries them about something they do not do.
    // { id: 'enrollment-eligibility', icon: CheckCircle, label: 'Enrollment Eligibility', path: '/enrollment-eligibility' },
    { id: 'my-clearance', icon: ShieldCheck, label: 'My Clearance', path: '/my-clearance' },
    { id: 'settings', icon: Settings, label: 'Settings', badge: null, path: '/settings' },
  ];

  const lmsMenuItemsBase = [
    { id: 'lms-home', icon: Home, label: 'LMS Home', badge: null, path: '/lms' },
    { id: 'lms-subjects', icon: BookOpen, label: 'Subjects', badge: null, path: '/lms/subjects' },
    { id: 'lms-calendar', icon: Calendar, label: 'Calendar', badge: null, path: '/lms/calendar' },
    { id: 'lms-gradebook', icon: BarChart3, label: 'Gradebook', badge: null, path: '/lms/gradebook' },
    { id: 'lms-submissions', icon: Inbox, label: 'Submissions', badge: null, path: '/lms/submissions' },
    { id: 'exit-lms', icon: LogOut, label: 'Exit LMS', badge: null, path: '/dashboard' },
  ];

  const isLmsRoute = location.pathname.startsWith('/lms');

  // LMS unread notification badge (shown on LMS Home item)
  const [lmsUnread, setLmsUnread] = useState(0);
  useEffect(() => {
    if (!isLmsRoute) return;
    let cancelled = false;
    const tick = () => {
      lmsNotificationsAPI.unreadCount()
        .then((res) => { if (!cancelled) setLmsUnread(res?.data?.unread_count ?? 0); })
        .catch(() => {});
    };
    tick();
    const t = setInterval(tick, 60000);
    return () => { cancelled = true; clearInterval(t); };
  }, [isLmsRoute, location.pathname]);

  const getMenuItems = () => {
    if (isLmsRoute) {
      const lmsRole = (user?.lms_role || user?.role || '').toLowerCase();
      let items = [...lmsMenuItemsBase];

      if (lmsRole === 'student') {
        // Students don't grade submissions, but they DO have a gradebook.
        items = items.filter((i) => i.id !== 'lms-submissions');
      } else {
        // Instructors/admins don't need the student gradebook view.
        items = items.filter((i) => i.id !== 'lms-gradebook');
      }
      // Show unread notification count on LMS Home
      if (lmsUnread > 0) {
        items = items.map((i) =>
          i.id === 'lms-home' ? { ...i, badge: String(lmsUnread > 99 ? '99+' : lmsUnread) } : i
        );
      }
      return items;
    }

    const role = user?.role;
    let items = [];

    switch (role) {
      case 'instructor':
        items = instructorMenuItems;
        break;
      case 'Student':
        items = studentMenuItems;
        break;
      case 'Admin':
        items = adminMenuItems;
        break;
      case 'Program Head':
      case 'Registrar': {
        // Fabric stock is the cashier's counter, not the academic desks'
        // Fabric stock and the counter till are the cashier's, not the
        // academic desks' — the backend refuses them either way.
        // The audit trail is Admin's alone — it spans every desk, so there is
        // no slice of it that is only this role's business. Listed here as
        // well as gated on the server, so the menu does not offer a page that
        // would answer 403.
        // Career guidance is marketing's contact book of prospects, not an
        // enrolment record — an academic desk reading it as applicants would
        // be reading it wrong. Refused on the server either way.
        const hiddenItems = ['grades', 'id-releasing', 'facultyadminstaff', 'courses', 'termpayment', 'uniform-fabric', 'other-collections', 'activity-logs', 'career-guidance'];
        items = adminMenuItems.filter(item => !hiddenItems.includes(item.id));
        break;
      }
      case 'Cashier': {
        const allowedItems = ['dashboard', 'enrollment', 'termpayment', 'historical-payments', 'other-collections', 'schedule', 'shiftee', 'id-releasing', 'inc', 'credentials', 'uniform-fabric', 'settings'];
        items = adminMenuItems.filter(item => allowedItems.includes(item.id));
        break;
      }
      // Hired to type up the old paper ledgers, and the sign-up sheets a
      // guidance visit brings back. Two pages, and the backend refuses their
      // token everywhere else regardless of this menu.
      case 'Student Assistant': {
        const allowedItems = ['historical-payments', 'career-guidance', 'settings'];
        items = adminMenuItems.filter(item => allowedItems.includes(item.id));
        break;
      }
      // Runs the career guidance talks. The contact book is theirs to write;
      // the dashboard and the student list are theirs to read, so they can
      // see whether the talks turn into enrolments. The server allows them
      // nothing but GET on those two (ConfineLimitedRoles).
      case 'Marketing': {
        const allowedItems = ['dashboard', 'students', 'career-guidance', 'settings'];
        items = adminMenuItems.filter(item => allowedItems.includes(item.id));
        break;
      }
      // Clearance-only desks: they sign credential requests and nothing else
      case 'Librarian':
      case 'Laboratory': {
        const allowedItems = ['credentials', 'settings'];
        items = adminMenuItems.filter(item => allowedItems.includes(item.id));
        break;
      }
      // An account with no desk of its own — the nurse, security, council
      // officers. Everything they can reach comes from the clearance lines
      // they hold, which are appended below.
      case 'Staff': {
        items = adminMenuItems.filter(item => item.id === 'settings');
        break;
      }
      default:
        // A role nobody taught this menu about gets the least, not the most.
        // Falling through to the full admin menu would hand every new role
        // the run of the system.
        items = adminMenuItems.filter(item => item.id === 'settings');
    }

    // The clearance boards are not a role's menu but an assignment, so they
    // are appended to whichever menu the role produced rather than listed in
    // it. The two are separate assignments: signing faculty lines does not
    // put the student board in front of you, or the other way round.
    //
    // Capped at 99+: past a hundred the exact figure tells nobody anything,
    // and a five-digit badge breaks the row.
    const badgeFor = (count) => (count > 0 ? (count > 99 ? '99+' : String(count)) : null);

    const boards = [
      clearanceAccess.can_access && {
        id: 'clearance',
        icon: ShieldCheck,
        label: 'Clearance',
        badge: badgeFor(clearanceAccess.pending),
        path: '/clearance',
      },
      clearanceAccess.faculty_can_access && {
        id: 'faculty-clearance',
        icon: GraduationCap,
        label: 'Faculty Clearance',
        badge: badgeFor(clearanceAccess.faculty_pending),
        path: '/faculty-clearance',
      },
    ].filter(Boolean).filter(board => !items.some(item => item.id === board.id));

    for (const clearanceItem of boards) {
      // Sits above Settings where there is one, otherwise at the end
      const settingsAt = items.findIndex(item => item.id === 'settings');
      items = settingsAt === -1
        ? [...items, clearanceItem]
        : [...items.slice(0, settingsAt), clearanceItem, ...items.slice(settingsAt)];
    }

    // Inject dynamic badge for enrollment
    return items.map(item => {
      if (item.id === 'enrollment' && enrollmentCount > 0) {
        return { ...item, badge: enrollmentCount.toString() };
      }
      return item;
    });
  };

  const menuItems = getMenuItems();

  useEffect(() => {
    const currentPath = location.pathname;

    if (!currentPath.startsWith('/lms')) {
      const atLanding = currentPath === '/' || currentPath === '/dashboard';

      if (user?.role === 'instructor' && atLanding) {
          navigate('/class-roster', { replace: true });
      } else if (user?.role === 'Student' && atLanding) {
          navigate('/subject-enrolled', { replace: true });
      } else if (atLanding && clearanceAccess.checked && menuItems.length
                 && !menuItems.some(item => item.id === 'dashboard')) {
          // Someone whose menu has no dashboard — a clearance-only account —
          // would otherwise land on a page they cannot open and have to type
          // the address themselves. Send them to the first thing they can use.
          navigate(menuItems[0].path, { replace: true });
      }
    }

    const currentItem = menuItems.find(item => item.path === currentPath);
    if (currentItem) {
      setActiveItem(currentItem.id);
    }
  }, [location.pathname, user, navigate]);

  const handleNavigation = (item) => {
    setActiveItem(item.id);
    navigate(item.path);
    
    if (window.innerWidth < 1024) {
      setIsCollapsed(true);
    }
  };

  const sidebarVariants = {
    expanded: { width: '16rem', transition: { duration: 0.6, ease: [0.23, 1, 0.32, 1] } },
    collapsed: { width: '4rem', transition: { duration: 0.6, ease: [0.23, 1, 0.32, 1] } }
  };

  const itemVariants = {
    expanded: { opacity: 1, x: 0, transition: { duration: 0.4, delay: 0.1 } },
    collapsed: { opacity: 0, x: -20, transition: { duration: 0.2 } }
  };

  const navigationVariants = {
    hover: { scale: 1.02, transition: { duration: 0.2, ease: [0.23, 1, 0.32, 1] } },
    tap: { scale: 0.98, transition: { duration: 0.1, ease: [0.23, 1, 0.32, 1] } }
  };

  const getPortalName = () => {
      if (isLmsRoute) return 'LMS Portal';
      switch (user?.role) {
          case 'instructor': return 'Instructor Portal';
          case 'Student': return 'Student Portal';
          case 'Admin': return 'Admin Portal';
          case 'Program Head': return 'Program Head Portal';
          case 'Registrar': return 'Registrar Portal';
          case 'Cashier': return 'Cashier Portal';
          default: return 'Enrollment System';
      }
  };

  return (
    <motion.div
      className="h-screen bg-(--dominant-red) text-white flex flex-col relative z-50"
      variants={sidebarVariants}
      animate={isCollapsed ? 'collapsed' : 'expanded'}
      initial={false}
    >
      {/* Header */}
      <div className="p-4 border-b border-white/10">
        <div className="flex items-center justify-between">
            <AnimatePresence mode="wait">
                {!isCollapsed && (
                    <motion.div
                        variants={itemVariants}
                        initial="collapsed"
                        animate="expanded"
                        exit="collapsed"
                        className="flex items-center space-x-3"
                    >
                        <motion.div 
                            className="w-10 h-10 bg-white rounded-full flex items-center justify-center p-0.5 overflow-hidden" 
                            whileHover={{ rotate: 5, scale: 1.05 }}
                            transition={{ duration: 0.3 }}
                        >
                            <img 
                                src={VipcLogo} 
                                alt="VIPC Logo" 
                                className="w-full h-full object-contain"
                            />
                        </motion.div>
                        <div>
                            <h1 className="text-lg font-bold text-white">VIPC Enroll</h1>
                            <p className="text-xs text-white/70">
                                {getPortalName()}
                            </p>
                        </div>
                    </motion.div>
                )}
            </AnimatePresence>
            
            <Button
                variant="ghost"
                size="sm"
                onClick={() => setIsCollapsed(!isCollapsed)}
                className="text-white hover:bg-white/10 liquid-button p-2"
            >
                <motion.div
                    animate={{ rotate: isCollapsed ? 0 : 180 }}
                    transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
                >
                    {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
                </motion.div>
            </Button>
        </div>
      </div>

      {/* Navigation Menu */}
      <nav className="flex-1 p-2 space-y-1 overflow-y-auto">
        {menuItems.map((item, index) => {
          const Icon = item.icon;
          const isActive = activeItem === item.id;
          
          return (
            <motion.button
              key={item.id}
              onClick={() => handleNavigation(item)}
              className={`w-full flex items-center cursor-pointer space-x-3 px-3 py-3 rounded-xl transition-all duration-300 liquid-morph group relative ${
                isActive 
                  ? 'bg-white text-(--dominant-red) shadow-lg' 
                  : 'text-white hover:bg-white/10'
              }`}
              variants={navigationVariants}
              whileHover="hover"
              whileTap="tap"
              initial={{ opacity: 0, x: -20 }}
              animate={{ 
                opacity: 1, 
                x: 0,
                transition: { duration: 0.4, delay: index * 0.1, ease: [0.23, 1, 0.32, 1] }
              }}
            >
              {isActive && (
                <motion.div
                  className="absolute left-0 top-0 bottom-0 w-1 bg-(--dominant-red) rounded-r-full"
                  layoutId="activeIndicator"
                  transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
                />
              )}
              
              <motion.div
                animate={{ scale: isActive ? 1.1 : 1, rotate: isActive ? 5 : 0 }}
                transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
              >
                <Icon className={`w-5 h-5 shrink-0 ${isActive ? 'text-(--dominant-red)' : 'text-white'}`} />
              </motion.div>
              
              <AnimatePresence mode="wait">
                {!isCollapsed && (
                  <motion.div
                    variants={itemVariants}
                    initial="collapsed"
                    animate="expanded"
                    exit="collapsed"
                    className="flex items-center justify-between flex-1"
                  >
                    <span className={`text-sm font-medium ${isActive ? 'text-(--dominant-red)' : 'text-white'}`}>
                      {item.label}
                    </span>
                    {item.badge && (
                      <motion.span 
                        className={`px-2 py-1 text-xs font-bold rounded-full ${
                          isActive 
                            ? 'bg-(--dominant-red) text-white' 
                            : 'bg-white text-(--dominant-red)'
                        }`}
                        // Initial Scale
                        initial={{ scale: 0 }}
                        // Heartbeat Animation Loop
                        animate={{ 
                          scale: [1, 1.25, 1], // Scales up and back down
                        }}
                        transition={{ 
                          duration: 1.2, 
                          repeat: Infinity,
                          ease: "easeInOut"
                        }}
                      >
                        {item.badge}
                      </motion.span>
                    )}
                  </motion.div>
                )}
              </AnimatePresence>

              {isCollapsed && (
                <motion.div
                  className="absolute left-full ml-2 px-2 py-1 bg-gray-900 text-white text-xs rounded opacity-0 pointer-events-none group-hover:opacity-100 transition-opacity duration-200 whitespace-nowDrap z-50"
                  initial={{ opacity: 0, x: -10 }}
                  whileHover={{ opacity: 1, x: 0 }}
                >
                  {item.label}
                  {item.badge && (<span className="ml-2 px-1.5 py-0.5 bg-(--dominant-red) rounded text-xs">{item.badge}</span>)}
                </motion.div>
              )}
            </motion.button>
          );
        })}
      </nav>

      {/* Footer */}
      <div className="p-4 border-t border-white/10">
        <AnimatePresence mode="wait">
          {!isCollapsed && (
            <motion.div
              variants={itemVariants}
              initial="collapsed"
              animate="expanded"
              exit="collapsed"
              className="text-center"
            >
              <p className="text-xs text-white/70">Version 1.0</p>
              <p className="text-xs text-white/50">© 2025 VIPC Enroll</p>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
};

export default Sidebar;