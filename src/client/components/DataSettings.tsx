import { useState, type FormEvent } from 'react';
import type { AppState } from '../../shared/types';
import { messageOf, request } from '../api';
import { saveFile, toCsv, toJson } from '../export';
import { turnOff } from '../notifications';
import { navigate } from '../router';
import { forget } from '../store';
import { FormError, Sheet } from './ui';

export function DataSettings({ data }: { data: AppState }) {
  const [deleting, setDeleting] = useState(false);
  return (
    <section className="card">
      <h2>Your data</h2>
      <p>Save a copy whenever you like.</p>
      <div className="actions">
        <button type="button" onClick={() => void saveFile('on-pace-entries.csv', 'text/csv', toCsv(data))}>Entries as a spreadsheet</button>
        <button type="button" onClick={() => void saveFile('on-pace.json', 'application/json', toJson(data))}>Everything (JSON)</button>
        <button type="button" className="danger" onClick={() => setDeleting(true)}>Delete account</button>
      </div>
      {deleting && <DeleteAccount onClose={() => setDeleting(false)} />}
    </section>
  );
}

function DeleteAccount({ onClose }: { onClose: () => void }) {
  const [word, setWord] = useState('');
  const [error, setError] = useState<string | null>(null);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await turnOff();
      await request('DELETE', '/auth/account', { confirm: word });
      navigate('/', { replace: true });
      forget();
    } catch (e) {
      setError(messageOf(e));
    }
  };
  return (
    <Sheet title="Delete your account?" onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <p>This permanently deletes your resolutions, entries, reviews and friendships. It can't be undone.</p>
        <label className="field">
          <span>Type DELETE to confirm</span>
          <input required autoComplete="off" autoCapitalize="characters" value={word} onChange={(e) => setWord(e.target.value)} />
        </label>
        <FormError message={error} />
        <div className="actions">
          <button type="submit" className="danger" disabled={word.trim().toUpperCase() !== 'DELETE'}>Delete everything</button>
          <button type="button" onClick={onClose}>Keep my account</button>
        </div>
      </form>
    </Sheet>
  );
}
