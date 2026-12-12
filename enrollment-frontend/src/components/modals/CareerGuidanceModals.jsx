import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Save, Loader2, School, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import ComboInput from '@/components/ui/combo-input';

/**
 * The two forms behind the Career Guidance page: a school, and a person met
 * at one. Kept in one file because they are the same dialog with a different
 * body, and splitting them would mean two copies of the chrome below.
 */

const overlayVariants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { duration: 0.3 } },
  exit: { opacity: 0, transition: { duration: 0.2 } },
};

const modalVariants = {
  hidden: { opacity: 0, scale: 0.95, y: 20 },
  visible: {
    opacity: 1, scale: 1, y: 0,
    transition: { type: 'spring', stiffness: 300, damping: 30, mass: 0.8 },
  },
  exit: { opacity: 0, scale: 0.95, y: 20, transition: { duration: 0.2, ease: 'easeInOut' } },
};

/** The field style every input in these forms wears. */
const fieldClass = (hasError, isLoading) => `
  w-full px-3 py-2 text-left bg-white border rounded-lg text-sm
  focus:outline-none focus:ring-2 focus:ring-(--dominant-red) focus:border-(--dominant-red)
  liquid-morph
  ${hasError ? 'border-red-500' : 'border-gray-300'}
  ${isLoading ? 'opacity-50 cursor-not-allowed' : 'hover:border-gray-400'}
`;

/**
 * The dialog itself — overlay, card, header, close.
 *
 * `width` is the only thing the two forms disagree about: a school is two
 * fields and a contact is six, and a six-field form in a narrow card reads
 * like a receipt.
 */
const ModalShell = ({ isOpen, onClose, title, icon: Icon, isLoading, width, children }) => (
  <AnimatePresence>
    {isOpen && (
      <motion.div
        className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4"
        variants={overlayVariants}
        initial="hidden"
        animate="visible"
        exit="exit"
        onClick={() => { if (!isLoading) onClose(); }}
      >
        <motion.div
          className={`bg-white rounded-2xl ${width} w-full shadow-2xl max-h-[90vh] overflow-y-auto`}
          variants={modalVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center justify-between p-6 border-b bg-red-800 sticky top-0 z-10">
            <h2 className="text-xl font-bold text-white flex items-center">
              <Icon className="w-5 h-5 mr-2" />
              {title}
            </h2>
            <Button
              variant="ghost"
              size="sm"
              onClick={onClose}
              disabled={isLoading}
              className="text-white hover:text-red-800 hover:bg-white cursor-pointer"
            >
              <X className="w-5 h-5" />
            </Button>
          </div>
          {children}
        </motion.div>
      </motion.div>
    )}
  </AnimatePresence>
);

/** Cancel and Save, which read the same in both forms. */
const ModalFooter = ({ onClose, isLoading, isEdit }) => (
  <div className="flex items-center justify-end space-x-3 pt-4 border-t border-gray-200">
    <Button type="button" variant="outline" onClick={onClose} disabled={isLoading} className="liquid-button">
      Cancel
    </Button>
    <Button type="submit" disabled={isLoading} className="gradient-primary text-white liquid-button min-w-[110px]">
      {isLoading ? (
        <>
          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
          Saving...
        </>
      ) : (
        <>
          <Save className="w-4 h-4 mr-2" />
          {isEdit ? 'Update' : 'Save'}
        </>
      )}
    </Button>
  </div>
);

/* ------------------------------------------------------------------ school */

export const CareerGuidanceSchoolModal = ({
  isOpen, onClose, onSubmit, school = null, isLoading = false,
}) => {
  const [form, setForm] = useState({ name: '', address: '' });
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (!isOpen) return;
    setForm({ name: school?.name || '', address: school?.address || '' });
    setErrors({});
  }, [isOpen, school]);

  const set = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!form.name.trim()) {
      setErrors({ name: 'The school name is required' });
      return;
    }

    try {
      await onSubmit({ name: form.name.trim(), address: form.address.trim() });
    } catch (error) {
      // Laravel sends { errors: { name: ['…'] } }; the page shows the message
      // and the field shows the first line of it.
      setErrors(
        Object.fromEntries(
          Object.entries(error.errors || {}).map(([key, value]) => [key, [].concat(value)[0]]),
        ),
      );
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={school ? 'Edit School' : 'Add School'}
      icon={School}
      isLoading={isLoading}
      width="max-w-md"
    >
      <form onSubmit={handleSubmit} className="p-6 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="cg-school-name" className="text-sm font-medium text-gray-700">
            School Name *
          </Label>
          <Input
            id="cg-school-name"
            value={form.name}
            onChange={(e) => set('name', e.target.value)}
            placeholder="e.g. Bugo National High School"
            disabled={isLoading}
            autoFocus
            className={fieldClass(errors.name, isLoading)}
          />
          {errors.name && <p className="text-sm text-red-600">{errors.name}</p>}
        </div>

        <div className="space-y-2">
          <Label htmlFor="cg-school-address" className="text-sm font-medium text-gray-700">
            Address
          </Label>
          <Input
            id="cg-school-address"
            value={form.address}
            onChange={(e) => set('address', e.target.value)}
            placeholder="e.g. Bugo, Cagayan de Oro City"
            disabled={isLoading}
            className={fieldClass(errors.address, isLoading)}
          />
          {errors.address && <p className="text-sm text-red-600">{errors.address}</p>}
          <p className="text-xs text-gray-500">
            Two schools may share a name, so the address is what tells them apart.
          </p>
        </div>

        <ModalFooter onClose={onClose} isLoading={isLoading} isEdit={!!school} />
      </form>
    </ModalShell>
  );
};

/* ----------------------------------------------------------------- contact */

/**
 * Suggestions for the grade-level box.
 *
 * Suggestions and not a fixed list: guidance talks are given to senior high
 * classes most of the time, but not only, and the team must be able to write
 * down whatever the person in front of them actually said.
 */
const GRADE_LEVELS = [
  'Grade 11', 'Grade 12', 'Grade 10', 'Grade 9', 'Grade 8', 'Grade 7',
  'ALS', 'Out of School Youth', 'College', 'Graduate',
];

const EMPTY_CONTACT = {
  full_name: '', grade_level: '', contact_number: '',
  facebook_name: '', school: '', interested_program: '',
};

export const CareerGuidanceContactModal = ({
  isOpen, onClose, onSubmit, contact = null,
  // The school whose list this is. A new row starts with it filled in,
  // because most people met at a talk go to the school hosting it — but it
  // stays editable, because some of them came over from the next school.
  defaultSchool = '',
  programOptions = [],
  isLoading = false,
}) => {
  const [form, setForm] = useState(EMPTY_CONTACT);
  const [errors, setErrors] = useState({});

  useEffect(() => {
    if (!isOpen) return;
    setForm(contact
      ? {
        full_name: contact.full_name || '',
        grade_level: contact.grade_level || '',
        contact_number: contact.contact_number || '',
        facebook_name: contact.facebook_name || '',
        school: contact.school || '',
        interested_program: contact.interested_program || '',
      }
      : { ...EMPTY_CONTACT, school: defaultSchool });
    setErrors({});
  }, [isOpen, contact, defaultSchool]);

  const set = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: '' }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!form.full_name.trim()) {
      setErrors({ full_name: 'The name is required' });
      return;
    }

    try {
      await onSubmit(
        Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim()])),
      );
    } catch (error) {
      setErrors(
        Object.fromEntries(
          Object.entries(error.errors || {}).map(([key, value]) => [key, [].concat(value)[0]]),
        ),
      );
    }
  };

  return (
    <ModalShell
      isOpen={isOpen}
      onClose={onClose}
      title={contact ? 'Edit Contact' : 'Add Contact'}
      icon={UserPlus}
      isLoading={isLoading}
      width="max-w-2xl"
    >
      <form onSubmit={handleSubmit} className="p-6 space-y-4">
        <div className="space-y-2">
          <Label htmlFor="cg-full-name" className="text-sm font-medium text-gray-700">
            Full Name *
          </Label>
          <Input
            id="cg-full-name"
            value={form.full_name}
            onChange={(e) => set('full_name', e.target.value)}
            placeholder="Surname, First Name Middle Name"
            disabled={isLoading}
            autoFocus
            className={fieldClass(errors.full_name, isLoading)}
          />
          {errors.full_name && <p className="text-sm text-red-600">{errors.full_name}</p>}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-2">
            <Label className="text-sm font-medium text-gray-700">Grade Level</Label>
            <ComboInput
              value={form.grade_level}
              onChange={(value) => set('grade_level', value)}
              options={GRADE_LEVELS}
              placeholder="e.g. Grade 12"
              disabled={isLoading}
              aria-label="Grade level"
              className={errors.grade_level ? 'border-red-500' : 'border-gray-300'}
            />
            {errors.grade_level && <p className="text-sm text-red-600">{errors.grade_level}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="cg-contact" className="text-sm font-medium text-gray-700">
              Contact Number
            </Label>
            <Input
              id="cg-contact"
              value={form.contact_number}
              onChange={(e) => set('contact_number', e.target.value)}
              placeholder="e.g. 0917 123 4567"
              disabled={isLoading}
              className={fieldClass(errors.contact_number, isLoading)}
            />
            {errors.contact_number && <p className="text-sm text-red-600">{errors.contact_number}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="cg-facebook" className="text-sm font-medium text-gray-700">
              Facebook Name
            </Label>
            <Input
              id="cg-facebook"
              value={form.facebook_name}
              onChange={(e) => set('facebook_name', e.target.value)}
              placeholder="The name on their account"
              disabled={isLoading}
              className={fieldClass(errors.facebook_name, isLoading)}
            />
            {errors.facebook_name && <p className="text-sm text-red-600">{errors.facebook_name}</p>}
          </div>

          <div className="space-y-2">
            <Label htmlFor="cg-school" className="text-sm font-medium text-gray-700">
              School
            </Label>
            <Input
              id="cg-school"
              value={form.school}
              onChange={(e) => set('school', e.target.value)}
              placeholder="The school they attend"
              disabled={isLoading}
              className={fieldClass(errors.school, isLoading)}
            />
            {errors.school && <p className="text-sm text-red-600">{errors.school}</p>}
          </div>
        </div>

        <div className="space-y-2">
          <Label className="text-sm font-medium text-gray-700">Interested Program</Label>
          <ComboInput
            value={form.interested_program}
            onChange={(value) => set('interested_program', value)}
            options={programOptions}
            placeholder="Type it, or pick one the school offers"
            disabled={isLoading}
            aria-label="Interested program"
            className={errors.interested_program ? 'border-red-500' : 'border-gray-300'}
          />
          {errors.interested_program && (
            <p className="text-sm text-red-600">{errors.interested_program}</p>
          )}
          <p className="text-xs text-gray-500">
            Anything can be typed here — it is what they said they were interested in, not a
            programme they have applied to.
          </p>
        </div>

        <ModalFooter onClose={onClose} isLoading={isLoading} isEdit={!!contact} />
      </form>
    </ModalShell>
  );
};
