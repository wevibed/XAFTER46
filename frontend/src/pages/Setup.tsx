import { useState } from 'react';
import type { FormEvent } from 'react';
import { api } from '../api';
import type { Area, Category } from '../types';
import { ErrorNotice, Field, Loading, Notice, useAction, useAsync } from '../ui';
import { DemoData } from './DemoData';

function AddCategory({ onAdded }: { onAdded: () => void }) {
  const [name, setName] = useState('');
  const action = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => api('POST', '/admin/categories', { name: name.trim() }));
    if (ok) {
      setName('');
      onAdded();
    }
  }
  return (
    <form className="row" onSubmit={submit}>
      <Field label="New category" htmlFor="cat-name">
        <input id="cat-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
      </Field>
      <button className="btn btn-primary" disabled={action.busy}>
        Add category
      </button>
      <ErrorNotice error={action.error} />
    </form>
  );
}

function AddArea({ onAdded }: { onAdded: () => void }) {
  const [name, setName] = useState('');
  const action = useAction();
  async function submit(e: FormEvent) {
    e.preventDefault();
    const ok = await action.run(() => api('POST', '/admin/areas', { name: name.trim() }));
    if (ok) {
      setName('');
      onAdded();
    }
  }
  return (
    <form className="row" onSubmit={submit}>
      <Field label="New area" htmlFor="area-name" hint="A suburb, street cluster or district">
        <input id="area-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} />
      </Field>
      <button className="btn btn-primary" disabled={action.busy}>
        Add area
      </button>
      <ErrorNotice error={action.error} />
    </form>
  );
}

export function Setup() {
  const cats = useAsync(() => api<{ categories: Category[] }>('GET', '/categories'), []);
  const areas = useAsync(() => api<{ areas: Area[] }>('GET', '/areas'), []);

  return (
    <>
      <h1>Setup</h1>
      <DemoData />
      <Notice>
        Categories and areas are the lists you pick from when registering businesses and products. There is no rename or
        delete yet, so check spelling before adding.
      </Notice>
      <div className="grid two">
        <section className="card">
          <h2>Categories</h2>
          <ErrorNotice error={cats.error} />
          {cats.loading && !cats.data && <Loading />}
          {cats.data && (
            <ul className="plain">
              {cats.data.data.categories.length === 0 && <li className="muted">None yet</li>}
              {cats.data.data.categories.map((c) => (
                <li key={c.id}>{c.name}</li>
              ))}
            </ul>
          )}
          <AddCategory onAdded={cats.reload} />
        </section>
        <section className="card">
          <h2>Areas</h2>
          <ErrorNotice error={areas.error} />
          {areas.loading && !areas.data && <Loading />}
          {areas.data && (
            <ul className="plain">
              {areas.data.data.areas.map((a) => (
                <li key={a.id}>
                  {a.name} <span className="muted">({a.city})</span>
                </li>
              ))}
            </ul>
          )}
          <AddArea onAdded={areas.reload} />
        </section>
      </div>
    </>
  );
}
