'use client';
import { useState } from 'react';
import { formatMoney, parseSpanishCommand } from '@familyhub/core';
import { useApp } from './AppRoot';

export default function ListsTab() {
  const { snapshot, actions, provider, run, canWrite, me } = useApp();
  const [listId, setListId] = useState(snapshot.lists[0]?.id ?? '');
  const [text, setText] = useState('');
  const [newList, setNewList] = useState('');
  const list = snapshot.lists.find((l) => l.id === listId) ?? snapshot.lists[0];
  const items = snapshot.listItems.filter((i) => i.listId === list?.id).sort((a, b) => Number(a.checked) - Number(b.checked) || a.position - b.position);
  const currency = snapshot.family.currency;
  const total = items.filter((i) => !i.checked).reduce((s, i) => s + (i.estimatedPrice ?? 0), 0);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim() || !list) return;
    // "2 kg papas, leche y pan" → varios productos con cantidad
    const parsed = parseSpanishCommand(`agrega ${text} a la lista`, { now: new Date(), tz: snapshot.family.timezone, members: [] });
    const a = parsed.actions[0];
    const toAdd = a?.type === 'add_list_items' ? a.items : [{ name: text.trim() }];
    if (await run(() => actions.addListItems(list.id, toAdd))) setText('');
  };

  return (
    <>
      <section className="panel">
        <div className="row">
          <select className="input grow" value={list?.id} onChange={(e) => setListId(e.target.value)} aria-label="Lista">
            {snapshot.lists.map((l) => <option key={l.id} value={l.id}>{l.kind === 'grocery' ? '🛒' : '📝'} {l.name}</option>)}
          </select>
        </div>
        <form className="row nowrap" onSubmit={add}>
          <input className="input grow" placeholder="Ej.: 2 kg papas, leche y pan" value={text} onChange={(e) => setText(e.target.value)} data-testid="list-input" maxLength={300} />
          <button className="btn primary">Agregar</button>
        </form>
        <ul className="list" data-testid="list-items">
          {items.length === 0 && <li className="muted">La lista está vacía.</li>}
          {items.map((i) => (
            <li key={i.id} className={i.checked ? 'done' : ''}>
              <input type="checkbox" checked={i.checked} onChange={() => void run(() => provider.toggleListItem(i.id, !i.checked))} aria-label={`Marcar ${i.name}`} style={{ width: '1.3rem', height: '1.3rem' }} />
              <div className="grow">
                <div className="title">{i.name}</div>
                <div className="sub">{[i.quantity && `${i.quantity}`, i.unit, i.category].filter(Boolean).join(' · ')}{i.checked && i.checkedByMemberId ? ` · comprado por ${snapshot.members.find((m) => m.id === i.checkedByMemberId)?.displayName ?? ''}` : ''}</div>
              </div>
              {canWrite || me ? (
                <input className="input" style={{ width: '6.5rem' }} inputMode="numeric" placeholder="$ precio" aria-label={`Precio estimado de ${i.name}`}
                  defaultValue={i.estimatedPrice ?? ''} onBlur={(e) => {
                    const v = e.target.value.replace(/\D/g, '');
                    const n = v ? Number(v) : null;
                    if (n !== (i.estimatedPrice ?? null)) void run(() => actions.updateListItem(i.id, { estimatedPrice: n }));
                  }} />
              ) : null}
              <button className="btn ghost small" aria-label={`Eliminar ${i.name}`} onClick={() => void run(() => provider.remove('listItems', i.id))}>✕</button>
            </li>
          ))}
        </ul>
        <div className="row">
          <span className="muted">Total estimado pendiente: <b>{formatMoney(total, currency)}</b></span>
          <span className="grow" />
          {items.some((i) => i.checked) && <button className="btn small" onClick={() => list && void run(() => actions.clearChecked(list.id), 'Comprados eliminados')}>Quitar comprados</button>}
        </div>
      </section>
      {canWrite && (
        <section className="panel">
          <h2>Nueva lista</h2>
          <form className="row nowrap" onSubmit={async (e) => { e.preventDefault(); if (newList.trim() && await run(async () => setListId(await actions.createList(newList, 'todo')))) setNewList(''); }}>
            <input className="input grow" placeholder="Ej.: Ferretería" value={newList} onChange={(e) => setNewList(e.target.value)} maxLength={60} />
            <button className="btn">Crear</button>
          </form>
        </section>
      )}
    </>
  );
}
