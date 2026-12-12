import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Compass, School, Users, Search, Plus, MoreVertical, Edit, Trash2,
  ArrowLeft, MapPin, Phone, Facebook, GraduationCap, ChevronRight, Loader2,
  Check, PhoneCall, Undo2, CheckCircle2, Filter, ChevronDown,
  Download, FileSpreadsheet, FileText,
} from 'lucide-react';
import { careerGuidanceAPI, courseAPI } from '@/services/api';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel,
  DropdownMenuSeparator, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { buildCareerGuidanceWorkbook, buildCareerGuidanceReport } from '@/lib/careerGuidanceExport';
import { CareerGuidanceSchoolModal, CareerGuidanceContactModal } from '../modals/CareerGuidanceModals';
import DeleteConfirmationModal from '../modals/DeleteConfirmationModal';
import SuccessAlert from '../modals/SuccessAlert';

/**
 * Career Guidance — the schools the team visits, and who they met at each.
 *
 * Two views in one page rather than two routes: the list of schools, and one
 * school's list of names. They are the same task a minute apart, and a URL
 * for the inner one would only matter if it were worth sharing, which a
 * prospect list is not.
 *
 * Everyone here is a prospect. Nothing on this page touches enrolment, and
 * none of these people are counted as students anywhere — see the migrations
 * behind `career_guidance_students` for why that separation is deliberate.
 */

const containerVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.1, delayChildren: 0.2 } },
};

const itemVariants = {
  hidden: { y: 20, opacity: 0 },
  visible: { y: 0, opacity: 1, transition: { duration: 0.6, ease: [0.23, 1, 0.32, 1] } },
};

/** Searching a person means searching everything written about them. */
const contactMatches = (contact, query) =>
  [
    contact.full_name, contact.grade_level, contact.contact_number,
    contact.facebook_name, contact.school, contact.interested_program,
  ].some((field) => String(field ?? '').toLowerCase().includes(query));

/**
 * The three ways to look at a list the team is working through.
 *
 * Unfiltered first, the way every other filter on the system reads ("All
 * Years", "All Semesters") — the dropdown opens on what is already showing.
 */
const FILTERS = [
  { key: 'all', label: 'All contacts', test: () => true },
  { key: 'pending', label: 'To call', test: (c) => !c.contacted_at },
  { key: 'contacted', label: 'Contacted', test: (c) => !!c.contacted_at },
];

/** "12 Dec 2026" — short enough to sit inside a table cell. */
const shortDate = (iso) => {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
};

const CareerGuidance = () => {
  const [schools, setSchools] = useState([]);
  const [loadingSchools, setLoadingSchools] = useState(true);

  // The school being looked at, or null for the list of schools.
  const [openSchool, setOpenSchool] = useState(null);
  const [contacts, setContacts] = useState([]);
  const [loadingContacts, setLoadingContacts] = useState(false);

  const [schoolSearch, setSchoolSearch] = useState('');
  const [contactSearch, setContactSearch] = useState('');
  // Which slice of a school's list is on screen. Resets to "all" each time a
  // school is opened, so nobody lands on an empty table wondering where the
  // names went.
  const [contactFilter, setContactFilter] = useState('all');
  // The row waiting on its tick, so only that one shows a spinner.
  const [markingId, setMarkingId] = useState(null);

  // What the "interested programme" box suggests. Fetched once; a failure
  // costs the suggestions and nothing else, since the field takes free text.
  const [programOptions, setProgramOptions] = useState([]);

  const [schoolModal, setSchoolModal] = useState(null);   // { school } | null
  const [contactModal, setContactModal] = useState(null); // { contact } | null
  const [pendingDelete, setPendingDelete] = useState(null); // { kind, record }
  const [saving, setSaving] = useState(false);

  const [alert, setAlert] = useState({ isVisible: false, message: '', type: 'success' });
  const say = (message, type = 'success') => setAlert({ isVisible: true, message, type });

  /* --------------------------------------------------------------- loads */

  const loadSchools = useCallback(async () => {
    setLoadingSchools(true);
    try {
      const res = await careerGuidanceAPI.getSchools();
      if (res.success) setSchools(res.data || []);
    } catch (error) {
      say(error.message || 'Failed to load the schools', 'error');
    } finally {
      setLoadingSchools(false);
    }
  }, []);

  useEffect(() => { loadSchools(); }, [loadSchools]);

  useEffect(() => {
    let cancelled = false;

    courseAPI.getAll()
      .then((res) => {
        if (cancelled || !res.success) return;
        // Offered as "[BSIT] BS Information Technology" so the team picks the
        // course the school actually lists, spelled the way the school spells
        // it, instead of six variations of the same name.
        setProgramOptions(
          (res.data || [])
            .map((c) => (c.course_code ? `[${c.course_code}] ${c.course_name}` : c.course_name))
            .filter(Boolean),
        );
      })
      .catch(() => { /* suggestions only; the field still takes anything */ });

    return () => { cancelled = true; };
  }, []);

  /**
   * Open a school's list.
   *
   * The count on the card is corrected from what comes back, so a list that
   * grew or shrank in another tab stops disagreeing with its own card the
   * moment somebody looks at it.
   */
  const openList = useCallback(async (school) => {
    setOpenSchool(school);
    setContacts([]);
    setContactSearch('');
    setContactFilter('all');
    setLoadingContacts(true);

    try {
      const res = await careerGuidanceAPI.getStudents(school.id);
      if (res.success) {
        const list = res.data.students || [];
        setContacts(list);
        setOpenSchool((prev) => (prev?.id === school.id ? { ...prev, ...res.data.school } : prev));
        setSchools((prev) => prev.map((s) => (s.id === school.id ? {
          ...s,
          students_count: list.length,
          contacted_count: list.filter((c) => c.contacted_at).length,
        } : s)));
      }
    } catch (error) {
      say(error.message || 'Failed to load the list', 'error');
    } finally {
      setLoadingContacts(false);
    }
  }, []);

  /* --------------------------------------------------------------- writes */

  const submitSchool = async (payload) => {
    setSaving(true);
    try {
      const editing = schoolModal?.school;
      const res = editing
        ? await careerGuidanceAPI.updateSchool(editing.id, payload)
        : await careerGuidanceAPI.createSchool(payload);

      if (!res.success) return;

      setSchools((prev) => {
        const next = editing
          ? prev.map((s) => (s.id === editing.id ? { ...s, ...res.data } : s))
          : [...prev, res.data];
        return next.sort((a, b) => a.name.localeCompare(b.name));
      });

      // The open header carries the name too, so a rename shows there at once.
      if (editing && openSchool?.id === editing.id) {
        setOpenSchool((prev) => ({ ...prev, ...res.data }));
      }

      setSchoolModal(null);
      say(res.message || 'Saved.');
    } catch (error) {
      // A rejected field is the modal's to show, under the field itself.
      // Anything else has no field to sit under, so it is said out here —
      // and either way the modal keeps what was typed.
      if (!error.errors) say(error.message || 'Failed to save the school', 'error');
      throw error;
    } finally {
      setSaving(false);
    }
  };

  const submitContact = async (payload) => {
    setSaving(true);
    try {
      const editing = contactModal?.contact;
      const res = editing
        ? await careerGuidanceAPI.updateStudent(editing.id, payload)
        : await careerGuidanceAPI.addStudent(openSchool.id, payload);

      if (!res.success) return;

      setContacts((prev) => (editing
        ? prev.map((c) => (c.id === editing.id ? res.data : c))
        // Newest first, matching the order the server returns.
        : [res.data, ...prev]));

      if (!editing) {
        setSchools((prev) => prev.map((s) => (
          s.id === openSchool.id ? { ...s, students_count: s.students_count + 1 } : s
        )));
      }

      setContactModal(null);
      say(res.message || 'Saved.');
    } catch (error) {
      if (!error.errors) say(error.message || 'Failed to save them', 'error');
      throw error;
    } finally {
      setSaving(false);
    }
  };

  /**
   * Tick somebody off the to-call list, or put them back on it.
   *
   * The row is updated from what the server sends back rather than guessed at
   * here, so the date shown is the one actually stored.
   */
  const setContacted = async (contact, contacted) => {
    setMarkingId(contact.id);
    try {
      const res = await careerGuidanceAPI.setContacted(contact.id, contacted);
      if (!res.success) return;

      setContacts((prev) => prev.map((c) => (c.id === contact.id ? res.data : c)));
      // Only a change of state moves the school's tally; re-marking somebody
      // already contacted just refreshes their date.
      if (!!contact.contacted_at !== contacted) {
        setSchools((prev) => prev.map((s) => (s.id === openSchool.id ? {
          ...s,
          contacted_count: Math.max(0, (s.contacted_count || 0) + (contacted ? 1 : -1)),
        } : s)));
      }
    } catch (error) {
      say(error.message || 'Failed to update their status', 'error');
    } finally {
      setMarkingId(null);
    }
  };

  /**
   * The workbook and the report.
   *
   * Inside a school it exports that school alone, from what is already on
   * screen; from the list of schools it fetches every list in one call. The
   * whole-book export is not assembled from what the cards happen to know,
   * because the cards hold counts and the file needs names.
   */
  const [exporting, setExporting] = useState(null); // 'xlsx' | 'pdf' | null

  const runExport = async (kind) => {
    setExporting(kind);
    try {
      const payload = openSchool
        ? [{ ...openSchool, students: contacts }]
        : (await careerGuidanceAPI.getExport()).data?.schools || [];

      if (!payload.length) {
        say('There is nothing to export yet.', 'error');
        return;
      }

      if (kind === 'xlsx') await buildCareerGuidanceWorkbook(payload);
      else await buildCareerGuidanceReport(payload);
    } catch (error) {
      say(error.message || 'Failed to build the export', 'error');
    } finally {
      setExporting(null);
    }
  };

  /** The Excel/PDF menu, shown on both views. */
  const exportMenu = (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" className="liquid-button" disabled={exporting !== null}>
          {exporting ? (
            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
          ) : (
            <Download className="w-4 h-4 mr-2" />
          )}
          Export
          <ChevronDown className="w-4 h-4 ml-1 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56 bg-white">
        <DropdownMenuItem className="cursor-pointer" onSelect={() => runExport('xlsx')}>
          <FileSpreadsheet className="mr-2 h-4 w-4 text-green-600" />
          <span className="flex-1">Excel workbook</span>
        </DropdownMenuItem>
        <DropdownMenuItem className="cursor-pointer" onSelect={() => runExport('pdf')}>
          <FileText className="mr-2 h-4 w-4 text-red-600" />
          <span className="flex-1">PDF report</span>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs text-gray-400 font-normal">
          {openSchool ? 'This school only' : 'Every school, one page each'}
        </DropdownMenuLabel>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  const confirmDelete = async () => {
    const { kind, record } = pendingDelete;
    setSaving(true);

    try {
      if (kind === 'school') {
        const res = await careerGuidanceAPI.deleteSchool(record.id);
        if (res.success) {
          setSchools((prev) => prev.filter((s) => s.id !== record.id));
          // Standing in a list that no longer exists: step back out of it.
          if (openSchool?.id === record.id) setOpenSchool(null);
          say(res.message || 'Removed.');
        }
      } else {
        const res = await careerGuidanceAPI.deleteStudent(record.id);
        if (res.success) {
          setContacts((prev) => prev.filter((c) => c.id !== record.id));
          setSchools((prev) => prev.map((s) => (s.id === openSchool.id ? {
            ...s,
            students_count: Math.max(0, s.students_count - 1),
            // Removing somebody already ticked off takes them out of the
            // tally too, or the card would read "5 of 4 contacted".
            contacted_count: Math.max(0, (s.contacted_count || 0) - (record.contacted_at ? 1 : 0)),
          } : s)));
          say(res.message || 'Removed.');
        }
      }
      setPendingDelete(null);
    } catch (error) {
      say(error.message || 'Failed to remove it', 'error');
    } finally {
      setSaving(false);
    }
  };

  /* ---------------------------------------------------------- derivations */

  const visibleSchools = useMemo(() => {
    const query = schoolSearch.trim().toLowerCase();
    if (!query) return schools;
    return schools.filter((s) => `${s.name} ${s.address}`.toLowerCase().includes(query));
  }, [schools, schoolSearch]);

  const visibleContacts = useMemo(() => {
    const query = contactSearch.trim().toLowerCase();
    const test = FILTERS.find((f) => f.key === contactFilter)?.test ?? (() => true);
    return contacts.filter((c) => test(c) && (!query || contactMatches(c, query)));
  }, [contacts, contactSearch, contactFilter]);

  /**
   * The counts on the filter buttons.
   *
   * Of the whole school's list, not of what the search has left — a tab that
   * says "To call 9" has to still say 9 while somebody types in the box, or
   * the number is measuring the search rather than the work.
   */
  const filterCounts = useMemo(() => Object.fromEntries(
    FILTERS.map((f) => [f.key, contacts.filter(f.test).length]),
  ), [contacts]);

  const activeFilter = FILTERS.find((f) => f.key === contactFilter) ?? FILTERS[0];

  const stats = useMemo(() => {
    const recorded = schools.reduce((sum, s) => sum + (s.students_count || 0), 0);
    const biggest = schools.reduce(
      (best, s) => ((s.students_count || 0) > (best?.students_count || 0) ? s : best),
      null,
    );

    const empty = schools.filter((s) => !s.students_count).length;
    const perSchool = schools.length ? Math.round((recorded / schools.length) * 10) / 10 : 0;

    // Every card carries a note, so the three are the same height whatever
    // the numbers are — and the note earns its line rather than padding it.
    return [
      {
        title: 'Schools Visited',
        value: String(schools.length),
        note: empty ? `${empty} with no names yet` : 'Every one has names',
        icon: School,
      },
      {
        title: 'Contacts Recorded',
        value: String(recorded),
        note: schools.length ? `${perSchool} per school on average` : 'No schools yet',
        icon: Users,
      },
      {
        title: 'Largest List',
        value: biggest?.students_count ? String(biggest.students_count) : '—',
        note: biggest?.students_count ? biggest.name : 'No names yet',
        icon: Compass,
      },
    ];
  }, [schools]);

  /* ----------------------------------------------------------------- view */

  return (
    <motion.div
      className="p-6 space-y-6 max-w-7xl mx-auto"
      variants={containerVariants}
      initial="hidden"
      animate="visible"
    >
      {/* Header */}
      <motion.div variants={itemVariants} className="animate-fade-in">
        <div className="gradient-soft rounded-2xl p-8 border border-gray-100">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
            <div>
              <h1 className="text-3xl font-bold heading-bold text-gray-900 mb-2 flex items-center">
                <Compass className="w-8 h-8 text-(--dominant-red) mr-3" />
                Career Guidance
              </h1>
              <p className="text-gray-600 text-lg">
                The schools the team visits, and the people met at each talk.
              </p>
            </div>

            {!openSchool && (
              <div className="flex items-center gap-3 self-start lg:self-auto">
                {exportMenu}
                <Button
                  className="gradient-primary text-white liquid-button"
                  onClick={() => setSchoolModal({ school: null })}
                >
                  <Plus className="w-4 h-4 mr-2" />
                  Add School
                </Button>
              </div>
            )}
          </div>
        </div>
      </motion.div>

      <AnimatePresence mode="wait">
        {openSchool ? (
          /* ------------------------------------------------- one school */
          <motion.div
            key={`school-${openSchool.id}`}
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: -24 }}
            transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
            className="space-y-6"
          >
            <Card className="border-0 shadow-sm">
              <CardContent className="p-6 space-y-5">
                {/* The way back sits on its own line above the title. Inline
                    beside it, a small button next to a large heading has no
                    baseline to share and reads as a stray chip. */}
                <button
                  type="button"
                  onClick={() => setOpenSchool(null)}
                  className="inline-flex items-center text-sm text-gray-500 hover:text-(--dominant-red) transition-colors"
                >
                  <ArrowLeft className="w-4 h-4 mr-1.5" />
                  All schools
                </button>

                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
                  {/* Icon chip, name, address: the same shape as the stat
                      cards, so the inner view reads as part of the page. */}
                  <div className="flex items-center gap-4 min-w-0">
                    <div className="w-12 h-12 rounded-xl bg-red-50 flex items-center justify-center shrink-0">
                      <School className="w-6 h-6 text-(--dominant-red)" />
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-2xl font-bold heading-bold text-gray-900 leading-tight truncate">
                        {openSchool.name}
                      </h2>
                      <div className="flex items-center flex-wrap gap-x-3 gap-y-1 mt-1 text-sm text-gray-500">
                        <span className="flex items-center min-w-0">
                          <MapPin className="w-3.5 h-3.5 mr-1.5 shrink-0 text-gray-400" />
                          <span className="truncate">{openSchool.address || 'No address recorded'}</span>
                        </span>
                        <span className="text-gray-300">·</span>
                        <span className="flex items-center whitespace-nowrap">
                          <Users className="w-3.5 h-3.5 mr-1.5 text-gray-400" />
                          {contacts.length === 1 ? '1 contact' : `${contacts.length} contacts`}
                        </span>
                        {filterCounts.contacted > 0 && (
                          <>
                            <span className="text-gray-300">·</span>
                            <span className="flex items-center whitespace-nowrap text-green-700">
                              <CheckCircle2 className="w-3.5 h-3.5 mr-1.5" />
                              {filterCounts.contacted} contacted
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 w-full lg:w-auto">
                    {/* Beside the search, the same shape as the filters on
                        every other page. */}
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="outline" className="w-44 justify-between liquid-button">
                          <span className="flex items-center gap-2 min-w-0">
                            <Filter className="w-4 h-4 text-gray-400 shrink-0" />
                            <span className="truncate">{activeFilter.label}</span>
                          </span>
                          <ChevronDown className="h-4 w-4 opacity-60" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="start" className="w-44 bg-white">
                        {FILTERS.map((filter) => (
                          <DropdownMenuItem
                            key={filter.key}
                            className="cursor-pointer"
                            onSelect={() => setContactFilter(filter.key)}
                          >
                            <span className="flex-1">{filter.label}</span>
                            <span className="text-xs text-gray-400 ml-2">
                              {filterCounts[filter.key]}
                            </span>
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>

                    <div className="relative flex-1 lg:w-64">
                      <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                      <Input
                        placeholder="Search this list..."
                        value={contactSearch}
                        onChange={(e) => setContactSearch(e.target.value)}
                        className="pl-10 liquid-morph border-gray-300 focus:border-(--dominant-red) focus:ring-(--dominant-red)"
                      />
                    </div>
                    {exportMenu}

                    <Button
                      className="gradient-primary text-white liquid-button shrink-0"
                      onClick={() => setContactModal({ contact: null })}
                    >
                      <Plus className="w-4 h-4 mr-2" />
                      Add Contact
                    </Button>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card className="border-0 shadow-sm overflow-hidden">
              {loadingContacts ? (
                <div className="py-16 text-center text-gray-500">
                  <Loader2 className="w-6 h-6 mx-auto mb-3 animate-spin text-(--dominant-red)" />
                  <p className="text-sm">Loading the list...</p>
                </div>
              ) : visibleContacts.length === 0 ? (
                <div className="py-16 text-center text-gray-500">
                  {contactFilter === 'pending' && contacts.length > 0 && !contactSearch.trim() ? (
                    // The happy ending of a working list, not an empty state.
                    <>
                      <CheckCircle2 className="w-10 h-10 mx-auto mb-3 text-green-500" />
                      <p className="font-medium text-gray-700">Everybody here has been contacted</p>
                      <p className="text-sm mt-1">Nothing left to call at this school.</p>
                    </>
                  ) : (
                    <>
                      <Users className="w-10 h-10 mx-auto mb-3 text-gray-300" />
                      <p className="font-medium text-gray-700">
                        {contacts.length === 0 ? 'No one recorded here yet' : 'Nobody matches that'}
                      </p>
                      <p className="text-sm mt-1">
                        {contacts.length === 0
                          ? 'Add the names from the sign-up sheet with the Add Contact button.'
                          : 'Try a shorter search, or another tab above.'}
                      </p>
                    </>
                  )}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-xs text-gray-700 uppercase bg-gray-50">
                      <tr>
                        <th className="px-6 py-3 text-left">Name</th>
                        <th className="px-4 py-3 text-left">Grade</th>
                        <th className="px-4 py-3 text-left">Contact</th>
                        <th className="px-4 py-3 text-left">School</th>
                        <th className="px-4 py-3 text-left">Interested In</th>
                        <th className="px-4 py-3 text-left">Status</th>
                        <th className="px-6 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleContacts.map((contact) => {
                        const done = !!contact.contacted_at;
                        const busy = markingId === contact.id;

                        return (
                        /* Green once somebody has got hold of them, so a list
                           half worked through can be read at a glance without
                           reading a word of it. */
                        <tr
                          key={contact.id}
                          className={`border-t align-top transition-colors ${
                            done ? 'bg-green-50/70 hover:bg-green-50' : 'hover:bg-gray-50/70'
                          }`}
                        >
                          <td className="px-6 py-4">
                            <div className="font-semibold text-gray-900 uppercase">{contact.full_name}</div>
                            {contact.facebook_name && (
                              <div className="text-xs text-gray-500 flex items-center mt-0.5">
                                <Facebook className="w-3 h-3 mr-1.5 text-gray-400 shrink-0" />
                                <span className="truncate max-w-[200px]">{contact.facebook_name}</span>
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-4 text-gray-700 whitespace-nowrap">
                            {contact.grade_level || <span className="text-gray-300">—</span>}
                          </td>
                          <td className="px-4 py-4 whitespace-nowrap">
                            {contact.contact_number ? (
                              <span className="text-gray-700 flex items-center">
                                <Phone className="w-3.5 h-3.5 mr-1.5 text-gray-400" />
                                {contact.contact_number}
                              </span>
                            ) : (
                              <span className="text-gray-300">—</span>
                            )}
                          </td>
                          <td className="px-4 py-4 text-gray-700">
                            <span className="line-clamp-2 max-w-[200px]">
                              {contact.school || <span className="text-gray-300">—</span>}
                            </span>
                          </td>
                          <td className="px-4 py-4">
                            {contact.interested_program ? (
                              <span className="inline-flex items-start text-gray-700">
                                <GraduationCap className="w-3.5 h-3.5 mr-1.5 mt-0.5 text-gray-400 shrink-0" />
                                <span className="line-clamp-2 max-w-[220px]">{contact.interested_program}</span>
                              </span>
                            ) : (
                              <span className="text-gray-300">—</span>
                            )}
                          </td>
                          <td className="px-4 py-4 whitespace-nowrap">
                            {done ? (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium
                                px-2.5 py-1 rounded-full bg-green-100 text-green-800"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                {shortDate(contact.contacted_at)}
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 text-xs font-medium
                                px-2.5 py-1 rounded-full bg-amber-50 text-amber-700"
                              >
                                <PhoneCall className="w-3.5 h-3.5" />
                                To call
                              </span>
                            )}
                          </td>

                          <td className="px-6 py-4 text-right">
                            <div className="flex items-center justify-end gap-1">
                              {/* Marking somebody off is the thing done most
                                  on this page, so it is one click in the row
                                  rather than two through the menu. */}
                              <Button
                                variant={done ? 'ghost' : 'outline'}
                                size="sm"
                                disabled={busy}
                                onClick={() => setContacted(contact, !done)}
                                title={done ? 'Put back on the to-call list' : 'Mark as contacted'}
                                className={`liquid-button ${done
                                  ? 'text-green-700 hover:text-green-800 hover:bg-green-100'
                                  : 'border-green-300 text-green-700 hover:bg-green-50 hover:text-green-800'}`}
                              >
                                {busy ? (
                                  <Loader2 className="w-4 h-4 animate-spin" />
                                ) : done ? (
                                  <>
                                    <Undo2 className="w-4 h-4 mr-1.5" />
                                    Undo
                                  </>
                                ) : (
                                  <>
                                    <Check className="w-4 h-4 mr-1.5" />
                                    Done
                                  </>
                                )}
                              </Button>

                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button variant="ghost" size="sm" className="liquid-button">
                                    <MoreVertical className="w-4 h-4" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="bg-white">
                                  <DropdownMenuItem
                                    className="cursor-pointer"
                                    onClick={() => setContactModal({ contact })}
                                  >
                                    <Edit className="mr-2 h-4 w-4" />
                                    Edit
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    className="cursor-pointer text-red-600"
                                    onClick={() => setPendingDelete({ kind: 'contact', record: contact })}
                                  >
                                    <Trash2 className="mr-2 h-4 w-4" />
                                    Remove
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </motion.div>
        ) : (
          /* ---------------------------------------------- list of schools */
          <motion.div
            key="schools"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -16 }}
            transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}
            className="space-y-6"
          >
            {/* Stats */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {stats.map((stat, index) => {
                const Icon = stat.icon;
                return (
                  <motion.div
                    key={stat.title}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{ opacity: 1, y: 0, transition: { duration: 0.5, delay: index * 0.1 } }}
                    className="liquid-hover h-full"
                  >
                    {/* h-full all the way down, so the three cards match
                        height even when one note wraps and the others do
                        not. */}
                    <Card className="card-hover border-0 shadow-sm h-full">
                      <CardContent className="p-6 h-full flex items-center justify-between gap-4">
                        <div className="min-w-0">
                          <p className="text-sm text-gray-500">{stat.title}</p>
                          <p className="text-3xl font-bold text-gray-900 mt-1">{stat.value}</p>
                          <p className="text-xs text-gray-400 mt-1 truncate">{stat.note}</p>
                        </div>
                        <div className="w-12 h-12 rounded-xl bg-red-50 flex items-center justify-center shrink-0">
                          <Icon className="w-6 h-6 text-(--dominant-red)" />
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                );
              })}
            </div>

            {/* Search */}
            <Card className="border-0 shadow-sm">
              <CardContent className="p-4">
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 w-4 h-4" />
                  <Input
                    placeholder="Search schools by name or address..."
                    value={schoolSearch}
                    onChange={(e) => setSchoolSearch(e.target.value)}
                    className="pl-10 liquid-morph border-gray-300 focus:border-(--dominant-red) focus:ring-(--dominant-red)"
                  />
                </div>
              </CardContent>
            </Card>

            {/* Schools */}
            {loadingSchools ? (
              <div className="py-16 text-center text-gray-500">
                <Loader2 className="w-6 h-6 mx-auto mb-3 animate-spin text-(--dominant-red)" />
                <p className="text-sm">Loading the schools...</p>
              </div>
            ) : visibleSchools.length === 0 ? (
              <Card className="border-0 shadow-sm">
                <CardContent className="py-16 text-center text-gray-500">
                  <School className="w-10 h-10 mx-auto mb-3 text-gray-300" />
                  <p className="font-medium text-gray-700">
                    {schools.length === 0 ? 'No schools on the list yet' : 'No school matches that'}
                  </p>
                  <p className="text-sm mt-1">
                    {schools.length === 0
                      ? 'Add the first one with the Add School button above.'
                      : 'Try a shorter search.'}
                  </p>
                </CardContent>
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {visibleSchools.map((school, index) => (
                  <motion.div
                    key={school.id}
                    initial={{ opacity: 0, y: 20 }}
                    animate={{
                      opacity: 1, y: 0,
                      transition: { duration: 0.5, delay: Math.min(index, 8) * 0.06 },
                    }}
                    whileHover={{ scale: 1.02, y: -4 }}
                    className="liquid-hover"
                  >
                    {/* The whole card opens the list — the menu inside it
                        stops the click so Edit and Delete still mean
                        themselves. */}
                    <Card
                      className="card-hover border-0 overflow-hidden h-full cursor-pointer"
                      onClick={() => openList(school)}
                    >
                      <div className="bg-gradient-to-br from-(--dominant-red) to-red-700 p-5 relative">
                        <div className="absolute top-3 right-3" onClick={(e) => e.stopPropagation()}>
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="text-white hover:bg-white/20 liquid-button"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="bg-white">
                              <DropdownMenuItem
                                className="cursor-pointer"
                                onClick={() => setSchoolModal({ school })}
                              >
                                <Edit className="mr-2 h-4 w-4" />
                                Edit School
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                className="cursor-pointer text-red-600"
                                onClick={() => setPendingDelete({ kind: 'school', record: school })}
                              >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>

                        <School className="w-7 h-7 text-white/70 mb-3" />
                        <h3 className="text-white font-bold text-lg leading-snug pr-8 line-clamp-2">
                          {school.name}
                        </h3>
                        <p className="text-white/80 text-xs mt-1 flex items-start">
                          <MapPin className="w-3 h-3 mr-1.5 mt-0.5 shrink-0" />
                          <span className="line-clamp-2">{school.address || 'No address recorded'}</span>
                        </p>
                      </div>

                      <CardContent className="p-5">
                        <div className="flex items-center justify-between">
                          <div className="min-w-0">
                            <div className="flex items-center text-sm text-gray-600">
                              <Users className="w-4 h-4 mr-2 text-gray-400 shrink-0" />
                              {school.students_count === 1
                                ? '1 contact'
                                : `${school.students_count} contacts`}
                            </div>
                            {/* How far through this school's list the team
                                has got — the reason to open it, or not. */}
                            {school.students_count > 0 && (
                              <div className={`flex items-center text-xs mt-1 ${
                                school.contacted_count >= school.students_count
                                  ? 'text-green-700' : 'text-gray-400'
                              }`}
                              >
                                <CheckCircle2 className="w-3.5 h-3.5 mr-2 shrink-0" />
                                {school.contacted_count >= school.students_count
                                  ? 'All contacted'
                                  : `${school.contacted_count || 0} of ${school.students_count} contacted`}
                              </div>
                            )}
                          </div>
                          <span className="flex items-center text-sm font-medium text-(--dominant-red)">
                            Open
                            <ChevronRight className="w-4 h-4 ml-1" />
                          </span>
                        </div>
                      </CardContent>
                    </Card>
                  </motion.div>
                ))}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* ------------------------------------------------------------ modals */}
      <CareerGuidanceSchoolModal
        isOpen={!!schoolModal}
        onClose={() => setSchoolModal(null)}
        onSubmit={submitSchool}
        school={schoolModal?.school || null}
        isLoading={saving}
      />

      <CareerGuidanceContactModal
        isOpen={!!contactModal}
        onClose={() => setContactModal(null)}
        onSubmit={submitContact}
        contact={contactModal?.contact || null}
        defaultSchool={openSchool?.name || ''}
        programOptions={programOptions}
        isLoading={saving}
      />

      <DeleteConfirmationModal
        isOpen={!!pendingDelete}
        onClose={() => setPendingDelete(null)}
        onConfirm={confirmDelete}
        isLoading={saving}
        title={pendingDelete?.kind === 'school' ? 'Delete School' : 'Remove Contact'}
        message={pendingDelete?.kind === 'school'
          ? 'Deleting this school also deletes every name collected there.'
          : 'This removes them from the list.'}
        itemName={pendingDelete?.kind === 'school'
          ? pendingDelete?.record?.name
          : pendingDelete?.record?.full_name}
        itemLabel={pendingDelete?.kind === 'school' ? 'School to be deleted:' : 'Contact to be removed:'}
        confirmLabel={pendingDelete?.kind === 'school' ? 'Delete' : 'Remove'}
        loadingLabel={pendingDelete?.kind === 'school' ? 'Deleting...' : 'Removing...'}
        warning={pendingDelete?.kind === 'school' ? (
          <>
            <strong>Warning:</strong>{' '}
            {pendingDelete?.record?.students_count
              ? `${pendingDelete.record.students_count} contact${pendingDelete.record.students_count === 1 ? '' : 's'} will be deleted with it.`
              : 'This cannot be undone.'}
          </>
        ) : (
          <><strong>Warning:</strong> This cannot be undone.</>
        )}
      />

      <SuccessAlert
        isVisible={alert.isVisible}
        message={alert.message}
        type={alert.type}
        onClose={() => setAlert((prev) => ({ ...prev, isVisible: false }))}
      />
    </motion.div>
  );
};

export default CareerGuidance;
