import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { useSchoolYears } from '@/lib/schoolYears';
import { 
  ChevronDown, 
  ArrowLeft, 
  GraduationCap, 
  Calendar, 
  Users, 
  BookOpen,
  CheckCircle,
  Download,
  Search,
  ArrowRight,
  Clock,
  MapPin,
  AlertTriangle,
  Upload,
  X,
  FileSignature,
  AlertCircle,
  FileText
} from 'lucide-react';
import CustomCalendar from '../layout/CustomCalendar';
import CourseChoicesModal from '../modals/CourseChoicesModal';
import EnrollmentConfirmationModal from '../modals/EnrollmentConfirmationModal';
import ValidationErrorModal from '../modals/ValidationErrorModal';
import AcknowledgementModal from '../modals/AcknowledgementModal';
import { subjectAPI, enrollmentAPI, sectionAPI } from '@/services/api';
import { getProvinces, getCities, getBarangays } from '@/data/phLocations';
import VipcLogo from '/circlelogo.png';

/**
 * The Facebook link: repaired rather than refused.
 *
 * This is a way to reach a student, not an identity document, and the people
 * filling it in are seventeen and on a phone. What actually arrives is
 * "facebook.com/izmeyuna", "profile?php=601772663126" (a fumbled
 * profile.php?id=), a hyphenated /people/ slug, or the same link with half of
 * Facebook's tracking parameters hanging off it. The previous rules refused
 * most of that — "profile" was even on a placeholder blacklist, which rejected
 * every mangled profile.php link outright — and a blocked enrolment is a far
 * worse outcome than an imperfect contact detail.
 *
 * So: work out what they meant, write it back in canonical form, and only
 * complain when there is genuinely nothing pointing at a Facebook profile.
 */

const FB_HOSTS = ['facebook.com', 'fb.com', 'fb.me', 'm.me', 'fb.watch'];

/** Facebook's own destinations — real, but not a person. */
const FB_RESERVED = new Set([
  'home', 'login', 'signup', 'recover', 'help', 'settings', 'pages', 'page',
  'groups', 'group', 'events', 'event', 'watch', 'marketplace', 'gaming', 'games',
  'messages', 'notifications', 'friends', 'bookmarks', 'find-friends', 'reel', 'reels',
  'stories', 'story.php', 'sharer', 'sharer.php', 'dialog', 'photo.php', 'photo',
  'media', 'hashtag', 'search', 'public', 'biz', 'business', 'ads', 'adsmanager',
  'about', 'privacy', 'terms', 'policies',
]);

/** Parameters Facebook bolts on when a link is shared. None identify anybody. */
const FB_JUNK_PARAMS = ['mibextid', 'fbclid', 'rdid', 'sfnsn', 'extid', 'ref', 'refid', '_rdr', 'comment_id'];

/**
 * Canonical form of whatever was pasted, or null when it points nowhere.
 *
 * Returns `{ url, id, username }` — `url` is what gets stored.
 */
const normalizeFacebookLink = (raw) => {
  let value = (raw || '').trim().replace(/\s+/g, '');
  if (value === '') return null;

  // A bare numeric id, which is what a student reads off their own profile.
  if (/^\d{5,}$/.test(value)) {
    return { url: `https://www.facebook.com/profile.php?id=${value}`, id: value, username: null };
  }

  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;

  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }

  const host = url.hostname.toLowerCase().replace(/^(www|m|web|mobile|l|free|touch)\./, '');
  if (!FB_HOSTS.includes(host)) return null;

  // Any numeric id anywhere in the link wins — it identifies the profile even
  // when the path around it is mangled ("profile?php=", "profile/?id=").
  const digitsIn = (text) => (String(text || '').match(/\d{5,}/) || [])[0];
  const idFromQuery = digitsIn(url.searchParams.get('id'))
    || digitsIn([...url.searchParams.entries()].map(([k, v]) => `${k}=${v}`).join('&'));

  const segments = url.pathname.split('/').filter(Boolean);
  const first = (segments[0] || '').toLowerCase();

  if (first.startsWith('profile') || idFromQuery) {
    const id = idFromQuery || digitsIn(segments.join('/'));
    if (id) return { url: `https://www.facebook.com/profile.php?id=${id}`, id, username: null };
    // "facebook.com/profile" with no id anywhere is a dead link, not a handle
    // called "profile" — don't let it fall through to the username branch.
    if (first.startsWith('profile')) return null;
  }

  // facebook.com/people/<Name-With-Hyphens>/<id or pfbid>
  if (first === 'people' && segments.length >= 3) {
    const tail = segments[segments.length - 1];
    return { url: `https://www.facebook.com/people/${segments[1]}/${tail}`, id: tail, username: null };
  }

  if (segments.length === 0) return null;
  if (FB_RESERVED.has(first)) return null;

  // Everything else is treated as the username they chose. Hyphens, numbers
  // and short handles all occur in real profile URLs, so the only thing worth
  // checking is that there is something there at all.
  const username = segments[0];
  if (!/^[A-Za-z0-9._-]+$/.test(username)) return null;

  FB_JUNK_PARAMS.forEach((p) => url.searchParams.delete(p));
  const query = url.searchParams.toString();

  return {
    url: `https://www.facebook.com/${username}${query ? `?${query}` : ''}`,
    id: null,
    username,
  };
};

const validateFacebookProfileLink = (raw) => {
  const value = (raw || '').trim();
  if (value === '') return null; // emptiness is handled by the required-field check

  if (normalizeFacebookLink(value)) return null;

  // Only three things can still be wrong, so say which one.
  if (!/facebook\.com|fb\.com|fb\.me|m\.me|^\d{5,}$/i.test(value)) {
    return 'Paste the link to your Facebook profile — open your profile and copy it from the address bar.';
  }

  return 'That link does not include your profile. Open YOUR profile and copy the whole link from the address bar.';
};

// Capitalize the first letter of each word (non-destructive to existing caps),
// so "juan dela cruz" -> "Juan Dela Cruz". Used for the name fields. Same length
// in/out, so the input cursor position is preserved while typing.
const capitalizeWords = (str) => (str || '').replace(/\b[a-z]/g, (c) => c.toUpperCase());

/**
 * A type-to-filter dropdown that still scrolls — used for the long Philippine
 * location lists (provinces/cities/barangays) so users can search instead of
 * scrolling through hundreds of options.
 */
const SearchableDropdown = ({ field, label, value, placeholder, options, onSelect, isOpen, setOpen, disabled = false, isLoading = false, error }) => {
  const [query, setQuery] = useState('');

  // Clear the search box whenever the dropdown closes.
  useEffect(() => { if (!isOpen) setQuery(''); }, [isOpen]);

  const q = query.trim().toLowerCase();
  const filtered = q ? options.filter((o) => o.name.toLowerCase().includes(q)) : options;

  return (
    <div>
      <span className="block text-gray-500 text-xs mb-1 ml-1">{label}</span>
      <div className="relative">
        <button
          type="button"
          disabled={disabled}
          onClick={() => !disabled && setOpen(!isOpen)}
          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${error ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-left flex justify-between items-center focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 hover:shadow-lg text-sm disabled:opacity-50 disabled:cursor-not-allowed`}
          name={field}
          data-field={field}
        >
          <span className={`font-semibold truncate ${value ? 'text-gray-800' : 'text-gray-400'}`}>{value || placeholder}</span>
          <ChevronDown className={`w-4 h-4 text-[var(--dominant-red)] shrink-0 transition-transform duration-300 ${isOpen ? 'rotate-180' : 'rotate-0'}`} />
        </button>
        <AnimatePresence>
          {isOpen && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18 }}
              className="absolute z-30 w-full bg-white border-2 border-gray-200 rounded-2xl shadow-2xl mt-2 overflow-hidden"
            >
              <div className="p-2 border-b border-gray-100">
                <input
                  autoFocus
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Type to search..."
                  className="w-full border border-gray-200 rounded-lg py-2 px-3 text-sm focus:outline-none focus:border-[var(--dominant-red)]"
                />
              </div>
              <div className="max-h-60 overflow-auto">
                {isLoading ? (
                  <div className="px-4 py-3 text-sm text-gray-400">Loading…</div>
                ) : filtered.length > 0 ? (
                  filtered.map((option, idx) => (
                    <div
                      key={option.code || `${option.name}-${idx}`}
                      className="px-4 py-2.5 hover:bg-gradient-to-r hover:from-[var(--whitish-pink)] hover:to-white cursor-pointer text-gray-800 border-b border-gray-100 last:border-b-0 font-medium text-sm"
                      onClick={() => { onSelect(option); setQuery(''); }}
                    >
                      {option.name}
                    </div>
                  ))
                ) : (
                  <div className="px-4 py-3 text-sm text-gray-400">No results found</div>
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
      {error && <p className="text-red-500 text-xs mt-1 ml-1">{error}</p>}
    </div>
  );
};

const EnrollmentPage = ({ onBack, onCheckStatus, onUploadReceipt }) => {
  const [department, setDepartment] = useState('');
  const [enrollmentType, setEnrollmentType] = useState('');
  const [isCourseChoicesModalOpen, setIsCourseChoicesModalOpen] = useState(false);
  const [isEnrollmentTypeOpen, setIsEnrollmentTypeOpen] = useState(false);
  const [currentStep, setCurrentStep] = useState(1);

  // Step 2 dropdown states
  const [isSchoolYearOpen, setIsSchoolYearOpen] = useState(false);
  const [isSemesterOpen, setIsSemesterOpen] = useState(false);
  const [isCourseOpen, setIsCourseOpen] = useState(false);
  const [isGenderOpen, setIsGenderOpen] = useState(false);
  const [isHearAboutUsOpen, setIsHearAboutUsOpen] = useState(false);
  const [isCivilStatusOpen, setIsCivilStatusOpen] = useState(false);
  const [isProvinceOpen, setIsProvinceOpen] = useState(false);
  const [isCityMunOpen, setIsCityMunOpen] = useState(false);
  const [isBarangayOpen, setIsBarangayOpen] = useState(false);
  const [provinceOptions] = useState(() => getProvinces());
  const [cityOptions, setCityOptions] = useState([]);
  const [barangayOptions, setBarangayOptions] = useState([]);
  const [isLoadingBarangays, setIsLoadingBarangays] = useState(false);
  const [isYearOpen, setIsYearOpen] = useState(false);
  const [sections, setSections] = useState([]);
  const [isSectionOpen, setIsSectionOpen] = useState(false);

  // Step 3 subject selection states
  const [selectedSubjects, setSelectedSubjects] = useState([]);
  const [currentSemesterFilter, setCurrentSemesterFilter] = useState('1st Semester');
  const [availableSubjects, setAvailableSubjects] = useState({});
  const [isLoadingSubjects, setIsLoadingSubjects] = useState(false);
  const [subjectError, setSubjectError] = useState(null);

  // Step 4 confirmation state
  const [isDataConfirmed, setIsDataConfirmed] = useState(false);
  // The Student Enrollment Acknowledgment and Undertaking. Ticked only by
  // reaching the end of the modal, never by clicking the box straight off.
  const [isAcknowledged, setIsAcknowledged] = useState(false);
  const [isAcknowledgementOpen, setIsAcknowledgementOpen] = useState(false);
  
  // Enrollment submission states
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submissionError, setSubmissionError] = useState(null);
  const [enrollmentCode, setEnrollmentCode] = useState(null);
  const [isConfirmationModalOpen, setIsConfirmationModalOpen] = useState(false);
  
  // Validation error modal states
  const [showValidationErrorModal, setShowValidationErrorModal] = useState(false);
  const [validationErrorMessage, setValidationErrorMessage] = useState('');

  // Second step form data
  const [formData, setFormData] = useState({
    // Basic Information
    course: '',
    courseProgram: '',
    scholarship: '',
    year: '',
    semester: '',
    schoolYear: '',
    lastName: '',
    firstName: '',
    middleName: '',
    gender: '',
    birthDate: '',
    birthPlace: '',
    nationality: '',
    civilStatus: '',
    religion: '',
    address: '',
    province: '',
    cityMunicipality: '',
    barangay: '',
    street: '',
    contactNumber: '',
    emailAddress: '',
    fbAcc: '',
    fbDescription: '',
    hearAboutUs: '',
    hearAboutUsOther: '',

    // Parent Information
    fatherName: '',
    fatherOccupation: '',
    fatherContactNumber: '',
    motherName: '',
    motherOccupation: '',
    motherContactNumber: '',
    parentsAddress: '',
    
    // Emergency Contact
    emergencyContactName: '',
    emergencyContactNumber: '',
    emergencyContactAddress: '',
    
    // Educational Background
    elementary: '',
    elementaryDateCompleted: '',
    juniorHighSchool: '',
    juniorHighDateCompleted: '',
    seniorHighSchool: '',
    seniorHighDateCompleted: '',
    highSchoolNonK12: '',
    highSchoolNonK12DateCompleted: '',
    college: '',
    collegeDateCompleted: '',
    
    // Identification Documents
    idPhoto: null,
    signature: null
  });

  const departments = [
    'College',
    'Senior High School',
  ];

  const enrollmentTypes = [
    'New',
    'Transferee',
  ];

  // Step 2 dropdown options. The years come from the registrar's list, which
  // falls back to the built-in ones if it cannot be read.
  const { schoolYears } = useSchoolYears();
  const semesters = ['1st Semester', '2nd Semester', 'Summer'];
  const genders = ['Male', 'Female'];

  const hearAboutUsOptions = ['TikTok', 'Facebook', 'Instagram', 'Referral', 'Others'];

  const civilStatusOptions = ['Single', 'Married', 'Widowed', 'Separated', 'Divorced', 'Annulled'];
  const [formErrors, setFormErrors] = useState({});
  
  // Get year options based on program type
  const getYearOptions = () => {
    // Extract program type from the course selection
    const programType = formData.courseProgram || '';
    
    switch (programType) {
      case 'SHS':
        return ['Grade 11', 'Grade 12'];
      case 'Bachelor':
        return ['1st Year', '2nd Year', '3rd Year', '4th Year'];
      case 'Diploma':
      default:
        return ['1st Year', '2nd Year', '3rd Year', '1st Year Summer', '2nd Year Summer'];
    }
  };

  // Fetch subjects when course is selected and user reaches step 3
  useEffect(() => {
    if (currentStep === 3 && formData.courseId && formData.year && formData.semester) {
      fetchSubjectsByCourse(formData.courseId, formData.year, formData.semester);
    }
  }, [currentStep, formData.courseId, formData.year, formData.semester]);

  useEffect(() => {
    const fetchSections = async () => {
        if (formData.courseId) {
            try {
              const response = await sectionAPI.getAll();
                // Filter sections that belong to the selected course
                const filtered = response.data.filter(
                    sec => sec.course_id === parseInt(formData.courseId)
                );
                setSections(filtered);
            } catch (error) {
                console.error("Error fetching sections:", error);
            }
        }
    };
    fetchSections();
}, [formData.courseId]);

  
  const fetchSubjectsByCourse = async (courseId, year, semester) => { 
    setIsLoadingSubjects(true);
    setSubjectError(null);
    
    try {
      // Pass all three parameters to the API call
      const response = await subjectAPI.getByCourse(courseId, year, semester);
      
      if (response.success) {
        // Organize subjects by semester (this logic remains the same)
        const subjectsBySemester = {};
        
        response.data.forEach(subject => {
          const sem = subject.semester;
          
          if (!subjectsBySemester[sem]) {
            subjectsBySemester[sem] = [];
          }
          
          subjectsBySemester[sem].push({
            id: subject.id,
            code: subject.subject_code,
            name: subject.descriptive_title,
            units: subject.total_units,
            prerequisite: subject.pre_req || 'None'
          });
        });
        
        setAvailableSubjects(subjectsBySemester);
        
        if (subjectsBySemester && Object.keys(subjectsBySemester).length > 0) {
          if (!subjectsBySemester[currentSemesterFilter]) {
            setCurrentSemesterFilter(Object.keys(subjectsBySemester)[0]);
          }
        }
      } else {
        setSubjectError('Failed to fetch subjects for the selected criteria.');
      }
    } catch (error) {
      console.error('Error fetching subjects:', error);
      setSubjectError('Error loading subjects. Please try again.');
    } finally {
      setIsLoadingSubjects(false);
    }
  };
  
  const handleCheckStatusClick = () => {
    if (onCheckStatus) {
      onCheckStatus();
    }
  };

  const handleUploadReceiptClick = () => {
    if (onUploadReceipt) {
      onUploadReceipt();
    }
  };

  const handleDepartmentSelect = (course) => {
    setDepartment(course.course_name);
    // Store the complete course object with ID for fetching subjects later
    setFormData(prev => ({
      ...prev,
      courseId: course.id,
      course: course.course_name,
      courseProgram: course.program ? course.program.program_code : ''
    }));
    setIsCourseChoicesModalOpen(false);
  };
  
  // Handle enrollment submission
  const handleSubmitEnrollment = async () => {
    if (!isDataConfirmed || !isAcknowledged || isSubmitting) return;
    
    setIsSubmitting(true);
    setSubmissionError(null);
    
    try {
      // Create a FormData object for file uploads
      const formDataObj = new FormData();
      
      // Add all text fields to the FormData
      formDataObj.append('course_id', formData.courseId);
      formDataObj.append('last_name', formData.lastName);
      formDataObj.append('first_name', formData.firstName);
      formDataObj.append('middle_name', formData.middleName || '');
      formDataObj.append('gender', formData.gender);
      formDataObj.append('birth_date', formData.birthDate);
      formDataObj.append('birth_place', formData.birthPlace);
      formDataObj.append('nationality', formData.nationality);
      formDataObj.append('civil_status', formData.civilStatus);
      formDataObj.append('religion', formData.religion || '');
      // Compose the structured location into the single `address` column,
      // ordered specific -> broad so the analytics can parse it from the end.
      const composedAddress = [formData.street, formData.barangay, formData.cityMunicipality, formData.province]
        .map((v) => (v || '').trim())
        .filter(Boolean)
        .join(', ');
      formDataObj.append('address', composedAddress);
      formDataObj.append('contact_number', formData.contactNumber);
      formDataObj.append('email_address', formData.emailAddress);
      formDataObj.append('fb_acc', formData.fbAcc || '');
      formDataObj.append('fb_description', formData.fbDescription || '');
      formDataObj.append('referral_source', formData.hearAboutUs || '');
      formDataObj.append('referral_source_other', formData.hearAboutUsOther || '');
      formDataObj.append('father_name', formData.fatherName || '');
      formDataObj.append('father_occupation', formData.fatherOccupation || '');
      formDataObj.append('father_contact_number', formData.fatherContactNumber || '');
      formDataObj.append('mother_name', formData.motherName || '');
      formDataObj.append('mother_occupation', formData.motherOccupation || '');
      formDataObj.append('mother_contact_number', formData.motherContactNumber || '');
      formDataObj.append('parents_address', formData.parentsAddress || '');
      formDataObj.append('emergency_contact_name', formData.emergencyContactName);
      formDataObj.append('emergency_contact_number', formData.emergencyContactNumber);
      formDataObj.append('emergency_contact_address', formData.emergencyContactAddress);
      formDataObj.append('elementary', formData.elementary || '');
      formDataObj.append('elementary_date_completed', formData.elementaryDateCompleted || '');
      formDataObj.append('junior_high_school', formData.juniorHighSchool || '');
      formDataObj.append('junior_high_date_completed', formData.juniorHighDateCompleted || '');
      formDataObj.append('senior_high_school', formData.seniorHighSchool || '');
      formDataObj.append('senior_high_date_completed', formData.seniorHighDateCompleted || '');
      formDataObj.append('high_school_non_k12', formData.highSchoolNonK12 || '');
      formDataObj.append('high_school_non_k12_date_completed', formData.highSchoolNonK12DateCompleted || '');
      formDataObj.append('college', formData.college || '');
      formDataObj.append('college_date_completed', formData.collegeDateCompleted || '');
      formDataObj.append('semester', formData.semester);
      formDataObj.append('school_year', formData.schoolYear);
      formDataObj.append('year', formData.year);
      formDataObj.append('enrollment_type', enrollmentType);
      formDataObj.append('scholarship', formData.scholarship || '');
      formDataObj.append('section_id', formData.section_id);
      // The server stamps when and which version; this only says they did
      formDataObj.append('acknowledgement_accepted', '1');

      // Use the correct format for arrays in FormData
      const subjectIds = selectedSubjects.map(subject => subject.id);
      
      // Append each subject ID with the same key name to create an array on the server
      subjectIds.forEach(id => {
        formDataObj.append('selected_subjects[]', id);
      });
      
      // Don't append the JSON string version as it causes confusion in the backend
      
      
      // Add the file uploads if they exist
      if (formData.idPhoto) {
        formDataObj.append('id_photo', formData.idPhoto);
      }
      
      if (formData.signature) {
        formDataObj.append('signature', formData.signature);
      }
      
      // Submit the enrollment data
      const response = await enrollmentAPI.submitEnrollment(formDataObj);
      
      // Set the enrollment code and open the confirmation modal
      setEnrollmentCode(response.data.enrollment_code);
      setIsConfirmationModalOpen(true);
    } catch (error) {
      console.error('Enrollment submission error:', error);
      
      // Handle validation errors specifically
      if (error.errors) {
        // Format validation errors for display
        const errorMessages = Object.entries(error.errors)
          .map(([field, messages]) => `${field}: ${messages.join(', ')}`)
          .join('\n');
        
        setSubmissionError(`Validation failed:\n${errorMessages}`);
      } else {
        setSubmissionError(error.message || 'Failed to submit enrollment. Please try again.');
      }
      
      setIsConfirmationModalOpen(true);
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleOpenCourseChoicesModal = () => {
    setIsCourseChoicesModalOpen(true);
  };

  const handleCloseCourseChoicesModal = () => {
    setIsCourseChoicesModalOpen(false);
  };

  const handleEnrollmentTypeSelect = (type) => {
    setEnrollmentType(type);
    setIsEnrollmentTypeOpen(false);
  };

  // Step 2 dropdown handlers
  const handleSchoolYearSelect = (year) => {
    handleFormDataChange('schoolYear', year);
    setIsSchoolYearOpen(false);
  };

  const handleSemesterSelect = (semester) => {
    handleFormDataChange('semester', semester);
    setIsSemesterOpen(false);
  };

  const handleCourseSelect = (course) => {
    handleFormDataChange('course', course);
    setIsCourseOpen(false);
  };
  
  const handleYearSelect = (year) => {
    handleFormDataChange('year', year);
    setIsYearOpen(false);
  };

  const handleGenderSelect = (gender) => {
    handleFormDataChange('gender', gender);
    setIsGenderOpen(false);
  };

  const handleHearAboutUsSelect = (option) => {
    setFormData(prev => ({
      ...prev,
      hearAboutUs: option,
      // Clear the "please specify" text when switching away from Others.
      hearAboutUsOther: option === 'Others' ? prev.hearAboutUsOther : '',
    }));
    setIsHearAboutUsOpen(false);
  };

  // --- Cascading Philippine address dropdowns (Province -> City -> Barangay) ---
  const handleProvinceSelect = (option) => {
    // Reset the dependent fields when the province changes.
    setFormData(prev => ({ ...prev, province: option.name, cityMunicipality: '', barangay: '' }));
    setCityOptions(getCities(option.code));
    setBarangayOptions([]);
    setIsProvinceOpen(false);
  };

  const handleCityMunSelect = async (option) => {
    setFormData(prev => ({ ...prev, cityMunicipality: option.name, barangay: '' }));
    setBarangayOptions([]);
    setIsCityMunOpen(false);
    // Barangays are lazy-loaded (large dataset) for the chosen city.
    setIsLoadingBarangays(true);
    try {
      setBarangayOptions(await getBarangays(option.code));
    } finally {
      setIsLoadingBarangays(false);
    }
  };

  const handleBarangaySelect = (option) => {
    handleFormDataChange('barangay', option.name);
    setIsBarangayOpen(false);
  };

  const handleCivilStatusSelect = (status) => {
    handleFormDataChange('civilStatus', status);
    setIsCivilStatusOpen(false);
  };

  const handleBackClick = () => {
    if (currentStep > 1) {
      setCurrentStep(prevStep => prevStep - 1);
    } else if (onBack) {
      onBack();
    }
  };

  const handleContinueEnrollment = () => {
    // Validate course and enrollment type selection
    if (!department) {
      setValidationErrorMessage('Please select a course before proceeding.');
      setShowValidationErrorModal(true);
      return;
    }
    
    if (!enrollmentType) {
      setValidationErrorMessage('Please select an enrollment type before proceeding.');
      setShowValidationErrorModal(true);
      return;
    }
    
    // If validation passes, proceed to step 2
    setCurrentStep(2);
  };

  // 1. ADD 'async' here
  const handleContinueToSubjectSetup = async () => {
    console.log('=== Starting form validation ===');
    
    // Validate form fields
    const errors = {};
    
    // Required fields validation
    const requiredFields = [
      // Enrollment details (these gate subject set-up)
      { key: 'semester', label: 'Semester' },
      { key: 'schoolYear', label: 'School Year' },
      { key: 'year', label: 'Year Level' },
      { key: 'section_id', label: 'Section' },
      // Basic information (middle name is optional — some students have none)
      { key: 'firstName', label: 'First Name' },
      { key: 'lastName', label: 'Last Name' },
      { key: 'gender', label: 'Gender' },
      { key: 'birthDate', label: 'Birth Date' },
      { key: 'birthPlace', label: 'Birth Place' },
      { key: 'nationality', label: 'Nationality' },
      { key: 'civilStatus', label: 'Civil Status' },
      // Structured address: Province/City/Barangay required; street is optional.
      { key: 'province', label: 'Province' },
      { key: 'cityMunicipality', label: 'City / Municipality' },
      { key: 'barangay', label: 'Barangay' },
      { key: 'contactNumber', label: 'Contact Number' },
      { key: 'emailAddress', label: 'Email Address' },
      // Parent / guardian information is optional — some students may not have
      // a father or mother to list, so these are intentionally not required.
      // Emergency contact
      { key: 'emergencyContactName', label: 'Emergency Contact Name' },
      { key: 'emergencyContactNumber', label: 'Emergency Contact Number' },
      { key: 'emergencyContactAddress', label: 'Emergency Contact Address' },
      // Educational background
      { key: 'elementary', label: 'Elementary' },
      { key: 'juniorHighSchool', label: 'Junior High School' },
    ];
  
    // Declared in function scope so they're available both here and when
    // choosing the validation-modal message further below.
    const invalidPattern = /^(n\/?a\.?|not\s?available|none)$/i;
    // Catches lazy/vague descriptions like "picture of me", "my photo", "profile pic", etc.
    const lazyDescriptionPattern = /\b(picture|photo|pic|image|selfie|profile)\s+(of\s+)?(me|mine|myself|ko|akin)\b|\b(my|ako'?s?)\s+(picture|photo|pic|image|selfie|profile)\b/i;

    // Facebook account link is required only for New and Transferee students.
    const fbRequired = enrollmentType === 'New' || enrollmentType === 'Transferee';

    if (fbRequired) {
      requiredFields.push({ key: 'fbAcc', label: 'Facebook Account' });
      // "How did you hear about us?" is required for New & Transferee only.
      requiredFields.push({ key: 'hearAboutUs', label: 'How did you hear about us' });

      const fbError = validateFacebookProfileLink(formData.fbAcc);
      if (formData.fbAcc && formData.fbAcc.trim() !== '' && fbError) {
        errors.fbAcc = fbError;
      }
    }

    if (enrollmentType === 'New') {
      requiredFields.push(
        { key: 'fbDescription', label: 'Facebook Description' }
      );

      if (formData.fbDescription && invalidPattern.test(formData.fbDescription.trim())) {
        errors.fbDescription = 'Please provide a valid description (N/A is not accepted).';
      }

      if (formData.fbDescription && lazyDescriptionPattern.test(formData.fbDescription.trim())) {
        errors.fbDescription = 'Invalid description. Admins do not know you personally — they cannot guess your face, have a common sense. Please describe your profile picture properly (e.g., "White shirt, smiling, beach background").';
      }
    }
    
    // If they chose "Others", they must specify where they heard about us.
    if (fbRequired && formData.hearAboutUs === 'Others' && (!formData.hearAboutUsOther || formData.hearAboutUsOther.trim() === '')) {
      errors.hearAboutUsOther = 'Please specify where you heard about us.';
    }

    // Check required fields
    requiredFields.forEach(field => {
      if (!formData[field.key] || (typeof formData[field.key] === 'string' && formData[field.key].trim() === '')) {
        errors[field.key] = `${field.label} is required`;
      }
    });
    
    // Email regex validation
    if (formData.emailAddress && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(formData.emailAddress)) {
      errors.emailAddress = 'Please enter a valid email address';
    }
  
    // Contact number validation
    if (formData.contactNumber && !/^[0-9+\-\s()]{7,15}$/.test(formData.contactNumber)) {
      errors.contactNumber = 'Please enter a valid contact number';
    }
    
    // If there are basic client-side errors, stop here
    if (Object.keys(errors).length > 0) {
      console.log('Client-side validation errors found:', errors);
      setFormErrors(errors);

      // True when the Facebook link is the problem — either missing OR not an
      // actual Facebook link (e.g. the user typed just their name).
      const fbLinkProblem = fbRequired && !!errors.fbAcc;

      // Scroll straight to the Facebook field so the instructional modal and the
      // highlighted field line up.
      const firstErrorKey = fbLinkProblem ? 'fbAcc' : Object.keys(errors)[0];
      const errorElement = document.querySelector(`[name="${firstErrorKey}"]`) ||
                           document.querySelector(`#${firstErrorKey}`) ||
                           document.querySelector(`[data-field="${firstErrorKey}"]`);

      if (errorElement) {
        errorElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
        setTimeout(() => {
          errorElement.focus();
        }, 500);
      }

      setValidationErrorMessage(
        fbLinkProblem
          ? (
              <span>
                A <strong>Facebook profile link</strong> is required so the Registrar can verify your identity — a name is not enough.
                <br /><br />
                <strong>How to get your link:</strong>
                <br />1. Tap <strong>“Open Facebook”</strong> below and log in to your account.
                <br />2. Go to your profile, then copy the link (URL) from the address bar.
                <br />3. Paste it into the <strong>“Facebook Account Link”</strong> field, then continue.
                <br /><br />
                <button
                  type="button"
                  onClick={() => window.open('https://www.facebook.com', '_blank', 'noopener,noreferrer')}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-semibold text-sm cursor-pointer"
                >
                  Open Facebook
                </button>
              </span>
            )
          : (errors.fbDescription && lazyDescriptionPattern.test(formData.fbDescription?.trim())
              ? 'We don\'t know you! Admins here are not "manghuhula" and not your personal friends to recognize your face. Please describe your Facebook profile picture properly — what are you wearing, what\'s the background, are you with other people? Give us something to actually work with!'
              : 'Please correct the errors in the form before proceeding.')
      );
      setShowValidationErrorModal(true);
      return;
    }
  
    // SERVER-SIDE CHECKS
    console.log('=== Starting server-side validation ===');
    
    try {
      // CHECK 1: Student existence (name + birthdate)
      console.log('Checking student existence...');
      console.log('Data being sent:', {
        first_name: formData.firstName,
        last_name: formData.lastName,
      });
      
      const existenceResponse = await enrollmentAPI.checkExistence({
        first_name: formData.firstName,
        last_name: formData.lastName,
      });
      
      console.log('Existence response:', existenceResponse);
      
      // Check if duplicate exists
      if (existenceResponse.success && existenceResponse.exists === true) {
        console.log('DUPLICATE FOUND - Stopping progression');
        
        const duplicateError = {
          firstName: 'This student is already registered.',
          lastName: 'This student is already registered.',
        };
        
        setFormErrors(duplicateError);
        
        // Scroll to first name field
        const firstNameElement = document.querySelector(`[name="firstName"]`);
        if (firstNameElement) {
          firstNameElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setTimeout(() => {
            firstNameElement.focus();
          }, 500);
        }
        
        setValidationErrorMessage('A student with this exact name already exists in our system. If this is you, please contact the registrar.');
        setShowValidationErrorModal(true);
        
        // CRITICAL: Return here to stop execution
        console.log('Returning early - duplicate found');
        return;
      }
      
      console.log('No duplicate found, proceeding to email check...');
      
      // CHECK 2: Email availability (only if no duplicate found)
      console.log('Checking email availability...');
      const emailResponse = await enrollmentAPI.checkEmail(formData.emailAddress);
      
      console.log('Email response:', emailResponse);
      
      if (!emailResponse.available) {
        console.log('EMAIL TAKEN - Stopping progression');
        
        const emailError = { 
          emailAddress: 'This email address is already registered.' 
        };
        
        setFormErrors(emailError);
        
        // Scroll to email field
        const emailElement = document.querySelector(`[name="emailAddress"]`);
        if (emailElement) {
          emailElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
          setTimeout(() => {
            emailElement.focus();
          }, 500);
        }
  
        setValidationErrorMessage('The email address you entered is already associated with an existing account.');
        setShowValidationErrorModal(true);
        
        // CRITICAL: Return here to stop execution
        console.log('Returning early - email taken');
        return;
      }
      
      console.log('All validations passed!');
      
    } catch (error) {
      console.error('Server validation error:', error);
      
      // Show error to user
      setValidationErrorMessage(
        error.message || 'Unable to verify your information. Please check your connection and try again.'
      );
      setShowValidationErrorModal(true);
      
      // Stop execution on error
      return;
    }
    
    // ALL CHECKS PASSED - Clear errors and proceed
    console.log('=== Proceeding to Step 3 ===');
    setFormErrors({});
    setCurrentStep(3);
  };
  
  const handleContinueToReview = () => {
    setCurrentStep(4);
  };

  // Subject selection handlers
  const handleAddSubject = (subject) => {
    if (!selectedSubjects.some(s => s.id === subject.id)) {
      setSelectedSubjects(prev => [...prev, subject]);
    }
  };

  const handleRemoveSubject = (subjectId) => {
    setSelectedSubjects(prev => prev.filter(s => s.id !== subjectId));
  };

  const handleAddAllSubjects = () => {
    if (isLoadingSubjects || !availableSubjects[currentSemesterFilter] || availableSubjects[currentSemesterFilter].length === 0) {
      return;
    }
    
    const currentSemesterSubjects = availableSubjects[currentSemesterFilter] || [];
    const newSubjects = currentSemesterSubjects.filter(
      subject => !selectedSubjects.some(s => s.id === subject.id)
    );
    
    setSelectedSubjects(prev => [...prev, ...newSubjects]);
  };

  const getTotalUnits = () => {
    return selectedSubjects.reduce((total, subject) => total + subject.units, 0);
  };

  const handleFormDataChange = (field, value) => {
    setFormData(prev => ({
      ...prev,
      [field]: value
    }));
  };

  const containerVariants = {
    hidden: { opacity: 0 },
    visible: {
      opacity: 1,
      transition: {
        staggerChildren: 0.1,
        delayChildren: 0.2
      }
    }
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 30 },
    visible: {
      opacity: 1,
      y: 0,
      transition: {
        duration: 0.6,
        ease: [0.23, 1, 0.32, 1]
      }
    }
  };

  const dropdownVariants = {
    hidden: { opacity: 0, y: -10, scale: 0.95 },
    visible: { 
      opacity: 1, 
      y: 0, 
      scale: 1,
      transition: { duration: 0.3, ease: [0.23, 1, 0.32, 1] } 
    },
    exit: { 
      opacity: 0, 
      y: -10, 
      scale: 0.95,
      transition: { duration: 0.2 } 
    }
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-[var(--snowy-white)] via-[var(--whitish-pink)] to-white">
      {/* Floating Navigation */}
      <motion.div 
        className="fixed top-6 left-6 z-50"
        initial={{ opacity: 0, x: -20 }}
        animate={{ opacity: 1, x: 0 }}
        transition={{ duration: 0.6 }}
      >
        {(onBack || currentStep > 1) && (
          <button
            onClick={handleBackClick}
            className="bg-white/90 backdrop-blur-sm text-[var(--dominant-red)] p-3 rounded-full shadow-lg hover:shadow-xl transition-all duration-300 hover:scale-105 border border-white/20"
          >
            <ArrowLeft className="w-6 h-6" />
          </button>
        )}
      </motion.div>

      {/* Main Container */}
      <motion.div
        className="container mx-auto px-6 py-12"
        variants={containerVariants}
        initial="hidden"
        animate="visible"
      >
      {/* Header Section */}
      <motion.div 
    className="text-center mb-12"
    variants={itemVariants}
>
    <div className="flex justify-center mb-6">
        <div className="relative">
            <div className="w-30 h-30 rounded-full flex items-center justify-center shadow-2xl overflow-hidden">
                <img 
                    src={VipcLogo} 
                    alt="VIPC Logo" 
                    className="w-[110%] h-[100%] object-contain"
                />
            </div>
        </div>
    </div>
    <h1 className="text-2xl md:text-4xl font-bold heading-bold text-gray-900 mb-4">
        Welcome to
        <span className="text-[var(--dominant-red)] block">VIPC Enrollment</span>
    </h1>
    <p className="text-lg text-gray-600 max-w-2xl mx-auto leading-relaxed">
        Vineyard International Polytechnic College
        <br />
        <span className="text-base">1st Semester, School Year 2025 - 2026</span>
    </p>
</motion.div>

        {/* Progress Steps */}
        <motion.div 
          className="flex justify-center mb-12"
          variants={itemVariants}
        >
          <div className="flex items-center space-x-4">
            {[1, 2, 3, 4].map((step) => (
              <div key={step} className="flex items-center">
                <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-sm transition-all duration-300 ${
                  step <= currentStep 
                    ? 'bg-[var(--dominant-red)] text-white shadow-lg' 
                    : 'bg-gray-200 text-gray-500'
                }`}>
                  {step < currentStep ? <CheckCircle className="w-4 h-4" /> : step}
                </div>
                {step < 4 && (
                  <div className={`w-12 h-1 mx-2 rounded-full transition-all duration-300 ${
                    step < currentStep ? 'bg-[var(--dominant-red)]' : 'bg-gray-200'
                  }`} />
                )}
              </div>
            ))}
          </div>
        </motion.div>

        {/* Quick Actions */}
        <motion.div 
          className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-12"
          variants={itemVariants}
        >
          <motion.div 
            className="bg-white/80 backdrop-blur-sm rounded-2xl p-4 shadow-lg border border-white/20 liquid-hover cursor-pointer"
            whileHover={{ y: -5 }}
          >
            <div className="flex items-center mb-3">
              <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-blue-600 rounded-xl flex items-center justify-center">
                <Download className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-base font-bold heading-bold text-gray-900 ml-3">Download</h3>
            </div>
            <p className="text-gray-600 mb-3 text-sm">Get your enrollment prospectus and requirements</p>
            <button className="text-[var(--dominant-red)] font-semibold hover:underline text-sm">
              Download Prospectus →
            </button>
          </motion.div>

          <motion.div 
            className="bg-white/80 backdrop-blur-sm rounded-2xl p-4 shadow-lg border border-white/20 liquid-hover cursor-pointer"
            whileHover={{ y: -5 }}
            onClick={handleCheckStatusClick}
          >
            <div className="flex items-center mb-3">
              <div className="w-8 h-8 bg-gradient-to-br from-green-500 to-green-600 rounded-xl flex items-center justify-center">
                <Search className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-base font-bold heading-bold text-gray-900 ml-3">Check Status</h3>
            </div>
            <p className="text-gray-600 mb-3 text-sm">Track your enrollment application progress</p>
            <button className="text-[var(--dominant-red)] font-semibold hover:underline text-sm">
              Check Status →
            </button>
          </motion.div>

          <motion.div 
            className="bg-white/80 backdrop-blur-sm rounded-2xl p-4 shadow-lg border border-white/20 liquid-hover cursor-pointer"
            whileHover={{ y: -5 }}
            onClick={handleUploadReceiptClick}
          >
            <div className="flex items-center mb-3">
              <div className="w-8 h-8 bg-gradient-to-br from-purple-500 to-purple-600 rounded-xl flex items-center justify-center">
                <Calendar className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-base font-bold heading-bold text-gray-900 ml-3">Upload Receipt</h3>
            </div>
            <p className="text-gray-600 mb-3 text-sm">Receipt for First Process of Enrollment</p>
            <button className="text-[var(--dominant-red)] font-semibold hover:underline text-sm">
              Upload →
            </button>
          </motion.div>
        </motion.div>

        {/* Important Announcements */}
        <motion.div 
          className="grid grid-cols-1 lg:grid-cols-2 gap-8 mb-12"
          variants={itemVariants}
        >
          <div className="bg-gradient-to-br from-amber-50 to-yellow-50 rounded-2xl p-6 border-l-4 border-amber-400 shadow-lg">
            <div className="flex items-center mb-4">
              <div className="w-8 h-8 bg-amber-400 rounded-xl flex items-center justify-center">
                <Clock className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-lg font-bold heading-bold text-gray-900 ml-4">Class Schedule</h3>
            </div>
            <div className="space-y-3">
              <div className="flex items-center justify-between p-2 bg-white/50 rounded-lg">
                <span className="font-semibold text-gray-800 text-sm">K to 10 & Senior High</span>
                <span className="text-amber-700 font-bold text-sm">June 16, 2025</span>
              </div>
              <div className="flex items-center justify-between p-2 bg-white/50 rounded-lg">
                <span className="font-semibold text-gray-800 text-sm">College Programs</span>
                <span className="text-amber-700 font-bold text-sm">June 30, 2025</span>
              </div>
              <div className="flex items-center justify-between p-2 bg-white/50 rounded-lg">
                <span className="font-semibold text-gray-800 text-sm">Graduate School</span>
                <span className="text-amber-700 font-bold text-sm">July 5, 2025</span>
              </div>
            </div>
          </div>

          <div className="bg-gradient-to-br from-emerald-50 to-green-50 rounded-2xl p-6 border-l-4 border-emerald-400 shadow-lg">
            <div className="flex items-center mb-4">
              <div className="w-8 h-8 bg-emerald-400 rounded-xl flex items-center justify-center">
                <MapPin className="w-4 h-4 text-white" />
              </div>
              <h3 className="text-lg font-bold heading-bold text-gray-900 ml-4">Payment Info</h3>
            </div>
            <div className="text-center">
              <div className="bg-white/70 rounded-xl p-4 mb-3">
                <div className="text-2xl font-bold text-emerald-700 mb-1">₱500.00</div>
                <p className="text-gray-700 font-semibold text-sm">Minimum Downpayment</p>
                <p className="text-xs text-gray-600 mt-1">For College & Graduate Students</p>
              </div>
              <button className="bg-emerald-500 text-white px-4 py-2 rounded-xl font-semibold hover:bg-emerald-600 transition-colors shadow-lg text-sm">
                Payment Instructions
              </button>
            </div>
          </div>
        </motion.div>

        {/* Step 1 - Enrollment Form */}
        {currentStep === 1 && (
          <motion.div 
            className="max-w-4xl mx-auto"
            /* --- FIX 1: Replaced variants={itemVariants} with self-contained animation --- */
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div className="bg-white/90 backdrop-blur-sm rounded-3xl shadow-2xl border border-white/20 overflow-hidden">
              <div className="bg-gradient-to-r from-[var(--dominant-red)] to-red-600 p-6 text-white">
                <h2 className="text-2xl font-bold heading-bold mb-2">Start Your Enrollment</h2>
                <p className="text-red-100 text-sm">Choose your department and enrollment type to begin</p>
              </div>

              <div className="p-6 space-y-6">
                {/* Department Selection */}
                <div>
                  <label className="text-gray-800 text-base font-bold heading-bold mb-3 flex items-center">
                    <BookOpen className="w-5 h-5 mr-2 text-[var(--dominant-red)]" />
                    Select Course
                  </label>
                  <div className="relative">
                    <input
                      type="text"
                      readOnly
                      placeholder="Click to Select Course"
                      value={department}
                      onClick={handleOpenCourseChoicesModal}
                      className="w-full bg-gradient-to-r from-gray-50 to-white border-2 border-gray-200 rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 hover:shadow-lg text-sm cursor-pointer font-semibold"
                    />
                  </div>
                </div>

                {/* Enrollment Type Selection */}
                <div>
                  <label className="text-gray-800 text-base font-bold heading-bold mb-3 flex items-center">
                    <Users className="w-5 h-5 mr-2 text-[var(--dominant-red)]" />
                    Select Enrollment Type
                  </label>
                  <div className="relative">
                    <button
                      type="button"
                      className="w-full bg-gradient-to-r from-gray-50 to-white border-2 border-gray-200 rounded-2xl py-3 px-4 text-left text-gray-800 flex justify-between items-center focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 hover:shadow-lg text-sm"
                      onClick={() => setIsEnrollmentTypeOpen(!isEnrollmentTypeOpen)}
                    >
                      <span className="font-semibold">
                        {enrollmentType || 'Select Enrollment Type'}
                      </span>
                      <ChevronDown className={`w-5 h-5 text-[var(--dominant-red)] transition-transform duration-300 ${isEnrollmentTypeOpen ? 'rotate-180' : 'rotate-0'}`} />
                    </button>
                    <AnimatePresence>
                      {isEnrollmentTypeOpen && (
                        <motion.div
                          variants={dropdownVariants}
                          initial="hidden"
                          animate="visible"
                          exit="exit"
                          className="absolute z-20 w-full bg-white border-2 border-gray-200 rounded-2xl shadow-2xl mt-2 max-h-40 overflow-auto"
                        >
                          {enrollmentTypes.map((type, index) => (
                            <motion.div
                              key={type}
                              className="px-4 py-3 hover:bg-gradient-to-r hover:from-[var(--whitish-pink)] hover:to-white cursor-pointer transition-all duration-200 text-gray-800 border-b border-gray-100 last:border-b-0 font-medium text-sm"
                              onClick={() => handleEnrollmentTypeSelect(type)}
                              whileHover={{ x: 5 }}
                            >
                              {type}
                            </motion.div>
                          ))}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                </div>

                {/* Continue Button */}
                <div className="text-center pt-4">
                <motion.button 
                  onClick={handleContinueEnrollment}
                  // Add the `border` or `border-2` class here
                  className="bg-gradient-to-r from-[var(--dominant-red)] to-red-600 text-white px-8 py-3 rounded-2xl text-base font-bold heading-bold shadow-2xl hover:shadow-3xl flex items-center justify-center mx-auto group border-2 border-[var(--dominant-red)]"
                  whileHover={{ scale: 1.05, y: -2 }}
                  whileTap={{ scale: 0.98 }}
                >
                  Continue Enrollment
                  <ArrowRight className="text-[var(--dominant-red)] ml-2 w-5 h-5 group-hover:translate-x-1 transition-transform" />
                </motion.button>
              </div>
              </div>
            </div>
          </motion.div>
        )}


        {/* Step 2 - Detailed Enrollment Form */}
        {currentStep === 2 && (
          <motion.div 
            className="max-w-6xl mx-auto"
            /* --- FIX 2: Replaced variants={itemVariants} and redundant props with self-contained animation --- */
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div className="bg-white/90 backdrop-blur-sm rounded-3xl shadow-2xl border border-white/20 overflow-hidden">
              <div className="bg-gradient-to-r from-[var(--dominant-red)] to-red-600 p-6 text-white">
                <h2 className="text-2xl font-bold heading-bold mb-2">
                  Enrollment Form for {department || 'Higher Education / Graduate School'} ({enrollmentType || 'New'} Student)
                </h2>
                <p className="text-red-100 text-sm">Please fill out all required information</p>
              </div>

              <div className="p-6 space-y-6">
                {/* Academic Information */}
                <div className="bg-[#FFFAFA] rounded-2xl p-4 border border-black-200 shadow-md">
                  <h3 className="text-lg font-bold heading-bold text-gray-900 mb-4">Academic Information</h3>
                  
                  <div className="grid grid-cols-1 md:grid-cols-5 gap-6">
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Semester
                      </label>
                      <div className="relative">
                        <button
                          type="button"
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.semester ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-left text-gray-800 flex justify-between items-center focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 hover:shadow-lg text-sm`}
                          onClick={() => setIsSemesterOpen(!isSemesterOpen)}
                          name="semester"
                          data-field="semester"
                        >
                          <span className="font-semibold">
                            {formData.semester || 'Select Semester'}
                          </span>
                          <ChevronDown className={`w-4 h-4 text-[var(--dominant-red)] transition-transform duration-300 ${isSemesterOpen ? 'rotate-180' : 'rotate-0'}`} />
                        </button>
                        {formErrors.semester && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.semester}</p>
                        )}
                        <AnimatePresence>
                          {isSemesterOpen && (
                            <motion.div
                              variants={dropdownVariants}
                              initial="hidden"
                              animate="visible"
                              exit="exit"
                              className="absolute z-20 w-full bg-white border-2 border-gray-200 rounded-2xl shadow-2xl mt-2 max-h-80 overflow-auto"
                            >
                              {semesters.map((semester, index) => (
                                <motion.div
                                  key={semester}
                                  className="px-4 py-3 hover:bg-gradient-to-r hover:from-[var(--whitish-pink)] hover:to-white cursor-pointer transition-all duration-200 text-gray-800 border-b border-gray-100 last:border-b-0 font-medium text-sm"
                                  onClick={() => handleSemesterSelect(semester)}
                                  whileHover={{ x: 5 }}
                                >
                                  {semester}
                                </motion.div>
                              ))}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>
                    
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        School Year
                      </label>
                      <div className="relative">
                        <button
                          type="button"
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.schoolYear ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-left text-gray-800 flex justify-between items-center focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 hover:shadow-lg text-sm`}
                          onClick={() => setIsSchoolYearOpen(!isSchoolYearOpen)}
                          name="schoolYear"
                          data-field="schoolYear"
                        >
                          <span className="font-semibold">
                            {formData.schoolYear || 'Select School Year'}
                          </span>
                          <ChevronDown className={`w-4 h-4 text-[var(--dominant-red)] transition-transform duration-300 ${isSchoolYearOpen ? 'rotate-180' : 'rotate-0'}`} />
                        </button>
                        {formErrors.schoolYear && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.schoolYear}</p>
                        )}
                        <AnimatePresence>
                          {isSchoolYearOpen && (
                            <motion.div
                              variants={dropdownVariants}
                              initial="hidden"
                              animate="visible"
                              exit="exit"
                              className="absolute z-20 w-full bg-white border-2 border-gray-200 rounded-2xl shadow-2xl mt-2 max-h-80 overflow-auto"
                            >
                              {schoolYears.map((year, index) => (
                                <motion.div
                                  key={year}
                                  className="px-4 py-3 hover:bg-gradient-to-r hover:from-[var(--whitish-pink)] hover:to-white cursor-pointer transition-all duration-200 text-gray-800 border-b border-gray-100 last:border-b-0 font-medium text-sm"
                                  onClick={() => handleSchoolYearSelect(year)}
                                  whileHover={{ x: 5 }}
                                >
                                  {year}
                                </motion.div>
                              ))}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>
                    
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Year Level
                      </label>
                      <div className="relative">
                        <button
                          type="button"
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.year ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-left text-gray-800 flex justify-between items-center focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 hover:shadow-lg text-sm`}
                          onClick={() => setIsYearOpen(!isYearOpen)}
                          name="year"
                          data-field="year"
                        >
                          <span className="font-semibold">
                            {formData.year || 'Select Year Level'}
                          </span>
                          <ChevronDown className={`w-4 h-4 text-[var(--dominant-red)] transition-transform duration-300 ${isYearOpen ? 'rotate-180' : 'rotate-0'}`} />
                        </button>
                        {formErrors.year && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.year}</p>
                        )}
                        <AnimatePresence>
                          {isYearOpen && (
                            <motion.div
                              variants={dropdownVariants}
                              initial="hidden"
                              animate="visible"
                              exit="exit"
                              className="absolute z-20 w-full bg-white border-2 border-gray-200 rounded-2xl shadow-2xl mt-2 max-h-80 overflow-auto"
                            >
                              {getYearOptions().map((year, index) => (
                                <motion.div
                                  key={year}
                                  className="px-4 py-3 hover:bg-gradient-to-r hover:from-[var(--whitish-pink)] hover:to-white cursor-pointer transition-all duration-200 text-gray-800 border-b border-gray-100 last:border-b-0 font-medium text-sm"
                                  onClick={() => handleYearSelect(year)}
                                  whileHover={{ x: 5 }}
                                >
                                  {year}
                                </motion.div>
                              ))}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>

                    {/* Section Dropdown */}
                    <div className="relative">
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">Section</label>
                      <button
                        type="button"
                        onClick={() => setIsSectionOpen(!isSectionOpen)}
                        name="section_id"
                        data-field="section_id"
                        className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.section_id ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-left text-gray-800 flex justify-between items-center focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 hover:shadow-lg text-sm`}
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-semibold">
                            {formData.section_id
                              ? sections.find(s => s.id === formData.section_id)?.name
                              : "Select Section"}
                          </span>
                        </div>
                        <ChevronDown size={18} className={`text-gray-400 transition-transform ${isSectionOpen ? 'rotate-180' : ''}`} />
                      </button>
                      {formErrors.section_id && (
                        <p className="text-red-500 text-xs mt-1">{formErrors.section_id}</p>
                      )}

                      <AnimatePresence>
                        {isSectionOpen && (
                          <>
                            <div className="fixed inset-0 z-10" onClick={() => setIsSectionOpen(false)} />
                            <motion.div
                              initial={{ opacity: 0, y: -10 }}
                              animate={{ opacity: 1, y: 0 }}
                              exit={{ opacity: 0, y: -10 }}
                              className="absolute z-20 w-full mt-2 bg-white border border-gray-100 rounded-xl shadow-xl max-h-60 overflow-y-auto"
                            >
                              {sections.length > 0 ? (
                                sections.map((sec) => {
                                  const isFull = !!sec.is_full;
                                  return (
                                  <button
                                    key={sec.id}
                                    type="button"
                                    onClick={() => {
                                      if (isFull) {
                                        setIsSectionOpen(false);
                                        setValidationErrorMessage(`Section "${sec.name}" is already FULL. Please select a different section.`);
                                        setShowValidationErrorModal(true);
                                        return;
                                      }
                                      setFormData({ ...formData, section_id: sec.id });
                                      setIsSectionOpen(false);
                                    }}
                                    className={`w-full text-left px-4 py-3 transition-colors flex items-center justify-between gap-2 ${isFull ? 'bg-gray-50 cursor-not-allowed' : 'hover:bg-blue-50'}`}
                                  >
                                    <div className="flex items-center gap-2">
                                      <div className={`w-2 h-2 rounded-full ${formData.section_id === sec.id ? 'bg-red-800' : 'bg-gray-300'}`} />
                                      <span className={`font-medium ${isFull ? 'text-gray-400 line-through' : 'text-gray-700'}`}>{sec.name}</span>
                                    </div>
                                    {isFull && <span className="text-xs font-bold uppercase tracking-wide text-red-500 border border-red-200 bg-red-50 rounded px-1.5 py-0.5">Full</span>}
                                  </button>
                                  );
                                })
                              ) : (
                                <div className="p-4 text-center text-gray-400 text-sm italic">
                                  Select a course first to see sections
                                </div>
                              )}
                            </motion.div>
                          </>
                        )}
                      </AnimatePresence>
                    </div>
                    <div>
                  <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                    Scholarship (If Applicable)
                  </label>
                  <input
                    type="text"
                    placeholder="e.g., CHED, UniFAST"
                    value={formData.scholarship}
                    onChange={(e) => handleFormDataChange('scholarship', e.target.value)}
                    className="w-full bg-gradient-to-r from-gray-50 to-white border-2 border-gray-200 rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm font-semibold"
                    name="scholarship"
                  />
                </div>
                  </div>
                </div>

                {/* Personal Information with Custom Calendar */}
                <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-2xl p-4 border border-green-200">
                  <h3 className="text-lg font-bold heading-bold text-gray-900 mb-4">Personal Information</h3>
                  
                  {/* Name Fields */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Last Name
                      </label>
                      <input
                        type="text"
                        placeholder="Enter Last Name"
                        value={formData.lastName}
                        onChange={(e) => handleFormDataChange('lastName', capitalizeWords(e.target.value))}
                        className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.lastName ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                        name="lastName"
                        data-field="lastName"
                      />
                      {formErrors.lastName && (
                        <p className="text-red-500 text-xs mt-1">{formErrors.lastName}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        First Name
                      </label>
                      <input
                          type="text"
                          placeholder="Enter First Name"
                          value={formData.firstName}
                          onChange={(e) => handleFormDataChange('firstName', capitalizeWords(e.target.value))}
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.firstName ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                          name="firstName"
                          data-field="firstName"
                        />
                        {formErrors.firstName && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.firstName}</p>
                        )}
                    </div>
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Middle Name
                      </label>
                      <input
                        type="text"
                        placeholder="Enter Middle Name"
                        value={formData.middleName}
                        onChange={(e) => handleFormDataChange('middleName', capitalizeWords(e.target.value))}
                        className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.middleName ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                        name="middleName"
                        data-field="middleName"
                      />
                      {formErrors.middleName && (
                        <p className="text-red-500 text-xs mt-1">{formErrors.middleName}</p>
                      )}
                    </div>
                  </div>

                  {/* Gender and Birth Information with Custom Calendar */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Gender
                      </label>
                      <div className="relative">
                        <button
                          type="button"
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.gender ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-left text-gray-800 flex justify-between items-center focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 hover:shadow-lg text-sm`}
                          onClick={() => setIsGenderOpen(!isGenderOpen)}
                          name="gender"
                          data-field="gender"
                        >
                          <span className="font-semibold">
                            {formData.gender || 'Select Gender'}
                          </span>
                          <ChevronDown className={`w-4 h-4 text-[var(--dominant-red)] transition-transform duration-300 ${isGenderOpen ? 'rotate-180' : 'rotate-0'}`} />
                        </button>
                        {formErrors.gender && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.gender}</p>
                        )}
                        <AnimatePresence>
                          {isGenderOpen && (
                            <motion.div
                              variants={dropdownVariants}
                              initial="hidden"
                              animate="visible"
                              exit="exit"
                              className="absolute z-20 w-full bg-white border-2 border-gray-200 rounded-2xl shadow-2xl mt-2 max-h-80 overflow-auto"
                            >
                              {genders.map((gender, index) => (
                                <motion.div
                                  key={gender}
                                  className="px-4 py-3 hover:bg-gradient-to-r hover:from-[var(--whitish-pink)] hover:to-white cursor-pointer transition-all duration-200 text-gray-800 border-b border-gray-100 last:border-b-0 font-medium text-sm"
                                  onClick={() => handleGenderSelect(gender)}
                                  whileHover={{ x: 5 }}
                                >
                                  {gender}
                                </motion.div>
                              ))}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                    </div>
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Birth Date
                      </label>
                      <div>
                        <CustomCalendar
                          value={formData.birthDate}
                          onChange={(date) => handleFormDataChange('birthDate', date)}
                          placeholder="Select Birth Date"
                          className={formErrors.birthDate ? 'border-red-500' : ''}
                          name="birthDate"
                          data-field="birthDate"
                        />
                        {formErrors.birthDate && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.birthDate}</p>
                        )}
                      </div>
                    </div>
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Birth Place
                      </label>
                      <input
                        type="text"
                        placeholder="Enter Birth Place"
                        value={formData.birthPlace}
                        onChange={(e) => handleFormDataChange('birthPlace', e.target.value)}
                        className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.birthPlace ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                        name="birthPlace"
                        data-field="birthPlace"
                      />
                      {formErrors.birthPlace && (
                        <p className="text-red-500 text-xs mt-1">{formErrors.birthPlace}</p>
                      )}
                    </div>
                  </div>

                  {/* Additional Personal Information */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Nationality
                      </label>
                      <input
                        type="text"
                        placeholder="Enter Nationality"
                        value={formData.nationality}
                        onChange={(e) => handleFormDataChange('nationality', e.target.value)}
                        className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.nationality ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                        name="nationality"
                        data-field="nationality"
                      />
                      {formErrors.nationality && (
                        <p className="text-red-500 text-xs mt-1">{formErrors.nationality}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Civil Status
                      </label>
                      <div className="relative">
                        <button
                          type="button"
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.civilStatus ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-left flex justify-between items-center focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 hover:shadow-lg text-sm`}
                          onClick={() => setIsCivilStatusOpen(!isCivilStatusOpen)}
                          name="civilStatus"
                          data-field="civilStatus"
                        >
                          <span className={`font-semibold ${formData.civilStatus ? 'text-gray-800' : 'text-gray-400'}`}>{formData.civilStatus || 'Select Civil Status'}</span>
                          <ChevronDown className={`w-4 h-4 text-[var(--dominant-red)] transition-transform duration-300 ${isCivilStatusOpen ? 'rotate-180' : 'rotate-0'}`} />
                        </button>
                        <AnimatePresence>
                          {isCivilStatusOpen && (
                            <motion.div variants={dropdownVariants} initial="hidden" animate="visible" exit="exit" className="absolute z-20 w-full bg-white border-2 border-gray-200 rounded-2xl shadow-2xl mt-2 max-h-80 overflow-auto">
                              {civilStatusOptions.map((option) => (
                                <motion.div key={option} className="px-4 py-3 hover:bg-gradient-to-r hover:from-[var(--whitish-pink)] hover:to-white cursor-pointer transition-all duration-200 text-gray-800 border-b border-gray-100 last:border-b-0 font-medium text-sm" onClick={() => handleCivilStatusSelect(option)} whileHover={{ x: 5 }}>
                                  {option}
                                </motion.div>
                              ))}
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </div>
                      {formErrors.civilStatus && (
                        <p className="text-red-500 text-xs mt-1">{formErrors.civilStatus}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Religion
                      </label>
                      <input
                        type="text"
                        placeholder="Enter Religion"
                        value={formData.religion}
                        onChange={(e) => handleFormDataChange('religion', e.target.value)}
                        className="w-full bg-gradient-to-r from-gray-50 to-white border-2 border-gray-200 rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm"
                      />
                    </div>
                  </div>

                  {/* Address — cascading Philippine location dropdowns */}
                  <div className="mb-4">
                    <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                      Address
                    </label>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <SearchableDropdown
                        field="province"
                        label="Province"
                        value={formData.province}
                        placeholder="Select Province"
                        options={provinceOptions}
                        onSelect={handleProvinceSelect}
                        isOpen={isProvinceOpen}
                        setOpen={setIsProvinceOpen}
                        error={formErrors.province}
                      />

                      <SearchableDropdown
                        field="cityMunicipality"
                        label="City / Municipality"
                        value={formData.cityMunicipality}
                        placeholder={formData.province ? 'Select City / Municipality' : 'Select Province first'}
                        options={cityOptions}
                        onSelect={handleCityMunSelect}
                        isOpen={isCityMunOpen}
                        setOpen={setIsCityMunOpen}
                        disabled={!formData.province}
                        error={formErrors.cityMunicipality}
                      />

                      <SearchableDropdown
                        field="barangay"
                        label="Barangay"
                        value={formData.barangay}
                        placeholder={isLoadingBarangays ? 'Loading…' : (formData.cityMunicipality ? 'Select Barangay' : 'Select City first')}
                        options={barangayOptions}
                        onSelect={handleBarangaySelect}
                        isOpen={isBarangayOpen}
                        setOpen={setIsBarangayOpen}
                        disabled={!formData.cityMunicipality}
                        isLoading={isLoadingBarangays}
                        error={formErrors.barangay}
                      />
                    </div>

                    {/* Street / House No. (optional) */}
                    <div className="mt-4">
                      <span className="block text-gray-500 text-xs mb-1 ml-1">Street / House No. / Purok (optional)</span>
                      <input
                        type="text"
                        placeholder="e.g., #12 Acacia St., Purok 5"
                        value={formData.street}
                        onChange={(e) => handleFormDataChange('street', e.target.value)}
                        className="w-full bg-gradient-to-r from-gray-50 to-white border-2 border-gray-200 rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm"
                        name="street"
                        data-field="street"
                      />
                    </div>
                  </div>

                  {/* Contact Information */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Contact Number
                      </label>
                      <input
                        type="tel"
                        placeholder="Enter Contact Number"
                        value={formData.contactNumber}
                        onChange={(e) => handleFormDataChange('contactNumber', e.target.value)}
                        className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.contactNumber ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                        name="contactNumber"
                        data-field="contactNumber"
                      />
                      {formErrors.contactNumber && (
                        <p className="text-red-500 text-xs mt-1">{formErrors.contactNumber}</p>
                      )}
                    </div>
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Email Address
                      </label>
                      <input
                        type="email"
                        placeholder="Enter Email Address"
                        value={formData.emailAddress}
                        onChange={(e) => handleFormDataChange('emailAddress', e.target.value)}
                        className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.emailAddress ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                        name="emailAddress"
                        data-field="emailAddress"
                      />
                      {formErrors.emailAddress && (
                        <p className="text-red-500 text-xs mt-1">{formErrors.emailAddress}</p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Social Media Information */}
                  <div className="bg-gradient-to-br from-blue-50 to-cyan-50 rounded-2xl p-4 border border-blue-200 mb-4">
                    <h3 className="text-lg font-bold heading-bold text-gray-900 mb-4">Social Media Reference</h3>

                    {/* How did you hear about us? — New & Transferee only */}
                    {(enrollmentType === 'New' || enrollmentType === 'Transferee') && (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          How did you hear about us?
                        </label>
                        <div className="relative">
                          <button
                            type="button"
                            className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.hearAboutUs ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-left text-gray-800 flex justify-between items-center focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 hover:shadow-lg text-sm`}
                            onClick={() => setIsHearAboutUsOpen(!isHearAboutUsOpen)}
                            name="hearAboutUs"
                            data-field="hearAboutUs"
                          >
                            <span className="font-semibold">
                              {formData.hearAboutUs || 'Select an option'}
                            </span>
                            <ChevronDown className={`w-4 h-4 text-[var(--dominant-red)] transition-transform duration-300 ${isHearAboutUsOpen ? 'rotate-180' : 'rotate-0'}`} />
                          </button>
                          {formErrors.hearAboutUs && (
                            <p className="text-red-500 text-xs mt-1">{formErrors.hearAboutUs}</p>
                          )}
                          <AnimatePresence>
                            {isHearAboutUsOpen && (
                              <motion.div
                                variants={dropdownVariants}
                                initial="hidden"
                                animate="visible"
                                exit="exit"
                                className="absolute z-20 w-full bg-white border-2 border-gray-200 rounded-2xl shadow-2xl mt-2 max-h-80 overflow-auto"
                              >
                                {hearAboutUsOptions.map((option) => (
                                  <motion.div
                                    key={option}
                                    className="px-4 py-3 hover:bg-gradient-to-r hover:from-[var(--whitish-pink)] hover:to-white cursor-pointer transition-all duration-200 text-gray-800 border-b border-gray-100 last:border-b-0 font-medium text-sm"
                                    onClick={() => handleHearAboutUsSelect(option)}
                                    whileHover={{ x: 5 }}
                                  >
                                    {option}
                                  </motion.div>
                                ))}
                              </motion.div>
                            )}
                          </AnimatePresence>
                        </div>
                      </div>

                      {formData.hearAboutUs === 'Others' && (
                        <div>
                          <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                            Please specify
                          </label>
                          <input
                            type="text"
                            placeholder="e.g., Saw a poster, school fair, a friend, etc."
                            value={formData.hearAboutUsOther}
                            onChange={(e) => handleFormDataChange('hearAboutUsOther', e.target.value)}
                            className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.hearAboutUsOther ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                            name="hearAboutUsOther"
                            data-field="hearAboutUsOther"
                          />
                          {formErrors.hearAboutUsOther && (
                            <p className="text-red-500 text-xs mt-1">{formErrors.hearAboutUsOther}</p>
                          )}
                        </div>
                      )}
                    </div>
                    )}

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          Facebook Account Link (Kindly open in another tab)
                        </label>
                        <input
                          type="text"
                          placeholder="e.g., https://facebook.com/juan.delacruz"
                          value={formData.fbAcc}
                          onChange={(e) => handleFormDataChange('fbAcc', e.target.value)}
                          // Tidied once they move on, not while they type —
                          // rewriting mid-keystroke fights the cursor.
                          onBlur={(e) => {
                            const fixed = normalizeFacebookLink(e.target.value);
                            if (fixed && fixed.url !== e.target.value.trim()) {
                              handleFormDataChange('fbAcc', fixed.url);
                            }
                          }}
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.fbAcc ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                          name="fbAcc"
                          data-field="fbAcc"
                        />
                        {formErrors.fbAcc ? (
                          <p className="text-red-500 text-xs mt-1 ml-1">{formErrors.fbAcc}</p>
                        ) : (
                          <p className="text-xs text-gray-500 mt-1 ml-1">
                            {(enrollmentType === 'New' || enrollmentType === 'Transferee')
                              ? 'Required. Open Facebook in another tab, log in, then paste your profile link here.'
                              : 'Open Facebook in another tab, log in, then paste your profile link here.'}
                          </p>
                        )}
                      </div>
                      
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          Facebook Description
                        </label>
                        <input
                          type="text"
                          placeholder="e.g., White dress, sideview, sea background"
                          value={formData.fbDescription}
                          onChange={(e) => handleFormDataChange('fbDescription', e.target.value)}
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.fbDescription ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                          name="fbDescription"
                          data-field="fbDescription"
                        />
                        {formErrors.fbDescription ? (
                          <p className="text-red-500 text-xs mt-1 ml-1">{formErrors.fbDescription}</p>
                        ) : (
                          <p className="text-xs text-gray-500 mt-1 ml-1">
                            Describe your profile picture clearly — clothing, background, hairstyle, etc. Have a common sense we dont know you personally so we dont know your face <span className="font-semibold text-gray-600">"Picture of me" is NOT accepted.</span>
                          </p>
                        )}
                      </div>
                    </div>
                  </div>

                {/* Parent Information */}
                <div className="bg-gradient-to-br from-purple-50 to-violet-50 rounded-2xl p-4 border border-purple-200">
                  <h3 className="text-lg font-bold heading-bold text-gray-900 mb-4">Parent Information</h3>
                  
                  {/* Father Information */}
                  <div className="mb-4">
                    <h4 className="text-base font-semibold text-gray-800 mb-3">Father's Information</h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          Father's Name
                        </label>
                        <input
                          type="text"
                          placeholder="Enter Father's Full Name"
                          value={formData.fatherName}
                          onChange={(e) => handleFormDataChange('fatherName', e.target.value)}
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.fatherName ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                          name="fatherName"
                          data-field="fatherName"
                        />
                        {formErrors.fatherName && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.fatherName}</p>
                        )}
                      </div>
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          Occupation
                        </label>
                        <input
                          type="text"
                          placeholder="Enter Father's Occupation"
                          value={formData.fatherOccupation}
                          onChange={(e) => handleFormDataChange('fatherOccupation', e.target.value)}
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.fatherOccupation ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                          name="fatherOccupation"
                          data-field="fatherOccupation"
                        />
                        {formErrors.fatherOccupation && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.fatherOccupation}</p>
                        )}
                      </div>
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          Contact Number
                        </label>
                        <input
                          type="tel"
                          placeholder="Enter Father's Contact Number"
                          value={formData.fatherContactNumber}
                          onChange={(e) => handleFormDataChange('fatherContactNumber', e.target.value)}
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.fatherContactNumber ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                          name="fatherContactNumber"
                          data-field="fatherContactNumber"
                        />
                        {formErrors.fatherContactNumber && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.fatherContactNumber}</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Mother Information */}
                  <div className="mb-4">
                    <h4 className="text-base font-semibold text-gray-800 mb-3">Mother's Information</h4>
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          Mother's Name
                        </label>
                        <input
                          type="text"
                          placeholder="Enter Mother's Full Name"
                          value={formData.motherName}
                          onChange={(e) => handleFormDataChange('motherName', e.target.value)}
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.motherName ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                          name="motherName"
                          data-field="motherName"
                        />
                        {formErrors.motherName && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.motherName}</p>
                        )}
                      </div>
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          Occupation
                        </label>
                        <input
                          type="text"
                          placeholder="Enter Mother's Occupation"
                          value={formData.motherOccupation}
                          onChange={(e) => handleFormDataChange('motherOccupation', e.target.value)}
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.motherOccupation ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                          name="motherOccupation"
                          data-field="motherOccupation"
                        />
                        {formErrors.motherOccupation && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.motherOccupation}</p>
                        )}
                      </div>
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          Contact Number
                        </label>
                        <input
                          type="tel"
                          placeholder="Enter Mother's Contact Number"
                          value={formData.motherContactNumber}
                          onChange={(e) => handleFormDataChange('motherContactNumber', e.target.value)}
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.motherContactNumber ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                          name="motherContactNumber"
                          data-field="motherContactNumber"
                        />
                        {formErrors.motherContactNumber && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.motherContactNumber}</p>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Parents Address */}
                  <div>
                    <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                      Parents Address
                    </label>
                    <input
                      type="text"
                      placeholder="Enter Parents' Complete Address"
                      value={formData.parentsAddress}
                      onChange={(e) => handleFormDataChange('parentsAddress', e.target.value)}
                      className="w-full bg-gradient-to-r from-gray-50 to-white border-2 border-gray-200 rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm"
                    />
                  </div>
                </div>

                {/* Emergency Contact */}
                <div className="bg-gradient-to-br from-red-50 to-pink-50 rounded-2xl p-4 border border-red-200">
                  <h3 className="text-lg font-bold heading-bold text-gray-900 mb-4">Contact Person in Case of Emergency</h3>
                  
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Full Name
                      </label>
                      <input
                        type="text"
                        placeholder="Enter Emergency Contact Full Name"
                        value={formData.emergencyContactName}
                        onChange={(e) => handleFormDataChange('emergencyContactName', e.target.value)}
                        className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.emergencyContactName ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                          name="emergencyContactName"
                          data-field="emergencyContactName"
                        />
                        {formErrors.emergencyContactName && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.emergencyContactName}</p>
                        )}
                    </div>
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Contact Number
                      </label>
                      <input
                        type="tel"
                        placeholder="Enter Emergency Contact Number"
                        value={formData.emergencyContactNumber}
                        onChange={(e) => handleFormDataChange('emergencyContactNumber', e.target.value)}
                        className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.emergencyContactNumber ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                          name="emergencyContactNumber"
                          data-field="emergencyContactNumber"
                        />
                        {formErrors.emergencyContactNumber && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.emergencyContactNumber}</p>
                        )}
                    </div>
                  </div>

                  <div>
                    <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                      Address
                    </label>
                    <input
                      type="text"
                      placeholder="Enter Emergency Contact Address"
                      value={formData.emergencyContactAddress}
                      onChange={(e) => handleFormDataChange('emergencyContactAddress', e.target.value)}
                      className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.emergencyContactAddress ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                          name="emergencyContactAddress"
                          data-field="emergencyContactAddress"
                        />
                        {formErrors.emergencyContactAddress && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.emergencyContactAddress}</p>
                        )}
                  </div>
                </div>

                

                {/* Educational Background with Custom Calendar for Date Completed fields */}
                <div className="bg-gradient-to-br from-orange-50 to-amber-50 rounded-2xl p-4 border border-orange-200">
                  <h3 className="text-lg font-bold heading-bold text-gray-900 mb-4">Educational Background</h3>
                  
                  {/* Elementary */}
                  <div className="mb-4">
                    <h4 className="text-base font-semibold text-gray-800 mb-3">Elementary</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          School Name
                        </label>
                        <input
                          type="text"
                          placeholder="Enter Elementary School Name"
                          value={formData.elementary}
                          onChange={(e) => handleFormDataChange('elementary', e.target.value)}
                           className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.elementary ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                          name="elementary"
                          data-field="elementary"
                        />
                        {formErrors.elementary && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.elementary}</p>
                        )}
                      </div>
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          Date Completed
                        </label>
                        <CustomCalendar
                          value={formData.elementaryDateCompleted}
                          onChange={(date) => handleFormDataChange('elementaryDateCompleted', date)}
                          placeholder="Select Completion Date"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Junior High School */}
                  <div className="mb-4">
                    <h4 className="text-base font-semibold text-gray-800 mb-3">Junior High School</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          School Name
                        </label>
                        <input
                          type="text"
                          placeholder="Enter Junior High School Name"
                          value={formData.juniorHighSchool}
                          onChange={(e) => handleFormDataChange('juniorHighSchool', e.target.value)}
                          className={`w-full bg-gradient-to-r from-gray-50 to-white border-2 ${formErrors.juniorHighSchool ? 'border-red-500' : 'border-gray-200'} rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm`}
                          name="juniorHighSchool"
                          data-field="juniorHighSchool"
                        />
                        {formErrors.juniorHighSchool && (
                          <p className="text-red-500 text-xs mt-1">{formErrors.juniorHighSchool}</p>
                        )}
                      </div>
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          Date Completed
                        </label>
                        <CustomCalendar
                          value={formData.juniorHighDateCompleted}
                          onChange={(date) => handleFormDataChange('juniorHighDateCompleted', date)}
                          placeholder="Select Completion Date"
                        />
                      </div>
                    </div>
                  </div>

                  {/* Senior High School */}
                  <div className="mb-4">
                    <h4 className="text-base font-semibold text-gray-800 mb-3">Senior High School</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          School Name
                        </label>
                        <input
                          type="text"
                          placeholder="Enter Senior High School Name"
                          value={formData.seniorHighSchool}
                          onChange={(e) => handleFormDataChange('seniorHighSchool', e.target.value)}
                          className="w-full bg-gradient-to-r from-gray-50 to-white border-2 border-gray-200 rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          Date Completed
                        </label>
                        <CustomCalendar
                          value={formData.seniorHighDateCompleted}
                          onChange={(date) => handleFormDataChange('seniorHighDateCompleted', date)}
                          placeholder="Select Completion Date"
                        />
                      </div>
                    </div>
                  </div>

                  {/* High School */}
                  <div className="mb-4">
                    <h4 className="text-base font-semibold text-gray-800 mb-3">High School (NON K-12 PROGRAM)</h4>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          School Name
                        </label>
                        <input
                          type="text"
                          placeholder="Enter High School Name"
                          value={formData.highSchoolNonK12}
                          onChange={(e) => handleFormDataChange('highSchoolNonK12', e.target.value)}
                          className="w-full bg-gradient-to-r from-gray-50 to-white border-2 border-gray-200 rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                          Date Completed
                        </label>
                        <CustomCalendar
                          value={formData.highSchoolNonK12DateCompleted}
                          onChange={(date) => handleFormDataChange('highSchoolNonK12DateCompleted', date)}
                          placeholder="Select Completion Date"
                          position="above"
                        />
                      </div>
                    </div>
                  </div>

                  {/* College (If Applicable) */}
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        College (If Applicable)
                      </label>
                      <input
                        type="text"
                        placeholder="Enter College/University Name"
                        value={formData.college}
                        onChange={(e) => handleFormDataChange('college', e.target.value)}
                        className="w-full bg-gradient-to-r from-gray-50 to-white border-2 border-gray-200 rounded-2xl py-3 px-4 text-gray-800 focus:outline-none focus:border-[var(--dominant-red)] transition-all duration-300 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-gray-800 text-sm font-bold heading-bold mb-2">
                        Date Completed
                      </label>
                      <CustomCalendar
                        value={formData.collegeDateCompleted}
                        onChange={(date) => handleFormDataChange('collegeDateCompleted', date)}
                        placeholder="Select Completion Date"
                        position="above"
                      />
                    </div>
                  </div>
                </div>

                {/* Continue Button */}
                <div className="text-center pt-4">
                  <motion.button 
                    onClick={handleContinueToSubjectSetup}
                    className="bg-gradient-to-r from-[var(--dominant-red)] to-red-600 text-white px-8 py-3 rounded-2xl text-base font-bold heading-bold shadow-2xl hover:shadow-3xl flex items-center justify-center mx-auto group border-2 border-[var(--dominant-red)]"
                    whileHover={{ scale: 1.05, y: -2 }}
                    whileTap={{ scale: 0.98 }}
                  >
                    Continue to Subject Setup
                    <ArrowRight className="text-[var(--dominant-red)] ml-2 w-5 h-5 group-hover:translate-x-1 transition-transform" />
                  </motion.button>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* Step 3 - Subject Setup */}
        {currentStep === 3 && (
          <motion.div 
            className="max-w-7xl mx-auto"
            /* --- FIX 3 (The one you asked for): Replaced variants={itemVariants} with self-contained animation --- */
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div className="bg-white/90 backdrop-blur-sm rounded-3xl shadow-2xl border border-white/20 overflow-hidden">
              <div className="bg-linear-to-r from-[var(--dominant-red)] to-red-600 p-6 text-white">
                <h2 className="text-2xl font-bold heading-bold mb-2">Subject Setup</h2>
                <p className="text-red-100 text-sm">Select your subjects for enrollment</p>
              </div>

              <div className="p-6">
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Left Container - Available Subjects */}
                  <div className="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-2xl p-6 border border-blue-200">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-xl font-bold heading-bold text-gray-900">Available Subjects</h3>
                      <button
                        onClick={handleAddAllSubjects}
                        disabled={isLoadingSubjects || !availableSubjects[currentSemesterFilter] || (availableSubjects[currentSemesterFilter] || []).length === 0}
                        className={`px-4 py-2 rounded-xl font-semibold text-sm flex items-center transition-colors ${isLoadingSubjects || !availableSubjects[currentSemesterFilter] || (availableSubjects[currentSemesterFilter] || []).length === 0 ? 'bg-gray-300 text-gray-500 cursor-not-allowed' : 'bg-blue-500 text-white hover:bg-blue-600 shadow-lg'}`}
                      >
                        <BookOpen className="w-4 h-4 mr-2" />
                        Add All Subjects
                      </button>
                    </div>

                    {/* Semester Filter */}
                    <div className="mb-4">
                      <div className="flex space-x-2 flex-wrap">
                        {Object.keys(availableSubjects).length > 0 ? (
                          Object.keys(availableSubjects).map((semester) => (
                            <button
                              key={semester}
                              onClick={() => setCurrentSemesterFilter(semester)}
                              className={`px-4 py-2 rounded-xl font-semibold text-sm transition-all duration-300 mb-2 ${
                                currentSemesterFilter === semester
                                  ? 'bg-[var(--dominant-red)] text-white shadow-lg'
                                  : 'bg-white text-gray-700 hover:bg-gray-100'
                              }`}
                            >
                              {semester}
                            </button>
                          ))
                        ) : (
                          <div className="text-sm text-gray-500 italic">
                            No semesters available
                          </div>
                        )}
                      </div>
                    </div>

                    {/* Subjects List */}
                    <div className="space-y-3 max-h-96 overflow-y-auto">
                      {isLoadingSubjects ? (
                        <div className="flex justify-center items-center py-12">
                          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-[var(--dominant-red)]"></div>
                          <span className="ml-3 text-gray-600">Loading subjects...</span>
                        </div>
                      ) : subjectError ? (
                        <div className="text-center py-12">
                          <div className="text-red-500 mb-4">
                            <BookOpen className="w-12 h-12 mx-auto mb-2" />
                            <h3 className="text-lg font-semibold">Error Loading Subjects</h3>
                            <p className="text-sm">{subjectError}</p>
                          </div>
                          <button
                            onClick={() => fetchSubjectsByCourse(formData.courseId)}
                            className="bg-[var(--dominant-red)] text-white px-4 py-2 rounded-lg hover:bg-red-600 transition-colors"
                          >
                            Try Again
                          </button>
                        </div>
                      ) : (availableSubjects[currentSemesterFilter] || []).length === 0 ? (
                        <div className="text-center py-12">
                          <BookOpen className="w-12 h-12 text-gray-400 mx-auto mb-4" />
                          <h3 className="text-lg font-semibold text-gray-900 mb-2">No subjects found</h3>
                          <p className="text-gray-600">
                            No subjects are available for this semester.
                          </p>
                        </div>
                      ) : (availableSubjects[currentSemesterFilter] || []).map((subject) => (
                        <motion.div
                          key={subject.id}
                          className="bg-white rounded-xl p-4 shadow-md border border-gray-200 hover:shadow-lg transition-all duration-300"
                          whileHover={{ y: -2 }}
                        >
                          <div className="flex items-center justify-between">
                            <div className="flex-1">
                              <div className="flex items-center mb-2">
                                <span className="bg-blue-100 text-blue-800 px-2 py-1 rounded-lg text-xs font-bold mr-2">
                                  {subject.code}
                                </span>
                                <span className="bg-green-100 text-green-800 px-2 py-1 rounded-lg text-xs font-bold">
                                  {subject.units} units
                                </span>
                              </div>
                              <h4 className="font-semibold text-gray-900 text-sm mb-1">{subject.name}</h4>
                              <p className="text-xs text-gray-600">
                                Prerequisite: {subject.prerequisite}
                              </p>
                            </div>
                            <button
                              onClick={() => handleAddSubject(subject)}
                              disabled={selectedSubjects.some(s => s.id === subject.id)}
                              className={`ml-4 px-3 py-2 rounded-lg font-semibold text-sm transition-all duration-300 ${
                                selectedSubjects.some(s => s.id === subject.id)
                                  ? 'bg-gray-200 text-gray-500 cursor-not-allowed'
                                  : 'bg-[var(--dominant-red)] text-white hover:bg-red-600 shadow-lg hover:shadow-xl'
                              }`}
                            >
                              {selectedSubjects.some(s => s.id === subject.id) ? 'Added' : 'Add'}
                            </button>
                          </div>
                        </motion.div>
                      ))}
                    </div>
                  </div>

                  {/* Right Container - Selected Subjects */}
                  <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-2xl p-6 border border-green-200">
                    <div className="flex items-center justify-between mb-4">
                      <h3 className="text-xl font-bold heading-bold text-gray-900">Selected Subjects</h3>
                      <div className="bg-green-100 text-green-800 px-3 py-1 rounded-lg text-sm font-bold">
                        Total: {getTotalUnits()} units
                      </div>
                    </div>

                    {selectedSubjects.length === 0 ? (
                      <div className="text-center py-12">
                        <BookOpen className="w-16 h-16 text-gray-400 mx-auto mb-4" />
                        <p className="text-gray-500 text-lg font-semibold">No subjects selected</p>
                        <p className="text-gray-400 text-sm">Add subjects from the left panel</p>
                      </div>
                    ) : (
                      <div className="space-y-3 max-h-96 overflow-y-auto">
                        {selectedSubjects.map((subject) => (
                          <motion.div
                            key={subject.id}
                            className="bg-white rounded-xl p-4 shadow-md border border-gray-200 hover:shadow-lg transition-all duration-300"
                            whileHover={{ y: -2 }}
                            initial={{ opacity: 0, x: 20 }}
                            animate={{ opacity: 1, x: 0 }}
                            exit={{ opacity: 0, x: -20 }}
                          >
                            <div className="flex items-center justify-between">
                              <div className="flex-1">
                                <div className="flex items-center mb-2">
                                  <span className="bg-green-100 text-green-800 px-2 py-1 rounded-lg text-xs font-bold mr-2">
                                    {subject.code}
                                  </span>
                                  <span className="bg-blue-100 text-blue-800 px-2 py-1 rounded-lg text-xs font-bold">
                                    {subject.units} units
                                  </span>
                                </div>
                                <h4 className="font-semibold text-gray-900 text-sm mb-1">{subject.name}</h4>
                                <p className="text-xs text-gray-600">
                                  Prerequisite: {subject.prerequisite}
                                </p>
                              </div>
                              <button
                                onClick={() => handleRemoveSubject(subject.id)}
                                className="ml-4 px-3 py-2 rounded-lg font-semibold text-sm bg-red-500 text-white hover:bg-red-600 transition-all duration-300 shadow-lg hover:shadow-xl"
                              >
                                Remove
                              </button>
                            </div>
                          </motion.div>
                        ))}
                      </div>
                    )}

                    {/* Continue Button */}
                    {selectedSubjects.length > 0 && (
                      <div className="mt-6 text-center">
                        <motion.button 
                          onClick={handleContinueToReview}
                          className="border-2 border-[var(--dominant-red)] bg-linear-to-r from-red-800 to-red-600 text-white px-8 py-3 rounded-2xl text-base font-bold heading-bold shadow-2xl hover:shadow-3xl transition-all duration-300 flex items-center justify-center mx-auto group"
                          whileHover={{ scale: 1.05, y: -2 }}
                          whileTap={{ scale: 0.98 }}
                        >
                          Continue to Review
                          <ArrowRight className="ml-2 w-5 h-5 group-hover:translate-x-1 transition-transform" />
                        </motion.button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        )}

        {/* Step 4 - Credential Review */}
        {currentStep === 4 && (
          <motion.div 
            className="max-w-6xl mx-auto"
            /* --- FIX 4: Replaced variants={itemVariants} with self-contained animation --- */
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5 }}
          >
            <div className="bg-background/90 backdrop-blur-sm rounded-3xl shadow-2xl border-border/20 overflow-hidden">
              <div className="bg-gradient-to-r from-[var(--dominant-red)] to-red-600 p-6 text-white">
                <h2 className="text-2xl font-bold heading-bold mb-2">Review Your Information</h2>
                <p className="text-red-100 text-sm">Please review all your information before submitting your enrollment</p>
              </div>

              <div className="p-6 space-y-6">
                {/* Enrollment Type & Course */}
                <div className="bg-muted rounded-2xl p-6 border border-border">
                  <h3 className="text-lg font-bold heading-bold text-gray-900 mb-3 flex items-center">
                    <GraduationCap className="w-5 h-5 mr-2 text-[var(--dominant-red)]" />
                    Enrollment Details
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Department/Course</label>
                      <p className="text-base font-semibold text-gray-900">{department || 'Not selected'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Enrollment Type</label>
                      <p className="text-base font-semibold text-gray-900">{enrollmentType || 'NEW'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                    <label className="text-xs font-bold text-gray-600">Scholarship</label>
                    <p className="text-base font-semibold text-blue-600">
                      {formData.scholarship || 'None'}
                    </p>
                  </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">School Year</label>
                      <p className="text-base font-semibold text-gray-900">{formData.schoolYear || 'Not selected'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Semester</label>
                      <p className="text-base font-semibold text-gray-900">{formData.semester || 'Not selected'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                    <label className="text-xs font-bold text-gray-600">Section:</label>
                    <p className="text-base font-semibold text-gray-900">
                      {formData.section_id 
                        ? sections.find(s => s.id === formData.section_id)?.name 
                        : "Not Selected"}
                    </p>
                  </div>
                  </div>
                </div>

                {/* Personal Information */}
                <div className="bg-gradient-to-br from-green-50 to-emerald-50 rounded-2xl p-4 border border-green-200">
                  <h3 className="text-lg font-bold heading-bold text-gray-900 mb-3 flex items-center">
                    <Users className="w-5 h-5 mr-2 text-[var(--dominant-red)]" />
                    Personal Information
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Full Name</label>
                      <p className="text-base font-semibold text-gray-900">
                        {`${formData.firstName || ''} ${formData.middleName || ''} ${formData.lastName || ''}`.trim() || 'Not provided'}
                      </p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Gender</label>
                      <p className="text-base font-semibold text-gray-900">{formData.gender || 'Not selected'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Birth Date</label>
                      <p className="text-base font-semibold text-gray-900">{formData.birthDate || 'Not selected'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Birth Place</label>
                      <p className="text-base font-semibold text-gray-900">{formData.birthPlace || 'Not provided'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Nationality</label>
                      <p className="text-base font-semibold text-gray-900">{formData.nationality || 'Not provided'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Civil Status</label>
                      <p className="text-base font-semibold text-gray-900">{formData.civilStatus || 'Not provided'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm col-span-full">
                      <label className="text-xs font-bold text-gray-600">Address</label>
                      <p className="text-base font-semibold text-gray-900">{formData.address || 'Not provided'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Contact Number</label>
                      <p className="text-base font-semibold text-gray-900">{formData.contactNumber || 'Not provided'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Email Address</label>
                      <p className="text-base font-semibold text-gray-900">{formData.emailAddress || 'Not provided'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                    <label className="text-xs font-bold text-gray-600">Facebook Account</label>
                    <p className="text-base font-semibold text-gray-900">{formData.fbAcc || 'Not provided'}</p>
                  </div>
                  <div className="bg-white rounded-xl p-3 shadow-sm col-span-full">
                    <label className="text-xs font-bold text-gray-600">FB Description</label>
                    <p className="text-base font-semibold text-gray-900">{formData.fbDescription || 'Not provided'}</p>
                  </div>
                  </div>
                </div>

                {/* Parent Information */}
                <div className="bg-gradient-to-br from-purple-50 to-violet-50 rounded-2xl p-4 border border-purple-200">
                  <h3 className="text-lg font-bold heading-bold text-gray-900 mb-3 flex items-center">
                    <Users className="w-5 h-5 mr-2 text-[var(--dominant-red)]" />
                    Parent Information
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Father's Name</label>
                      <p className="text-base font-semibold text-gray-900">{formData.fatherName || 'Not provided'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Father's Occupation</label>
                      <p className="text-base font-semibold text-gray-900">{formData.fatherOccupation || 'Not provided'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Father's Contact</label>
                      <p className="text-base font-semibold text-gray-900">{formData.fatherContactNumber || 'Not provided'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Mother's Name</label>
                      <p className="text-base font-semibold text-gray-900">{formData.motherName || 'Not provided'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Mother's Occupation</label>
                      <p className="text-base font-semibold text-gray-900">{formData.motherOccupation || 'Not provided'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Mother's Contact</label>
                      <p className="text-base font-semibold text-gray-900">{formData.motherContactNumber || 'Not provided'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm col-span-full">
                      <label className="text-xs font-bold text-gray-600">Parents' Address</label>
                      <p className="text-base font-semibold text-gray-900">{formData.parentsAddress || 'Not provided'}</p>
                    </div>
                  </div>
                </div>

                {/* Emergency Contact */}
                <div className="bg-gradient-to-br from-red-50 to-pink-50 rounded-2xl p-4 border border-red-200">
                  <h3 className="text-lg font-bold heading-bold text-gray-900 mb-3 flex items-center">
                    <MapPin className="w-5 h-5 mr-2 text-[var(--dominant-red)]" />
                    Emergency Contact
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Full Name</label>
                      <p className="text-base font-semibold text-gray-900">{formData.emergencyContactName || 'Not provided'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Contact Number</label>
                      <p className="text-base font-semibold text-gray-900">{formData.emergencyContactNumber || 'Not provided'}</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm col-span-full">
                      <label className="text-xs font-bold text-gray-600">Address</label>
                      <p className="text-base font-semibold text-gray-900">{formData.emergencyContactAddress || 'Not provided'}</p>
                    </div>
                  </div>
                </div>

                {/* Educational Background */}
                <div className="bg-gradient-to-br from-orange-50 to-amber-50 rounded-2xl p-4 border border-orange-200">
                  <h3 className="text-lg font-bold heading-bold text-gray-900 mb-3 flex items-center">
                    <BookOpen className="w-5 h-5 mr-2 text-[var(--dominant-red)]" />
                    Educational Background
                  </h3>
                  <div className="space-y-3">
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Elementary</label>
                      <p className="text-base font-semibold text-gray-900">{formData.elementary || 'Not provided'} ({formData.elementaryDateCompleted || 'N/A'})</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Junior High School</label>
                      <p className="text-base font-semibold text-gray-900">{formData.juniorHighSchool || 'Not provided'} ({formData.juniorHighDateCompleted || 'N/A'})</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Senior High School</label>
                      <p className="text-base font-semibold text-gray-900">{formData.seniorHighSchool || 'Not provided'} ({formData.seniorHighDateCompleted || 'N/A'})</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">High School (Non K-12)</label>
                      <p className="text-base font-semibold text-gray-900">{formData.highSchoolNonK12 || 'Not provided'} ({formData.highSchoolNonK12DateCompleted || 'N/A'})</p>
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">College</label>
                      <p className="text-base font-semibold text-gray-900">{formData.college || 'Not provided'} ({formData.collegeDateCompleted || 'N/A'})</p>
                    </div>
                  </div>
                </div>

                {/* Identification Documents */}
                <div className="bg-gradient-to-br from-blue-50 to-indigo-50 rounded-2xl p-4 border border-blue-200 mt-4">
                  <h3 className="text-lg font-bold heading-bold text-gray-900 mb-3 flex items-center">
                    <FileSignature className="w-5 h-5 mr-2 text-[var(--dominant-red)]" />
                    Identification Documents
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">ID Photo</label>
                      {formData.idPhoto ? (
                        <div className="mt-2">
                          <img 
                            src={URL.createObjectURL(formData.idPhoto)} 
                            alt="ID Preview" 
                            className="w-32 h-32 object-cover rounded-lg shadow-md mx-auto" 
                          />
                        </div>
                      ) : (
                        <p className="text-base font-semibold text-gray-900 mt-2">Not uploaded</p>
                      )}
                    </div>
                    <div className="bg-white rounded-xl p-3 shadow-sm">
                      <label className="text-xs font-bold text-gray-600">Signature</label>
                      {formData.signature ? (
                        <div className="mt-2">
                          <img 
                            src={URL.createObjectURL(formData.signature)} 
                            alt="Signature Preview" 
                            className="w-32 h-32 object-contain rounded-lg shadow-md mx-auto bg-white" 
                          />
                        </div>
                      ) : (
                        <p className="text-base font-semibold text-gray-900 mt-2">Not uploaded</p>
                      )}
                    </div>
                  </div>
                </div>

                {/* Selected Subjects */}
                <div className="bg-gradient-to-br from-purple-50 to-violet-50 rounded-2xl p-4 border border-purple-200">
                  <h3 className="text-lg font-bold heading-bold text-gray-900 mb-3 flex items-center">
                    <BookOpen className="w-5 h-5 mr-2 text-[var(--dominant-red)]" />
                    Selected Subjects ({getTotalUnits()} total units)
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                    {selectedSubjects.map((subject) => (
                      <div key={subject.id} className="bg-white rounded-xl p-3 shadow-sm">
                        <div className="flex items-center justify-between mb-1">
                          <span className="bg-purple-100 text-purple-800 px-1.5 py-0.5 rounded-md text-xs font-bold">
                            {subject.code}
                          </span>
                          <span className="bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded-md text-xs font-bold">
                            {subject.units} units
                          </span>
                        </div>
                        <h4 className="font-semibold text-gray-900 text-sm">{subject.name}</h4>
                        <p className="text-xs text-gray-600">Prerequisite: {subject.prerequisite}</p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Confirmation Section */}
                <div className="bg-gradient-to-br from-amber-50 to-yellow-50 rounded-2xl p-6 border border-amber-200">
                  <div className="flex items-start space-x-4">
                    <div className="flex-shrink-0 mt-1">
                      <input
                        type="checkbox"
                        id="dataConfirmation"
                        checked={isDataConfirmed}
                        onChange={(e) => setIsDataConfirmed(e.target.checked)}
                        className="w-5 h-5 text-[var(--dominant-red)] bg-gray-100 border-gray-300 rounded focus:ring-[var(--dominant-red)] focus:ring-2"
                      />
                    </div>
                    <div className="flex-1">
                      <label htmlFor="dataConfirmation" className="text-gray-900 font-semibold cursor-pointer">
                        I confirm that all the information provided above is accurate and complete.
                      </label>
                      <p className="text-sm text-gray-600 mt-2">
                        Please review all your information carefully. Once submitted, changes may require additional processing time.
                        Make sure your contact information is correct as we will use it to communicate important updates about your enrollment.
                      </p>
                    </div>
                  </div>

                  {/* The acknowledgement. Only the short consent line sits on
                      the page — the full eight clauses open in a dialog, so
                      they do not bury the rest of the form. */}
                  <div className="flex items-start space-x-4 mt-5 pt-5 border-t border-amber-200">
                    <div className="flex-shrink-0 mt-1">
                      <input
                        type="checkbox"
                        id="acknowledgementConfirmation"
                        checked={isAcknowledged}
                        // Ticking it means reading it: an unticked box opens
                        // the dialog instead, and only reaching the end of
                        // that dialog can tick it. Unticking stays free.
                        onChange={() => {
                          if (isAcknowledged) setIsAcknowledged(false);
                          else setIsAcknowledgementOpen(true);
                        }}
                        className="w-5 h-5 text-[var(--dominant-red)] bg-gray-100 border-gray-300 rounded focus:ring-[var(--dominant-red)] focus:ring-2 cursor-pointer"
                      />
                    </div>
                    <div className="flex-1">
                      <label htmlFor="acknowledgementConfirmation" className="text-gray-900 font-semibold cursor-pointer">
                        I have read and understood the Student Enrollment Acknowledgment and Undertaking of
                        Vineyard College. I voluntarily confirm my understanding of and commitment to the
                        responsibilities, policies, rules, regulations, and procedures stated therein, subject
                        to applicable laws and due process requirements.
                      </label>
                      <button
                        type="button"
                        onClick={() => setIsAcknowledgementOpen(true)}
                        className="mt-2 inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--dominant-red)] underline underline-offset-2 hover:opacity-80 cursor-pointer"
                      >
                        <FileText className="w-4 h-4" />
                        Read the full Acknowledgment and Undertaking
                      </button>
                    </div>
                  </div>
                </div>

                {/* Submit Button */}
                <div className="text-center pt-4">
                  {(() => {
                    // Both boxes have to be ticked, so the enabled state is
                    // worked out once rather than repeated down the markup
                    const canSubmit = isDataConfirmed && isAcknowledged && !isSubmitting;

                    return (
                      <>
                        <motion.button
                          disabled={!canSubmit}
                          className={`px-8 py-3 rounded-2xl text-base font-bold heading-bold shadow-2xl transition-all duration-300 flex items-center justify-center mx-auto group ${
                            canSubmit
                              ? 'border-2 border-[var(--dominant-red)] bg-linear-to-r from-[var(--dominant-red)] to-red-600 text-white hover:shadow-3xl cursor-pointer'
                              : 'bg-gray-300 text-gray-500 cursor-not-allowed'
                          }`}
                          whileHover={canSubmit ? { scale: 1.05, y: -2 } : {}}
                          whileTap={canSubmit ? { scale: 0.98 } : {}}
                          onClick={handleSubmitEnrollment}
                        >
                          {isSubmitting ? (
                            <>
                              <span className="mr-2">Submitting</span>
                              <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white"></div>
                            </>
                          ) : (
                            <>
                              Submit Enrollment
                              <CheckCircle className={`ml-2 w-5 h-5 transition-transform ${
                                canSubmit ? 'group-hover:scale-110' : ''
                              }`} />
                            </>
                          )}
                        </motion.button>

                        {!isSubmitting && (!isDataConfirmed || !isAcknowledged) && (
                          <p className="text-sm text-gray-500 mt-2">
                            {!isDataConfirmed && !isAcknowledged
                              ? 'Please confirm your information and accept the acknowledgment to enable submission'
                              : !isDataConfirmed
                                ? 'Please confirm that your information is correct to enable submission'
                                : 'Please read and accept the Acknowledgment and Undertaking to enable submission'}
                          </p>
                        )}
                      </>
                    );
                  })()}
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </motion.div>

      {/* Department Modal */}
      <CourseChoicesModal
        isOpen={isCourseChoicesModalOpen}
        onClose={handleCloseCourseChoicesModal}
        onSelectCourse={handleDepartmentSelect}
      />
      
      {/* Enrollment Confirmation Modal */}
      <EnrollmentConfirmationModal
        isOpen={isConfirmationModalOpen}
        onClose={() => {
          setIsConfirmationModalOpen(false);
          // Only navigate back to landing page if enrollment was successful (no error)
          if (!submissionError) {
            onBack(); // Navigate back to landing page
          }
        }}
        enrollmentCode={enrollmentCode}
        isLoading={isSubmitting}
        error={submissionError}
      />
      
      {/* Validation Error Modal */}
      <ValidationErrorModal
        isOpen={showValidationErrorModal}
        onClose={() => setShowValidationErrorModal(false)}
        message={validationErrorMessage}
      />

      {/* The Acknowledgment and Undertaking, in full */}
      <AnimatePresence>
        {isAcknowledgementOpen && (
          <AcknowledgementModal
            onClose={() => setIsAcknowledgementOpen(false)}
            onAgree={() => {
              setIsAcknowledged(true);
              setIsAcknowledgementOpen(false);
            }}
          />
        )}
      </AnimatePresence>
    </div>
  );
};

export default EnrollmentPage;