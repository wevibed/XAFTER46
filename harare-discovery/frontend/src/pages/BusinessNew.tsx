import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { ApiError, api } from '../api';
import type { Area, Business, Category } from '../types';
import { LocationFields, emptyLocation, locationBody } from '../components/LocationFields';
import type { LocationForm } from '../components/LocationFields';
import { ErrorNotice, Field, Loading, Notice, useAction, useAsync } from '../ui';

export function BusinessNew() {
  const cats = useAsync(() => api<{ categories: Category[] }>('GET', '/categories'), []);
  const areas = useAsync(() => api<{ areas: Area[] }>('GET', '/areas'), []);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [description, setDescription] = useState('');
  const [selected, setSelected] = useState<string[]>([]);
  const [loc, setLoc] = useState<LocationForm | null>(null);
  const [localError, setLocalError] = useState('');
  const action = useAction();

  const areaList = areas.data?.data.areas ?? [];
  useEffect(() => {
    if (areas.data && !loc) setLoc(emptyLocation(areaList));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas.data]);

  const duplicate =
    action.error instanceof ApiError && action.error.code === 'DUPLICATE_BUSINESS' ? action.error : null;

  async function submit(e: FormEvent | null, allowDuplicate = false) {
    e?.preventDefault();
    setLocalError('');
    if (!loc) return;
    if (selected.length === 0) {
      setLocalError('Choose at least one category.');
      return;
    }
    const built = locationBody(loc);
    if ('error' in built) {
      setLocalError(built.error);
      return;
    }
    const body: Record<string, unknown> = { name: name.trim(), categories: selected, location: built.body };
    if (phone.trim()) body.phone = phone.trim();
    if (whatsapp.trim()) body.whatsapp = whatsapp.trim();
    if (description.trim()) body.description = description.trim();
    if (allowDuplicate) body.allow_duplicate = true;
    const created = await action.run(() => api<Business>('POST', '/admin/businesses', body));
    if (created) window.location.hash = `#/businesses/${created.data.id}`;
  }

  // The API reports nested errors as "location.latitude". Show them next to the right field.
  const details = action.error instanceof ApiError ? action.error.details ?? {} : {};
  const locErrors: Record<string, string> = {};
  const topErrors: Record<string, string> = {};
  for (const [k, v] of Object.entries(details)) {
    if (k.startsWith('location.')) locErrors[k.slice(9)] = v;
    else topErrors[k] = v;
  }

  const categories = cats.data?.data.categories ?? [];
  const ready = cats.data && areas.data && loc;

  return (
    <>
      <p>
        <a href="#/businesses">← Businesses</a>
      </p>
      <h1>Register a business</h1>
      <ErrorNotice error={cats.error || areas.error} />
      {!ready && !cats.error && !areas.error && <Loading />}
      {ready && categories.length === 0 && (
        <Notice kind="warn">
          There are no categories yet. <a href="#/setup">Add categories in Setup</a> first.
        </Notice>
      )}
      {ready && (
        <form className="card" onSubmit={(e) => submit(e)}>
          <h2>Business</h2>
          <div className="grid form-grid">
            <Field label="Business name" htmlFor="b-name" error={topErrors.name}>
              <input id="b-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
            </Field>
            <Field label="Phone" htmlFor="b-phone" hint="For example +263 77 123 4567" error={topErrors.phone}>
              <input id="b-phone" value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
            </Field>
            <Field label="WhatsApp" htmlFor="b-wa" hint="Customers tap this to chat" error={topErrors.whatsapp}>
              <input id="b-wa" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} inputMode="tel" />
            </Field>
          </div>
          <Field label="Description" htmlFor="b-desc" error={topErrors.description}>
            <textarea id="b-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} />
          </Field>

          <fieldset>
            <legend>Categories</legend>
            <div className="checks">
              {categories.map((c) => (
                <label key={c.id} className="check">
                  <input
                    type="checkbox"
                    checked={selected.includes(c.slug)}
                    onChange={(e) =>
                      setSelected(e.target.checked ? [...selected, c.slug] : selected.filter((s) => s !== c.slug))
                    }
                  />
                  {c.name}
                </label>
              ))}
            </div>
            {topErrors.categories && <small className="field-error">{topErrors.categories}</small>}
          </fieldset>

          <h2>Main location</h2>
          <LocationFields value={loc} onChange={setLoc} areas={areaList} idPrefix="new-loc" errors={locErrors} />

          {localError && (
            <div className="notice notice-error" role="alert">
              {localError}
            </div>
          )}
          {duplicate ? (
            <div className="notice notice-warn" role="alert">
              <strong>A business with this name is already registered.</strong> Check it is not the same shop before adding another.
              <div className="row">
                {duplicate.details?.existing_business_id && (
                  <a className="btn" href={`#/businesses/${duplicate.details.existing_business_id}`}>
                    Open the existing business
                  </a>
                )}
                <button type="button" className="btn" disabled={action.busy} onClick={() => submit(null, true)}>
                  This is a different shop. Register anyway
                </button>
              </div>
            </div>
          ) : (
            <ErrorNotice error={action.error} hideDetails />
          )}
          <div className="row">
            <button className="btn btn-primary" disabled={action.busy || categories.length === 0}>
              {action.busy ? 'Saving…' : 'Register business'}
            </button>
          </div>
          <p className="muted">
            A new business starts as pending and unverified. Customers cannot see it until you verify and publish it.
          </p>
        </form>
      )}
    </>
  );
}
