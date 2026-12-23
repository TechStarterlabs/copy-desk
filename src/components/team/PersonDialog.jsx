'use client';

import { useState } from 'react';
import { teamApi } from '@/lib/api.js';
import { Banner, Button, Field, LabelNote, Modal, Segmented, TextInput } from '@/components/ui';

const ROLES = [
  { value: 'member', label: 'Member', title: 'Writes copy for the brands they are assigned to' },
  { value: 'admin', label: 'Admin', title: 'Sees every brand and manages brands and people' },
];

/**
 * Add someone to the team (person = null) or edit them. The email can't change after adding: it is how Google
 * sign-in finds the person. Calls onSaved(user) with the saved team entry.
 */
export default function PersonDialog({ person, domain, onClose, onSaved }) {
  const editing = !!person;
  const [form, setForm] = useState({
    name: person?.name || '',
    email: person?.email || '',
    designation: person?.designation || '',
    role: person?.role || 'member',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null); // { message, field? }
  const set = (k) => (v) => setForm((f) => ({ ...f, [k]: v }));
  const errorFor = (k) => (error?.field === k ? error.message : null);

  async function save(e) {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { user } = editing ? await teamApi.update(person.id, { name: form.name, designation: form.designation, role: form.role }) : await teamApi.add(form);
      onSaved(user);
    } catch (err) {
      setError({ message: err.message, field: err.data?.field });
      setBusy(false);
    }
  }

  return (
    <Modal
      title={editing ? `Edit ${person.name}` : 'Add a person'}
      sub={editing ? person.email : `They sign in with their Google account on @${domain}.`}
      onClose={onClose}
      busy={busy}
      width={520}
      footer={
        <>
          <Button variant="ghost" type="button" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button variant="primary" type="submit" form="person-form" loading={busy} disabled={busy}>
            {editing ? 'Save' : 'Add person'}
          </Button>
        </>
      }
    >
      <form id="person-form" className="form" onSubmit={save} noValidate>
        <Field label="Name" error={errorFor('name')}>
          <TextInput value={form.name} onChange={(e) => set('name')(e.target.value)} invalid={!!errorFor('name')} maxLength={80} autoFocus autoComplete="off" />
        </Field>
        {!editing && (
          <Field label="Work email" error={errorFor('email')}>
            <TextInput
              type="email"
              value={form.email}
              onChange={(e) => set('email')(e.target.value)}
              invalid={!!errorFor('email')}
              placeholder={`name@${domain}`}
              autoComplete="off"
            />
          </Field>
        )}
        <Field
          label={
            <>
              Designation <LabelNote>optional</LabelNote>
            </>
          }
          error={errorFor('designation')}
        >
          <TextInput value={form.designation} onChange={(e) => set('designation')(e.target.value)} invalid={!!errorFor('designation')} maxLength={80} placeholder="e.g. Copywriter" />
        </Field>
        <Field as="div" label="Role" labelId="person-role-label" hint="Admins see every brand and manage brands and people." error={errorFor('role')}>
          <Segmented options={ROLES} value={form.role} onChange={set('role')} aria-labelledby="person-role-label" />
        </Field>
        {error && !error.field && <Banner tone="error">{error.message}</Banner>}
      </form>
    </Modal>
  );
}
