import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { 
  Users, 
  Search, 
  Plus,
  BookOpen,
  GraduationCap,
  UserPlus,
  ChevronDown,
  MoreVertical,
  Edit,
  Trash2,
  FileText,
  User,
  Hash,
  Settings2,
  ContactRound,
  Calendar,
  MapPin,
  Download,
  Loader2,
  X,
  UserMinus,
  TriangleAlert,
} from 'lucide-react';
import { downloadCsv } from '@/lib/csv';
import { matchesScholarship, scholarshipLabel, scholarshipOptions } from '@/lib/scholarship';
import { enrollmentFlag, isEnrolled } from '@/lib/studentStatus';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Switch } from '@/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

// Component Imports
import SectionDetailsModal from '../modals/SectionDetailsModal';
import AddSectionModal from '../modals/AddSectionModal';
import AddStudentsToSectionModal from '../modals/AddStudentsToSectionModal';
import EditStudentModal from '../modals/EditStudentModal';
import ViewStudentFullDetailsModal from '../modals/ViewStudentFullDetailsModal';
import SuccessAlert from '../modals/SuccessAlert';
import LoadingSpinner from '../layout/LoadingSpinner';
import DeleteConfirmationModal from '../modals/DeleteConfirmationModal';
import { sectionAPI, enrollmentAPI, courseAPI, authAPI, sectionGapAPI } from '@/services/api';
import SectionGapsModal from '../modals/SectionGapsModal';
import { getProvinceNameSet } from '@/data/phLocations';
import { resolveTypedLocation, resolveTypedBarangay, isHomeCity, cityLabel } from '@/lib/addressResolver';
import StudentOriginChart from '../students/StudentOriginChart';


const getStatusBadgeVariant = (status) => {
    const s = status?.toLowerCase();
    if (s === 'enrolled') return 'bg-green-100 text-green-800 border-green-200';
    if (s === 'rejected') return 'bg-red-100 text-red-800 border-red-200';
    return 'bg-yellow-100 text-yellow-800 border-yellow-200'; 
};

const MotionDropdown = ({ value, onChange, options, placeholder }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [selectedOption, setSelectedOption] = useState(
    options.find(opt => opt.value === value) || { label: placeholder, value: '' }
  );

  useEffect(() => {
    setSelectedOption(options.find(opt => opt.value === value) || { label: placeholder, value: '' });
  }, [value, options, placeholder]);

  const handleSelect = (option) => {
    setSelectedOption(option);
    onChange(option.value);
    setIsOpen(false);
  };

  return (
    <div className="relative">
      <motion.button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        className="w-full px-4 py-2 text-left bg-white border border-gray-200 rounded-lg focus:border-(--dominant-red) focus:ring-2 focus:ring-(--dominant-red)/20 liquid-morph flex items-center justify-between min-w-[200px]"
        whileHover={{ scale: 1.02 }}
        whileTap={{ scale: 0.98 }}
      >
        <span className="text-gray-900 truncate pr-4">{selectedOption.label}</span>
        <motion.div animate={{ rotate: isOpen ? 180 : 0 }} transition={{ duration: 0.2 }}>
          <ChevronDown className="w-4 h-4 text-gray-500 shrink-0" />
        </motion.div>
      </motion.button>
      <AnimatePresence>
        {isOpen && (
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.95 }}
            transition={{ duration: 0.2, ease: [0.23, 1, 0.32, 1] }}
            className="absolute top-full left-0 right-0 mt-2 bg-white border border-gray-200 rounded-lg shadow-lg z-50 overflow-hidden max-h-60 overflow-y-auto"
          >
            {options.map((option, index) => (
              <motion.button
                key={option.value} type="button" onClick={() => handleSelect(option)}
                className="w-full px-4 py-3 text-left hover:bg-gray-50 transition-colors duration-200 border-b border-gray-100 last:border-b-0"
                initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.05 }} whileHover={{ backgroundColor: '#f9fafb', x: 4 }}
              >
                <span className="text-gray-900">{option.label}</span>
              </motion.button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

const Students = () => {
  const [activeView, setActiveView] = useState('sections');
  // Students taking a subject no section of theirs teaches
  const [gapsOpen, setGapsOpen] = useState(false);
  const [gapCount, setGapCount] = useState(0);
  const [loading, setLoading] = useState(true);

  const [sections, setSections] = useState([]);
  const [courses, setCourses] = useState([]);
  const [enrolledStudents, setEnrolledStudents] = useState([]);
  
  const [alert, setAlert] = useState({ isVisible: false, message: '', type: 'success' });

  const [selectedSection, setSelectedSection] = useState(null);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [isAddSectionModalOpen, setIsAddSectionModalOpen] = useState(false);
  const [isAddStudentsModalOpen, setIsAddStudentsModalOpen] = useState(false);
  const [isSectionLoading, setIsSectionLoading] = useState(false);
  const [selectedStudentId, setSelectedStudentId] = useState(null);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [isViewDetailsModalOpen, setIsViewDetailsModalOpen] = useState(false);

  const [editingSection, setEditingSection] = useState(null);
  const [deletingSection, setDeletingSection] = useState(null);
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const [searchTerm, setSearchTerm] = useState('');
  const [sectionCourseFilter, setSectionCourseFilter] = useState('all');
  
  const [studentCourseFilter, setStudentCourseFilter] = useState('all');
  const [studentSectionFilter, setStudentSectionFilter] = useState('all');
  const [studentYearFilter, setStudentYearFilter] = useState('all');
  const [studentSchoolYearFilter, setStudentSchoolYearFilter] = useState('all');
  const [studentSemesterFilter, setStudentSemesterFilter] = useState('all');
  const [studentReferralFilter, setStudentReferralFilter] = useState('all');
  const [studentTypeFilter, setStudentTypeFilter] = useState('all');
  const [studentGenderFilter, setStudentGenderFilter] = useState('all');
  const [studentScholarshipFilter, setStudentScholarshipFilter] = useState('all');
  const currentUser = authAPI.getUserData();

  // Added States for Assigning Single Student
  const [isAssignSectionModalOpen, setIsAssignSectionModalOpen] = useState(false);
  const [studentToAssign, setStudentToAssign] = useState(null);

  const handleAssignSectionClick = (student) => {
    setStudentToAssign(student);
    setIsAssignSectionModalOpen(true);
  };

  const showAlert = (message, type = 'success') => {
    setAlert({ isVisible: true, message, type });
  };

  const fetchData = useCallback(async () => {
    try {
      setLoading(true); 
      const [sectionsRes, coursesRes, studentsRes] = await Promise.all([
        sectionAPI.getAll(),
        courseAPI.getAll(),
        enrollmentAPI.getEnrolledStudents(),
      ]);
      
      setSections(sectionsRes.data || []);
      setCourses(coursesRes.data || []);
      setEnrolledStudents(studentsRes.data || []);
    } catch (error) {
      showAlert('Failed to load data. Please try again.', 'error');
    } finally {
      setLoading(false);
    }
  }, []);

  /**
   * The badge on the Section Check button. Kept off the main load: it is one
   * more query and the page must not wait on it to render.
   */
  const refreshGapCount = useCallback(async () => {
    try {
      const res = await sectionGapAPI.getAll();
      if (res?.success) setGapCount(res.total_gaps || 0);
    } catch {
      setGapCount(0);
    }
  }, []);

  useEffect(() => { refreshGapCount(); }, [refreshGapCount]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleSectionSubmit = async (sectionData) => {
    setIsSubmitting(true);
    try {
      if (editingSection) {
        const response = await sectionAPI.update(editingSection.id, { name: sectionData.name, course_id: sectionData.course.id });
        if (response.success) {
          setSections(prev => prev.map(s => s.id === editingSection.id ? response.data : s));
          showAlert('Section updated successfully!');
          setIsAddSectionModalOpen(false);
          setEditingSection(null);
        } else {
          showAlert(response.message || 'Failed to update section.', 'error');
        }
      } else {
        const response = await sectionAPI.create({ name: sectionData.name, course_id: sectionData.course.id });
        if (response.success) {
          setSections(prev => [response.data, ...prev]);
          showAlert('Section added successfully!');
          setIsAddSectionModalOpen(false);
        } else {
          showAlert(response.message || 'Failed to add section.', 'error');
        }
      }
    } catch (error) {
      showAlert('An error occurred while saving the section.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };
  
  // Handler to confirm and execute deletion
  const handleConfirmDeleteSection = async () => {
    if (!deletingSection) return;
    setIsSubmitting(true);
    try {
      const response = await sectionAPI.delete(deletingSection.id);
      if (response.success) {
        setSections(prev => prev.filter(s => s.id !== deletingSection.id));
        showAlert('Section deleted successfully.');
        setIsDeleteModalOpen(false);
        setDeletingSection(null);
      } else {
        showAlert(response.message || 'Failed to delete section.', 'error');
      }
    } catch (error) {
      showAlert('An error occurred while deleting the section.', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };
  
  const handleToggleSectionFull = async (section) => {
    try {
      const response = await sectionAPI.toggleFull(section.id);
      if (response.success) {
        setSections(prev => prev.map(s => (s.id === section.id ? response.data : s)));
        showAlert(`Section "${section.name}" is now ${response.data.is_full ? 'FULL' : 'available'}.`);
      } else {
        showAlert(response.message || 'Failed to update section.', 'error');
      }
    } catch (error) {
      showAlert('Failed to update section status.', 'error');
    }
  };

  // Click Handlers for Modals
  const handleAddSectionClick = () => {
    setEditingSection(null);
    setIsAddSectionModalOpen(true);
  };
  
  const handleEditSectionClick = (section) => {
    setEditingSection(section);
    setIsAddSectionModalOpen(true);
  };

  const handleDeleteSectionClick = (section) => {
    setDeletingSection(section);
    setIsDeleteModalOpen(true);
  };

  const handleRemoveStudentFromSection = async (sectionId, studentId) => {
    try {
      const response = await sectionAPI.removeStudent(sectionId, studentId);
      if (response.success) {
        const updatedSectionData = response.data;
        setSections(prevSections => 
          prevSections.map(s => (s.id === sectionId ? updatedSectionData : s))
        );
        if (selectedSection && selectedSection.id === sectionId) {
          setSelectedSection(updatedSectionData);
        }
        showAlert('Student removed successfully.');
      } else {
        throw new Error(response.message || 'API call was not successful');
      }
    } catch (error) {
      console.error("Failed to remove student from section:", error);
      showAlert(error.message || 'Failed to remove student. Please try again.', 'error');
      throw error;
    }
  };

  const handleRemoveStudentsFromSection = async (sectionId, studentIds) => {
    try {
      const response = await sectionAPI.removeStudents(sectionId, studentIds);
      if (response.success) {
        const updatedSectionData = response.data;
        setSections(prevSections =>
          prevSections.map(s => (s.id === sectionId ? updatedSectionData : s))
        );
        if (selectedSection && selectedSection.id === sectionId) {
          setSelectedSection(updatedSectionData);
        }
        showAlert(response.message || 'Students removed successfully.');
      } else {
        throw new Error(response.message || 'API call was not successful');
      }
    } catch (error) {
      console.error("Failed to remove students from section:", error);
      showAlert(error.message || 'Failed to remove students. Please try again.', 'error');
      throw error;
    }
  };

  /**
   * Takes students out of whatever section they are sitting in, from the
   * student list rather than from inside one section's details.
   *
   * Grouped by section because removal is a per-section endpoint and a
   * selection easily spans several. Students already unassigned are skipped
   * rather than sent, so a mixed selection is not an error.
   *
   * Both lists are refreshed afterwards: `sections` drives the section cards
   * and their counts, `enrolledStudents` drives the badge on every row.
   */
  const handleRemoveFromSection = async (studentsToClear) => {
    const bySection = studentsToClear.reduce((map, student) => {
      if (!student.sectionId) return map;
      const key = String(student.sectionId);
      map[key] = [...(map[key] ?? []), student.id];
      return map;
    }, {});

    const sectionIds = Object.keys(bySection);
    if (sectionIds.length === 0) {
      showAlert('None of those students are in a section.', 'error');
      return;
    }

    try {
      let removed = 0;

      for (const sectionId of sectionIds) {
        const response = await sectionAPI.removeStudents(Number(sectionId), bySection[sectionId]);
        if (!response.success) {
          throw new Error(response.message || 'Failed to remove from the section.');
        }
        removed += bySection[sectionId].length;
        setSections(prev => prev.map(s => (s.id === Number(sectionId) ? response.data : s)));
      }

      const studentsRes = await enrollmentAPI.getEnrolledStudents();
      setEnrolledStudents(studentsRes.data || []);

      showAlert(
        `${removed} student${removed === 1 ? '' : 's'} removed from `
        + `${sectionIds.length === 1 ? 'their section' : `${sectionIds.length} sections`}.`
      );
    } catch (error) {
      console.error('Failed to remove students from their section:', error);
      showAlert(error.message || 'Failed to remove them from the section.', 'error');
    }
  };

  const handleAddStudentsToSection = async (sectionId, studentIds) => {
    try {
      const response = await sectionAPI.addStudents(sectionId, studentIds);
      if (response.success) {
        const updatedSection = response.data;
        setSections(prev => prev.map(s => s.id === sectionId ? updatedSection : s));
        setSelectedSection(updatedSection);
        
        // Refresh student list to update UI badges
        const studentsRes = await enrollmentAPI.getEnrolledStudents();
        setEnrolledStudents(studentsRes.data || []);
        
        showAlert('Student assigned successfully!');
        setIsAddStudentsModalOpen(false); 
        setIsAssignSectionModalOpen(false);
      } else {
        showAlert(response.message || 'Failed to add students.', 'error');
      }
    } catch (error) {
      showAlert('An error occurred while adding students.', 'error');
    }
  };

  const handleSectionClick = async (section) => {
    setSelectedSection(section);
    setIsDetailsModalOpen(true);
    setIsSectionLoading(true);
    try {
      const response = await sectionAPI.getById(section.id);
      setSelectedSection(response.data.success ? response.data.data : section);
    } catch (error) {
      setIsDetailsModalOpen(false);
    } finally {
      setIsSectionLoading(false);
    }
  };

  const handleEditStudent = (studentId) => {
    setSelectedStudentId(studentId);
    setIsEditModalOpen(true);
  };
  
  const handleViewStudentDetails = (studentId) => {
    setSelectedStudentId(studentId);
    setIsViewDetailsModalOpen(true);
  };

  const handleUpdateSuccess = () => {
    fetchData(); 
  };
  
  const filteredSections = useMemo(() => sections.filter(section => {
    const courseName = section.course?.course_name || '';
    const matchesSearch = section.name.toLowerCase().includes(searchTerm.toLowerCase()) || courseName.toLowerCase().includes(searchTerm.toLowerCase());
    const matchesFilter = sectionCourseFilter === 'all' || section.course_id.toString() === sectionCourseFilter;
    return matchesSearch && matchesFilter;
  }), [sections, searchTerm, sectionCourseFilter]);
  
  const schoolYearOptions = useMemo(() => {
    const years = [...new Set(enrolledStudents.map(s => s.school_year).filter(Boolean))].sort().reverse();
    return [{ label: 'All School Years', value: 'all' }, ...years.map(y => ({ label: y, value: y }))];
  }, [enrolledStudents]);

  const semesterOptions = [
    { label: 'All Semesters', value: 'all' },
    { label: '1st Semester', value: '1st Semester' },
    { label: '2nd Semester', value: '2nd Semester' },
    { label: 'Summer', value: 'Summer' },
  ];

  const filteredStudents = useMemo(() => enrolledStudents.filter(student => {
    const matchesSearch = student.name.toLowerCase().includes(searchTerm.toLowerCase()) || 
    student.academic_status.toLowerCase().includes(searchTerm.toLowerCase()) ||
    (student.student_id_number && student.student_id_number.toLowerCase().includes(searchTerm.toLowerCase()));
    const courseMatch = studentCourseFilter === 'all' || student.courseId?.toString() === studentCourseFilter;
    const sectionMatch = studentSectionFilter === 'all' || 
                              (studentSectionFilter === 'unassigned' && !student.sectionId) || 
                              (student.sectionId?.toString() === studentSectionFilter);
    const yearMatch = studentYearFilter === 'all' || student.year === studentYearFilter;
    const schoolYearMatch = studentSchoolYearFilter === 'all' || student.school_year === studentSchoolYearFilter;
    const semesterMatch = studentSemesterFilter === 'all' || student.semester === studentSemesterFilter;
    const referralMatch = studentReferralFilter === 'all' || (student.referral_source || '') === studentReferralFilter;
    const type = (student.enrollment_type || '').toLowerCase();
    const typeMatch = studentTypeFilter === 'all' || (studentTypeFilter === 'new' ? type === 'new' : type !== 'new');
    const genderMatch = studentGenderFilter === 'all' || (student.gender || '').toLowerCase() === studentGenderFilter;
    const scholarshipMatch = matchesScholarship(student, studentScholarshipFilter);
    return matchesSearch && courseMatch && sectionMatch && yearMatch && schoolYearMatch && semesterMatch && referralMatch && typeMatch && genderMatch && scholarshipMatch;
  }), [enrolledStudents, searchTerm, studentCourseFilter, studentSectionFilter, studentYearFilter, studentSchoolYearFilter, studentSemesterFilter, studentReferralFilter, studentTypeFilter, studentGenderFilter, studentScholarshipFilter]);

  const scholarshipFilterOptions = useMemo(() => scholarshipOptions(enrolledStudents), [enrolledStudents]);

  /**
   * The card is headed "Enrolled Students", so it counts students who are
   * enrolled.
   *
   * Applications still pending and ones that were rejected sit in this same
   * list — they have to, the registrar needs to find them — but counting them
   * as enrolled is what made this page report 550 for the term while the
   * cashier's payment report, which does ask the question, counted 546.
   */
  const enrolledCount = useMemo(
    () => (activeView === 'students' ? filteredStudents : enrolledStudents).filter(isEnrolled).length,
    [activeView, filteredStudents, enrolledStudents]
  );

  const stats = useMemo(() => [
    { title: 'Total Sections', value: sections.length.toString(), icon: BookOpen, color: 'text-blue-600', bgColor: 'bg-blue-50' },
    { title: 'Enrolled Students', value: enrolledCount.toString(), icon: Users, color: 'text-green-600', bgColor: 'bg-green-50' },
    { title: 'Total Courses', value: courses.length.toString(), icon: GraduationCap, color: 'text-[var(--dominant-red)]', bgColor: 'bg-red-50' },
    { title: 'Empty Sections', value: sections.filter(s => s.students_count === 0).length.toString(), icon: UserPlus, color: 'text-purple-600', bgColor: 'bg-purple-50' }
  ], [sections, courses, enrolledCount]);
  
  const containerVariants = { hidden: { opacity: 0 }, visible: { opacity: 1, transition: { staggerChildren: 0.1 } } };
  const itemVariants = { hidden: { y: 20, opacity: 0 }, visible: { y: 0, opacity: 1 } };
  const pageVariants = { initial: { opacity: 0, y: 20 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -20 } };

  if (loading) return <div className="flex justify-center items-center h-full"><LoadingSpinner size="lg" color="red" /></div>;

  return (
    <motion.div className="p-6 space-y-6 max-w-7xl mx-auto" variants={containerVariants} initial="hidden" animate="visible">
      <SuccessAlert isVisible={alert.isVisible} message={alert.message} type={alert.type} onClose={() => setAlert({ ...alert, isVisible: false })} />
      
      <motion.div variants={itemVariants}>
        <div className="gradient-soft rounded-2xl p-8 border border-gray-100">
          <div className="flex items-center justify-between">
            <div>
              <h1 className="text-3xl font-bold heading-bold text-gray-900 flex items-center"><BookOpen className="w-8 h-8 text-(--dominant-red) mr-3" />Students & Sections</h1>
              <p className="text-gray-600">Manage student sections and view enrollment lists.</p>
            </div>
            <div className="flex items-center space-x-2">
              <div className="relative bg-gray-100 rounded-2xl p-1 inline-flex">
                  {[
                    { key: 'sections', icon: ContactRound, title: 'Sections' },
                    { key: 'students', icon: Users, title: 'Students' },
                    { key: 'address', icon: MapPin, title: 'New students by address' },
                  ].map(({ key, icon: Icon, title }) => (
                    <button
                      key={key}
                      onClick={() => setActiveView(key)}
                      title={title}
                      className="relative z-10 p-3 rounded-xl"
                    >
                      {activeView === key && (
                        <motion.div
                          layoutId="studentsViewPill"
                          className="absolute inset-0 bg-white rounded-xl shadow-md"
                          transition={{ type: 'spring', stiffness: 300, damping: 30 }}
                        />
                      )}
                      <Icon className={`relative z-10 w-5 h-5 ${activeView === key ? 'text-(--dominant-red)' : 'text-gray-600'}`} />
                    </button>
                  ))}
              </div>
              {/* Irregular students enrolled in a subject no section of
                  theirs teaches — they are sitting in a class whose list
                  does not have them. */}
              <Button
                variant="outline"
                onClick={() => setGapsOpen(true)}
                className="relative bg-white border-gray-200 hover:bg-amber-50 hover:text-amber-900 hover:border-amber-300 cursor-pointer"
                title="Students missing from a section"
              >
                <TriangleAlert className={`w-4 h-4 mr-2 ${gapCount > 0 ? 'text-amber-500' : 'text-gray-400'}`} />
                Section Check
                {gapCount > 0 && (
                  <span className="ml-2 px-1.5 py-0.5 rounded-full bg-amber-500 text-white text-xs font-bold tabular-nums">
                    {gapCount}
                  </span>
                )}
              </Button>
              <Button className="gradient-primary text-white" onClick={handleAddSectionClick}><Plus className="w-4 h-4 mr-2" />Add Section</Button>
            </div>
          </div>
        </div>
      </motion.div>

      <motion.div variants={itemVariants} className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {stats.map(stat => {
          const Icon = stat.icon;
          return <Card key={stat.title}><CardContent className="p-6 flex items-center justify-between"><div className="space-y-1"><p className="text-sm font-medium text-gray-600">{stat.title}</p><p className="text-2xl font-bold heading-bold text-gray-900">{stat.value}</p></div><div className={`p-3 rounded-xl ${stat.bgColor}`}><Icon className={`w-6 h-6 ${stat.color}`} /></div></CardContent></Card>;
        })}
      </motion.div>

      <AnimatePresence mode="wait">
        <motion.div key={activeView} variants={pageVariants} initial="initial" animate="animate" exit="exit">
          {activeView === 'address'
            ? <AddressPage students={enrolledStudents} schoolYearOptions={schoolYearOptions} courses={courses} />
            : activeView === 'sections'
            ? <SectionPage
                sections={filteredSections} courses={courses} searchTerm={searchTerm} setSearchTerm={setSearchTerm}
                courseFilter={sectionCourseFilter} setCourseFilter={setSectionCourseFilter} onSectionClick={handleSectionClick}
                onAddSectionClick={handleAddSectionClick} onEditClick={handleEditSectionClick} onDeleteClick={handleDeleteSectionClick}
                onToggleFull={handleToggleSectionFull}
              />
            : <StudentPage
                students={filteredStudents} sections={sections} courses={courses} 
                searchTerm={searchTerm} setSearchTerm={setSearchTerm} 
                courseFilter={studentCourseFilter} setCourseFilter={setStudentCourseFilter}
                sectionFilter={studentSectionFilter} setSectionFilter={setStudentSectionFilter}
                yearFilter={studentYearFilter} setYearFilter={setStudentYearFilter}
                schoolYearFilter={studentSchoolYearFilter} setSchoolYearFilter={setStudentSchoolYearFilter}
                semesterFilter={studentSemesterFilter} setSemesterFilter={setStudentSemesterFilter}
                referralFilter={studentReferralFilter} setReferralFilter={setStudentReferralFilter}
                typeFilter={studentTypeFilter} setTypeFilter={setStudentTypeFilter}
                genderFilter={studentGenderFilter} setGenderFilter={setStudentGenderFilter}
                scholarshipFilter={studentScholarshipFilter} setScholarshipFilter={setStudentScholarshipFilter}
                scholarshipOptions={scholarshipFilterOptions}
                onNotify={showAlert}
                schoolYearOptions={schoolYearOptions}
                semesterOptions={semesterOptions}
                onEditStudent={handleEditStudent}
                onViewStudentDetails={handleViewStudentDetails}
                onAssignSection={handleAddStudentsToSection}
                onRemoveSection={handleRemoveFromSection}
                currentUser={currentUser}
              />
          }
        </motion.div>
      </AnimatePresence>

      <SectionDetailsModal isOpen={isDetailsModalOpen} onClose={() => setIsDetailsModalOpen(false)} section={selectedSection} isLoading={isSectionLoading} onOpenAddStudents={() => setIsAddStudentsModalOpen(true)} onStudentRemoved={handleRemoveStudentFromSection} onStudentsRemoved={handleRemoveStudentsFromSection} />
      <AddSectionModal isOpen={isAddSectionModalOpen} onClose={() => { setIsAddSectionModalOpen(false); setEditingSection(null); }} onSubmit={handleSectionSubmit} courses={courses} sectionToEdit={editingSection} />
      <AddStudentsToSectionModal isOpen={isAddStudentsModalOpen} onClose={() => setIsAddStudentsModalOpen(false)} section={selectedSection} allStudents={enrolledStudents} enrolledStudentIds={selectedSection?.students?.map(s => s.id) || []} onAddStudents={(studentIds) => handleAddStudentsToSection(selectedSection.id, studentIds)} />
      
      {isEditModalOpen && <EditStudentModal isOpen={isEditModalOpen} onClose={() => setIsEditModalOpen(false)} studentId={selectedStudentId} onUpdateSuccess={handleUpdateSuccess} />}
      {isViewDetailsModalOpen && <ViewStudentFullDetailsModal isOpen={isViewDetailsModalOpen} onClose={() => setIsViewDetailsModalOpen(false)} studentId={selectedStudentId} />}
      <DeleteConfirmationModal isOpen={isDeleteModalOpen} onClose={() => setIsDeleteModalOpen(false)} onConfirm={handleConfirmDeleteSection} title="Delete Section" message="Are you sure you want to delete this section?" itemName={deletingSection?.name} isLoading={isSubmitting} />

      {/* The section lists are only reloaded when something was actually
          assigned — closing after a look should not redraw the page. */}
      <SectionGapsModal
        isOpen={gapsOpen}
        onClose={(changed) => {
          setGapsOpen(false);
          if (changed) { refreshGapCount(); fetchData(); }
        }}
        onFixed={(message) => showAlert(message, 'success')}
      />
    </motion.div>
  );
};

const SectionPage = ({ sections, courses, searchTerm, setSearchTerm, courseFilter, setCourseFilter, onSectionClick, onAddSectionClick, onEditClick, onDeleteClick, onToggleFull }) => {
    const courseOptions = useMemo(() => [
      { label: 'Filter by All Courses', value: 'all' },
      ...courses.map(course => ({ label: course.course_code, value: course.id.toString() }))
    ], [courses]);
  
    return (
      <div className="space-y-6">
        <Card><CardContent className="p-6"><div className="flex flex-col md:flex-row gap-4 items-center justify-between"><div className="flex-1 w-full"><div className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" /><Input placeholder="Search sections..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="pl-10"/></div></div><div className="relative w-full md:w-auto"><MotionDropdown value={courseFilter} onChange={setCourseFilter} options={courseOptions} placeholder="Filter Courses"/></div></div></CardContent></Card>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {sections.map((section, index) => (
            <motion.div key={section.id} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} whileHover={{ y: -5 }} className="relative">
              <div onClick={() => onSectionClick(section)} className="cursor-pointer h-full">
                <Card className={`h-full flex flex-col ${section.is_full ? 'ring-2 ring-red-300' : ''}`}><CardContent className="p-6 grow flex flex-col justify-between">
                  <div>
                    <div className="flex items-start justify-between mb-4"><div className="flex items-center space-x-3"><div className="w-12 h-12 bg-(--dominant-red) rounded-xl flex items-center justify-center shrink-0"><BookOpen className="w-6 h-6 text-white" /></div><div><h3 className="font-bold text-gray-900 text-lg">{section.name}</h3><div className="flex items-center gap-2 mt-1"><Badge className="bg-green-100 text-green-800">{section.students?.length || 0} students</Badge>{section.is_full && <Badge className="bg-red-100 text-red-700">FULL</Badge>}</div></div></div></div>
                    <div className="space-y-2"><div className="flex items-center text-sm text-gray-600"><GraduationCap className="w-4 h-4 mr-2" />{section.course?.course_name}</div></div>
                  </div>
                  <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between" onClick={(e) => e.stopPropagation()}>
                    <span className={`text-sm font-semibold ${section.is_full ? 'text-red-600' : 'text-gray-600'}`}>
                      {section.is_full ? 'Section is FULL' : 'Mark as Full'}
                    </span>
                    <Switch
                      checked={!!section.is_full}
                      onCheckedChange={() => onToggleFull(section)}
                      className="scale-125 mr-1 border-2 border-gray-400 data-[state=unchecked]:bg-gray-200 data-[state=checked]:bg-red-600 data-[state=checked]:border-red-600 cursor-pointer"
                    />
                  </div>
                </CardContent></Card>
              </div>
              <div className="absolute top-4 right-4"><DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" className="h-8 w-8 p-0"><MoreVertical className="h-4 w-4" /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuItem onClick={() => onEditClick(section)}><Edit className="w-4 h-4 mr-2" />Edit</DropdownMenuItem><DropdownMenuItem className="text-red-600" onClick={() => onDeleteClick(section)}><Trash2 className="w-4 h-4 mr-2" />Delete</DropdownMenuItem></DropdownMenuContent></DropdownMenu></div>
            </motion.div>
          ))}
        </div>
      </div>
    );
};

/**
 * Flags a student whose enrolment was never approved.
 *
 * Nothing else on the row says so, so a rejected application reads exactly
 * like an enrolled student — which is how four of them went unnoticed until
 * the cashier's totals disagreed with this page's.
 */
const EnrollmentFlag = ({ student }) => {
  const flag = enrollmentFlag(student);

  if (!flag) return null;

  return <Badge className="bg-red-100 text-red-800">{flag}</Badge>;
};

const PAGE_SIZE = 50;

/** The columns of the grades export, in the order the registrar asked for. */
const GRADE_EXPORT_COLUMNS = [
  { key: 'school_year', label: 'School Year' },
  { key: 'semester', label: 'Semester' },
  { key: 'year_level', label: 'Year Level' },
  { key: 'student_id_number', label: 'Student No.' },
  { key: 'name', label: 'Name' },
  { key: 'subject_code', label: 'Subject Code' },
  { key: 'subject_name', label: 'Subject Name' },
  { key: 'units', label: 'Units' },
  { key: 'final_grade', label: 'Final Grade' },
  { key: 'status', label: 'Status' },
];

const StudentPage = ({ students, sections, courses, searchTerm, setSearchTerm, courseFilter, setCourseFilter, sectionFilter, setSectionFilter, yearFilter, setYearFilter, schoolYearFilter, setSchoolYearFilter, semesterFilter, setSemesterFilter, referralFilter, setReferralFilter, typeFilter, setTypeFilter, genderFilter, setGenderFilter, scholarshipFilter, setScholarshipFilter, scholarshipOptions, onNotify, schoolYearOptions, semesterOptions, onEditStudent, onViewStudentDetails, onAssignSection, onRemoveSection, currentUser }) => {
    const [selectedIds, setSelectedIds] = useState(() => new Set());
    const [page, setPage] = useState(1);
    const [exporting, setExporting] = useState(false);
    // Which term's grades the export pulls. Separate from the Semester filter
    // above, which decides who is *listed* — a student now in 2nd Semester
    // would be filtered off the page, and their 1st Semester record with them.
    const [exportSemester, setExportSemester] = useState('current');
    const [clearing, setClearing] = useState(false);
    // The selected students waiting on a yes before their sections go
    const [confirmClear, setConfirmClear] = useState(null);

    // Only the rows on screen are rendered; 790 at once is what made the page
    // crawl while scrolling.
    // Said out loud next to the total so the gap between this page's count and
    // the payment report's is visible here rather than only in the difference
    const notEnrolledCount = useMemo(() => students.filter(s => !isEnrolled(s)).length, [students]);

    const pageCount = Math.max(1, Math.ceil(students.length / PAGE_SIZE));
    const currentPage = Math.min(page, pageCount);
    const pageStudents = useMemo(
      () => students.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE),
      [students, currentPage]
    );

    // A narrowed list should start at the beginning again.
    useEffect(() => { setPage(1); }, [students.length, searchTerm, courseFilter, sectionFilter, yearFilter, schoolYearFilter, semesterFilter, referralFilter, typeFilter, genderFilter, scholarshipFilter]);

    const toggleOne = useCallback((id) => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id); else next.add(id);
        return next;
      });
    }, []);

    // The header box works on everything the filters match, not just this page.
    const allFilteredSelected = students.length > 0 && students.every((s) => selectedIds.has(s.id));
    const someFilteredSelected = !allFilteredSelected && students.some((s) => selectedIds.has(s.id));

    const toggleAllFiltered = useCallback(() => {
      setSelectedIds((prev) => {
        const next = new Set(prev);
        const everySelected = students.every((s) => next.has(s.id));
        students.forEach((s) => (everySelected ? next.delete(s.id) : next.add(s.id)));
        return next;
      });
    }, [students]);

    // "Current term" keeps the old behaviour — each student's own term, which
    // differs between them. Naming a semester overrides it for everyone, and
    // the School Year filter above narrows it further when one is chosen.
    const exportSemesterOptions = useMemo(
      () => [{ label: 'Current term', value: 'current' }, ...semesterOptions.filter(o => o.value !== 'all')],
      [semesterOptions]
    );

    /** What the export will actually pull, said out loud before it is run. */
    const exportTermLabel = useMemo(() => {
      if (exportSemester === 'current') return 'current-term';
      return schoolYearFilter === 'all'
        ? `${exportSemester} (all school years)`
        : `${exportSemester} ${schoolYearFilter}`;
    }, [exportSemester, schoolYearFilter]);

    const handleExportGrades = async () => {
      const ids = [...selectedIds];
      if (!ids.length) return;
      setExporting(true);
      try {
        const filters = exportSemester === 'current'
          ? {}
          : {
              semester: exportSemester,
              ...(schoolYearFilter !== 'all' ? { school_year: schoolYearFilter } : {}),
            };
        const res = await enrollmentAPI.exportGrades(ids, filters);
        const rows = res.success ? res.data : [];
        if (!rows.length) {
          onNotify?.(`No ${exportTermLabel} grades recorded for them yet.`, 'error');
          return;
        }
        const stamp = new Date().toISOString().slice(0, 10);
        downloadCsv(`Student Grades ${stamp}`, GRADE_EXPORT_COLUMNS, rows);
        onNotify?.(`Exported ${rows.length} grade rows for ${ids.length} student${ids.length === 1 ? '' : 's'}.`, 'success');
      } catch (error) {
        onNotify?.(error.message || 'Failed to export the grades.', 'error');
      } finally {
        setExporting(false);
      }
    };

    /**
     * The ticked students who are actually in a section.
     *
     * Scoped to the rows on screen, which is what "selected of N shown" on
     * the bar already promises — a tick left behind by an earlier filter is
     * not quietly acted on.
     */
    const sectionedSelection = useMemo(
      () => students.filter(s => selectedIds.has(s.id) && s.sectionId),
      [students, selectedIds]
    );

    const clearSections = async () => {
      if (!confirmClear?.length) return;
      setClearing(true);
      try {
        await onRemoveSection(confirmClear);
        setSelectedIds(new Set());
      } finally {
        setClearing(false);
        setConfirmClear(null);
      }
    };

    const courseOptions = useMemo(() => [{ label: 'All Courses', value: 'all' }, ...courses.map(c => ({ label: c.course_code, value: c.id.toString() }))], [courses]);
    const sectionOptions = useMemo(() => [{ label: 'All Sections', value: 'all' }, { label: 'Unassigned', value: 'unassigned' }, ...sections.map(s => ({ label: s.name, value: s.id.toString() }))], [sections]);
    const yearOptions = [{ label: 'All Year Levels', value: 'all' }, { label: '1st Year', value: '1st Year' }, { label: '2nd Year', value: '2nd Year' }, { label: '3rd Year', value: '3rd Year' }, { label: '4th Year', value: '4th Year' }];
    const referralOptions = [{ label: 'All Sources', value: 'all' }, { label: 'TikTok', value: 'TikTok' }, { label: 'Facebook', value: 'Facebook' }, { label: 'Instagram', value: 'Instagram' }, { label: 'Referral', value: 'Referral' }, { label: 'Others', value: 'Others' }];
    const typeOptions = [{ label: 'All Types', value: 'all' }, { label: 'New', value: 'new' }, { label: 'Continuing', value: 'continuing' }];
    const genderOptions = [{ label: 'All Genders', value: 'all' }, { label: 'Male', value: 'male' }, { label: 'Female', value: 'female' }];
    const canEdit = currentUser.role === 'Admin' || currentUser.role === 'Registrar';
  
    return (
      <div className="space-y-6">
        <Card><CardContent className="p-6"><div className="flex flex-col gap-4">
          <div className="relative"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" /><Input placeholder="Search students by name or ID..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} className="pl-10 border border-gray-300 focus:border-red-800 focus:ring-1 focus:ring-red-800 rounded-lg"/></div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <MotionDropdown value={courseFilter} onChange={setCourseFilter} options={courseOptions} placeholder="Filter Course"/>
            <MotionDropdown value={yearFilter} onChange={setYearFilter} options={yearOptions} placeholder="Filter Year"/>
            <MotionDropdown value={sectionFilter} onChange={setSectionFilter} options={sectionOptions} placeholder="Filter Section"/>
            <MotionDropdown value={schoolYearFilter} onChange={setSchoolYearFilter} options={schoolYearOptions} placeholder="Filter School Year"/>
            <MotionDropdown value={semesterFilter} onChange={setSemesterFilter} options={semesterOptions} placeholder="Filter Semester"/>
            <MotionDropdown value={typeFilter} onChange={setTypeFilter} options={typeOptions} placeholder="Filter Type"/>
            <MotionDropdown value={referralFilter} onChange={setReferralFilter} options={referralOptions} placeholder="Filter Source"/>
            <MotionDropdown value={genderFilter} onChange={setGenderFilter} options={genderOptions} placeholder="Filter Gender"/>
            <MotionDropdown value={scholarshipFilter} onChange={setScholarshipFilter} options={scholarshipOptions} placeholder="Filter Scholarship"/>
          </div>
        </div></CardContent></Card>

        {/* Selection bar: ticking students arms the grades export. */}
        <Card><CardContent className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-sm text-gray-600">
            {selectedIds.size > 0
              ? <><span className="font-semibold text-(--dominant-red)">{selectedIds.size}</span> selected of {students.length} shown — exporting their {exportTermLabel} grades.</>
              : <>Showing <span className="font-semibold">{students.length}</span> student{students.length === 1 ? '' : 's'}
                  {notEnrolledCount > 0 && <> · <span className="font-semibold text-red-700">{notEnrolledCount}</span> not enrolled</>}
                  {' '}— tick rows to export their {exportTermLabel} grades.</>}
          </p>
          <div className="flex items-center gap-2">
            {selectedIds.size > 0 && (
              <Button variant="outline" onClick={() => setSelectedIds(new Set())} className="cursor-pointer">
                Clear
              </Button>
            )}
            {/* Only offered when some of the ticked students actually have a
                section to lose, so it never does nothing. */}
            {canEdit && sectionedSelection.length > 0 && (
              <Button
                variant="outline"
                disabled={clearing}
                onClick={() => setConfirmClear(sectionedSelection)}
                className="cursor-pointer bg-white text-gray-700 border-gray-300 hover:bg-red-50 hover:text-red-800 hover:border-red-800"
              >
                {clearing
                  ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Removing…</>
                  : <><UserMinus className="w-4 h-4 mr-2" />Remove Section ({sectionedSelection.length})</>}
              </Button>
            )}
            {/* Which term's grades leave the building — chosen here rather than
                on the Semester filter above, so a student who has already moved
                on to the next term can still have the last one exported. */}
            <MotionDropdown
              value={exportSemester}
              onChange={setExportSemester}
              options={exportSemesterOptions}
              placeholder="Grades term"
            />
            <Button
              onClick={handleExportGrades}
              disabled={selectedIds.size === 0 || exporting}
              className="bg-(--dominant-red) hover:bg-red-800 text-white cursor-pointer"
            >
              {exporting
                ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Exporting…</>
                : <><Download className="w-4 h-4 mr-2" />Export Grades (CSV)</>}
            </Button>
          </div>
        </CardContent></Card>

        <Card><Table>
          <TableHeader><TableRow>
            <TableHead className="w-10">
              <input
                type="checkbox"
                aria-label="Select all shown students"
                className="w-4 h-4 accent-(--dominant-red) cursor-pointer align-middle"
                checked={allFilteredSelected}
                ref={(el) => { if (el) el.indeterminate = someFilteredSelected; }}
                onChange={toggleAllFiltered}
              />
            </TableHead>
            <TableHead><Hash size={16} className="inline mr-2"/>ID</TableHead>
            <TableHead><User size={16} className="inline mr-2"/>Name</TableHead>
            <TableHead><GraduationCap size={16} className="inline mr-2"/>Course</TableHead>
            <TableHead><Calendar size={16} className="inline mr-2"/>Year</TableHead>
            <TableHead><Users size={16} className="inline mr-2"/>Section</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="text-right">Actions</TableHead>
          </TableRow></TableHeader>
          <TableBody>
            {pageStudents.length > 0 ? pageStudents.map(student => (
              <TableRow key={student.id} data-state={selectedIds.has(student.id) ? 'selected' : undefined}>
                <TableCell>
                  <input
                    type="checkbox"
                    aria-label={`Select ${student.name}`}
                    className="w-4 h-4 accent-(--dominant-red) cursor-pointer align-middle"
                    checked={selectedIds.has(student.id)}
                    onChange={() => toggleOne(student.id)}
                  />
                </TableCell>
                <TableCell className="font-mono text-xs">{student.student_id_number}</TableCell>
                <TableCell className="font-bold uppercase">
                  {student.name}
                  {scholarshipLabel(student) && (
                    <Badge variant="outline" className="ml-2 font-normal normal-case border-amber-300 bg-amber-50 text-amber-800">
                      {scholarshipLabel(student)}
                    </Badge>
                  )}
                </TableCell>
                <TableCell>{student.courseName}</TableCell>
                <TableCell><Badge variant="outline">{student.year}</Badge></TableCell>
                <TableCell>
                  {!student.sectionName || student.sectionName === 'Unassigned' ? (
                    <div className="flex items-center gap-2">
                      <Badge variant="destructive">Unassigned</Badge>
                      
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button size="sm" variant="outline" className="h-7 px-2 border-dashed border-red-300 text-red-600 hover:bg-red-800 cursor-pointer">
                            <Plus className="w-3 h-3 mr-1" /> Assign
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-48">
                          <div className="px-2 py-1.5 text-xs font-semibold text-gray-500 uppercase">
                            Available {student.courseName} Sections
                          </div>
                          {sections
                            .filter(sec => sec.course_id === student.courseId)
                            .map(sec => (
                              <DropdownMenuItem 
                                key={sec.id} 
                                onClick={() => onAssignSection(sec.id, [student.id])}
                                className="cursor-pointer"
                              >
                                {sec.name}
                              </DropdownMenuItem>
                            ))
                          }
                          {sections.filter(sec => sec.course_id === student.courseId).length === 0 && (
                            <div className="px-2 py-3 text-xs text-center text-gray-400">
                              No sections found for this course
                            </div>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Badge variant="secondary">{student.sectionName}</Badge>
                      {/* The mirror of Assign: taking one student out without
                          opening the section they happen to be in. One
                          student, and putting them back is one click, so it
                          goes straight through without a prompt. */}
                      {canEdit && (
                        <Button
                          size="sm"
                          variant="outline"
                          title={`Remove from ${student.sectionName}`}
                          onClick={() => onRemoveSection([student])}
                          className="h-7 px-2 shrink-0 cursor-pointer bg-white text-gray-500 border-gray-300 hover:bg-red-50 hover:text-red-800 hover:border-red-800"
                        >
                          <X className="w-3 h-3" />
                        </Button>
                      )}
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Badge className={student.academic_status === 'Regular' ? 'bg-blue-100 text-blue-800' : 'bg-yellow-100 text-yellow-800'}>{student.academic_status}</Badge>
                    <EnrollmentFlag student={student} />
                  </div>
                </TableCell>
                <TableCell className="text-right">
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="ghost" className="h-8 w-8 p-0"><MoreVertical className="h-4 w-4" /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onClick={() => onViewStudentDetails(student.id)}><FileText className="w-4 h-4 mr-2" />View Details</DropdownMenuItem>
                      {canEdit && <DropdownMenuItem onClick={() => onEditStudent(student.id)}><Edit className="w-4 h-4 mr-2" />Edit</DropdownMenuItem>}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            )) : <TableRow><TableCell colSpan="8" className="text-center h-24">No students found.</TableCell></TableRow>}
          </TableBody>
        </Table>

        <DeleteConfirmationModal
          isOpen={!!confirmClear}
          onClose={() => setConfirmClear(null)}
          onConfirm={clearSections}
          title="Remove From Section"
          message={`${confirmClear?.length ?? 0} student${confirmClear?.length === 1 ? '' : 's'} will go back to Unassigned. Their grades, subjects and enrollment are untouched — only the section placement is cleared.`}
          itemName={[...new Set((confirmClear ?? []).map(s => s.sectionName))].join(', ')}
          itemLabel={`Section${new Set((confirmClear ?? []).map(s => s.sectionName)).size === 1 ? '' : 's'} affected:`}
          warning={<>They can be put back at any time with <strong>Assign</strong>.</>}
          tone="warning"
          confirmLabel="Remove from section"
          loadingLabel="Removing..."
          confirmIcon={UserMinus}
          isLoading={clearing}
        />

        {pageCount > 1 && (
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-4 py-3 border-t border-gray-100">
            <p className="text-sm text-gray-500">
              {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, students.length)} of {students.length}
            </p>
            <div className="flex items-center gap-1">
              <Button variant="outline" size="sm" className="cursor-pointer"
                disabled={currentPage === 1} onClick={() => setPage(1)}>First</Button>
              <Button variant="outline" size="sm" className="cursor-pointer"
                disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Prev</Button>
              <span className="px-3 text-sm text-gray-600">Page {currentPage} of {pageCount}</span>
              <Button variant="outline" size="sm" className="cursor-pointer"
                disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Next</Button>
              <Button variant="outline" size="sm" className="cursor-pointer"
                disabled={currentPage === pageCount} onClick={() => setPage(pageCount)}>Last</Button>
            </div>
          </div>
        )}
        </Card>
      </div>
    );
}

// Province names (UPPER-CASE) used to detect whether an address was built from
// the cascading dropdowns (last comma-token is a real province) vs. a legacy
// free-typed one. Computed once at module load (provinces.json is tiny).
const PROVINCE_SET = getProvinceNameSet();

// Parse a saved address back into its parts. New addresses are composed as
// "[Street, ]Barangay, City, Province", so we read from the END (a street may
// itself contain commas). Returns { structured, barangay, city, province }.
const parseLocation = (rawAddress) => {
  const parts = (rawAddress || '').split(',').map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 3) {
    const province = parts[parts.length - 1];
    if (PROVINCE_SET.has(province.toUpperCase())) {
      return {
        structured: true,
        province,
        city: parts[parts.length - 2],
        barangay: parts[parts.length - 3],
      };
    }
  }
  return { structured: false };
};

// Light cleanup for legacy free-typed addresses so identical ones group together.
const normalizeAddress = (addr) =>
  (addr || '').trim().replace(/\s+/g, ' ').replace(/[.,]+$/g, '');

const AddressPage = ({ students, schoolYearOptions, courses }) => {
  const [schoolYear, setSchoolYear] = useState('all');
  const [courseFilter, setCourseFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [groupBy, setGroupBy] = useState('city'); // 'city' | 'barangay'
  const [studentType, setStudentType] = useState('all'); // 'all' | 'new' | 'continuing'

  const courseOptions = useMemo(() => [
    { label: 'All Courses', value: 'all' },
    ...(courses || []).map((c) => ({ label: c.course_code, value: c.id.toString() })),
  ], [courses]);

  const studentTypeOptions = [
    { label: 'All Students', value: 'all' },
    { label: 'New Students', value: 'new' },
    { label: 'Continuing Students', value: 'continuing' },
  ];

  const { rows, total, shown } = useMemo(() => {
    // "New" = enrollment_type New; "Continuing" = everyone else (Old / Transferee
    // / Returnee). Optionally narrowed to a school year.
    const matched = students.filter((s) => {
      const type = (s.enrollment_type || '').toLowerCase();
      // "Continuing" is everyone who is not New — Old, Transferee, Returnee.
      const typeMatch = studentType === 'all'
        ? true
        : (studentType === 'new' ? type === 'new' : type !== 'new');
      const courseMatch = courseFilter === 'all' || String(s.courseId) === courseFilter;
      return typeMatch && courseMatch && (schoolYear === 'all' || s.school_year === schoolYear);
    });

    const groups = new Map();
    matched.forEach((s) => {
      const loc = parseLocation(s.address);
      let key, label, legacy = false;
      // `short` is the place on its own — the barangay, or the city — for a
      // chart label; `city` is which municipality the row sits in.
      let short = null, city = null;

      if (loc.structured) {
        // The dropdowns save the PSGC name verbatim, suffix and all —
        // "CAGAYAN DE ORO CITY (Capital)", "Barangay 26 (Pob.)". A typed
        // address resolves to the plain name, so without stripping the suffix
        // the same place lands in two rows.
        city = cityLabel(loc.city);
        short = groupBy === 'barangay' ? cityLabel(loc.barangay) : city;
        label = groupBy === 'barangay' ? `${short}, ${city}` : city;
        key = label.toUpperCase();
      } else {
        // Free-typed / pre-dropdown addresses. Most of them do name a real
        // place somewhere in the line, so they are folded into it rather than
        // left as a row of their own — otherwise "UPPER CARMEN CDO" and
        // "#558 Bonbon CDOC" each count as a separate location and the report
        // cannot say how many students live outside the city.
        const resolved = groupBy === 'barangay'
          ? resolveTypedBarangay(s.address)
          : resolveTypedLocation(s.address);

        if (resolved && groupBy === 'barangay') {
          city = resolved.city;
          short = resolved.barangay;
          label = `${short}, ${city}`;
          key = label.toUpperCase();
        } else if (resolved) {
          city = resolved.label;
          short = city;
          label = city;
          key = label.toUpperCase();
        } else {
          // Nothing recognisable in it. Grouped by barangay that also covers
          // every line outside this city: the dataset holds 41,582 barangays
          // and picking one out of a typed line elsewhere would be a guess.
          label = normalizeAddress(s.address) || '(No address provided)';
          key = `legacy::${label.toLowerCase()}`;
          legacy = true;
        }
      }
      if (!groups.has(key)) groups.set(key, { label, short, city, count: 0, legacy });
      groups.get(key).count += 1;
    });

    let result = Array.from(groups.values());
    const q = search.trim().toLowerCase();
    if (q) result = result.filter((r) => r.label.toLowerCase().includes(q));
    // Real locations by count desc; the legacy bucket always sinks to the bottom.
    result.sort((a, b) => {
      if (a.legacy !== b.legacy) return a.legacy ? 1 : -1;
      return b.count - a.count || a.label.localeCompare(b.label);
    });

    return {
      rows: result,
      total: matched.length,
      shown: result.reduce((sum, r) => sum + r.count, 0),
    };
  }, [students, schoolYear, search, groupBy, studentType, courseFilter]);

  // Scale the bars against the largest count across all rows.
  const maxCount = Math.max(0, ...rows.map((r) => r.count));
  const unitLabel = groupBy === 'barangay' ? 'Barangay, City' : 'City / Municipality';
  const typeLabel = studentType === 'all' ? 'All' : (studentType === 'new' ? 'New' : 'Continuing');

  /** What the figure is a figure of — printed into the chart, so a downloaded
   *  PNG still says which students it counted. */
  const scopeLabel = [
    studentType === 'all' ? 'All students' : `${typeLabel} students`,
    courseFilter === 'all' ? null : courseOptions.find((o) => o.value === courseFilter)?.label,
    schoolYear === 'all' ? null : schoolYearOptions.find((o) => o.value === schoolYear)?.label,
  ].filter(Boolean).join('  ·  ');

  /**
   * What the chart draws.
   *
   * By city: the split the school president asked for — how many of these
   * students live outside Cagayan de Oro.
   *
   * By barangay: where inside the city they live. Only this city's barangays
   * are charted; a barangay elsewhere is a row in the table but says nothing
   * the president asked about.
   */
  const origin = useMemo(() => {
    const placed = rows.filter((r) => !r.legacy);
    const unknown = rows.filter((r) => r.legacy).reduce((n, r) => n + r.count, 0);
    const total = (list) => list.reduce((n, r) => n + r.count, 0);

    if (groupBy === 'barangay') {
      const inCity = placed.filter((r) => isHomeCity(r.city));
      const students = total(inCity);
      return {
        view: 'barangay',
        students,
        areas: inCity.length,
        elsewhere: total(placed) - students,
        unknown,
        known: students,
        places: inCity.length,
        top: inCity.slice(0, 10),
      };
    }

    const home = total(placed.filter((r) => isHomeCity(r.label)));
    // Only the places outside the city are charted. Listed beside a home city
    // four hundred strong, every one of them is a stub three pixels wide —
    // and they are the half of the answer that is actually in question.
    const away = placed.filter((r) => !isHomeCity(r.label));

    return {
      view: 'city',
      home,
      outside: total(away),
      unknown,
      known: home + total(away),
      places: away.length,
      top: away.slice(0, 8),
    };
  }, [rows, groupBy]);

  return (
    <div className="space-y-6">
      <Card>
        <CardContent className="p-6">
          <div className="flex flex-col gap-4">
            <div className="flex flex-col md:flex-row gap-4 md:items-center md:justify-between">
              <div>
                <h3 className="text-lg font-bold text-gray-900 flex items-center"><MapPin className="w-5 h-5 mr-2 text-(--dominant-red)" />{typeLabel} Students by Address</h3>
                <p className="text-sm text-gray-600">How many <span className="font-semibold">{typeLabel.toLowerCase()}</span> students enrolled from each location.</p>
              </div>
              <div className="flex flex-wrap items-center gap-3">
                <div className="relative inline-flex bg-gray-100 rounded-lg p-1">
                  {[{ k: 'city', label: 'By City' }, { k: 'barangay', label: 'By Barangay' }].map(({ k, label }) => (
                    <button key={k} onClick={() => setGroupBy(k)} className="relative z-10 px-3 py-1.5 text-sm rounded-md">
                      {groupBy === k && <motion.div layoutId="addrGroupPill" className="absolute inset-0 bg-white shadow rounded-md" transition={{ type: 'spring', stiffness: 300, damping: 30 }} />}
                      <span className={`relative z-10 ${groupBy === k ? 'text-(--dominant-red) font-semibold' : 'text-gray-600'}`}>{label}</span>
                    </button>
                  ))}
                </div>
                <MotionDropdown value={studentType} onChange={setStudentType} options={studentTypeOptions} placeholder="All Students" />
                <MotionDropdown value={courseFilter} onChange={setCourseFilter} options={courseOptions} placeholder="Filter Course" />
                <MotionDropdown value={schoolYear} onChange={setSchoolYear} options={schoolYearOptions} placeholder="Filter School Year" />
              </div>
            </div>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
              <Input placeholder={`Search a ${groupBy === 'barangay' ? 'barangay/city' : 'city/municipality'}...`} value={search} onChange={(e) => setSearch(e.target.value)} className="pl-10" />
            </div>
            <div className="flex flex-wrap gap-3 text-sm">
              <Badge className="bg-green-100 text-green-800">{typeLabel} students: {total}</Badge>
              <Badge className="bg-blue-100 text-blue-800">{groupBy === 'barangay' ? 'Barangays' : 'Cities'}: {rows.filter((r) => !r.legacy).length}</Badge>
              {search.trim() && <Badge className="bg-yellow-100 text-yellow-800">Matching: {shown}</Badge>}
            </div>
          </div>
        </CardContent>
      </Card>

      <StudentOriginChart origin={origin} typeLabel={typeLabel} scopeLabel={scopeLabel} />

      <Card>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-[60px]">#</TableHead>
              <TableHead><MapPin size={16} className="inline mr-2" />{unitLabel}</TableHead>
              <TableHead className="text-right w-[200px]">{typeLabel} Students</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length > 0 ? rows.map((row, index) => (
              <TableRow key={`${row.legacy ? 'L' : 'S'}:${row.label}`} className={row.legacy ? 'bg-gray-50' : ''}>
                <TableCell className="font-mono text-xs text-gray-500">{index + 1}</TableCell>
                <TableCell className={row.legacy ? 'italic text-gray-500' : 'font-medium text-gray-900'}>
                  {row.label}
                  {row.legacy && <span className="ml-2 not-italic text-xs text-gray-400">(typed)</span>}
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-3">
                    <div className="hidden sm:block w-32 h-2 bg-gray-100 rounded-full overflow-hidden">
                      <div className={`h-full rounded-full ${row.legacy ? 'bg-gray-300' : 'bg-(--dominant-red)'}`} style={{ width: `${maxCount ? (row.count / maxCount) * 100 : 0}%` }} />
                    </div>
                    <Badge className={`${row.legacy ? 'bg-gray-200 text-gray-600' : 'bg-red-50 text-(--dominant-red)'} font-bold min-w-10 justify-center`}>{row.count}</Badge>
                  </div>
                </TableCell>
              </TableRow>
            )) : (
              <TableRow><TableCell colSpan="3" className="text-center h-24">No {typeLabel.toLowerCase()} students found{schoolYear !== 'all' ? ' for this school year' : ''}.</TableCell></TableRow>
            )}
          </TableBody>
        </Table>
      </Card>
    </div>
  );
};

export default Students;